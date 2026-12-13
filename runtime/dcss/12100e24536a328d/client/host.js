// SPDX-License-Identifier: GPL-2.0-or-later
/*
 * Rogue Archive host for upstream's WebTiles game client.
 *
 * On a WebTiles server the game client (game/*.js, shipped with each DCSS
 * version) runs inside the server's lobby page, which provides two modules:
 * "comm" (messages over a WebSocket) and "client" (message queueing, layers,
 * delays and keyboard handling). This file provides those two modules for a
 * single local player, connected through the adapter (window.frameElement's
 * raBridge) to the game in a Web Worker. The message queue, delay and keyboard
 * logic follow upstream's webserver/static/scripts/client.js and comm.js.
 *
 * Bridge (set by the adapter on the iframe element before it loads):
 *   raBridge.send(text)         a control message for the game
 *   raBridge.ready(api)         called once the client is loaded, with:
 *     api.receive(lines)        messages from the game (JSON text each)
 *     api.key(input)            a key from the shell (dock, keyboard, ...)
 *     api.restart()             a new game process started: reset the client
 *     api.setClasses(classes)   presentation classes for <html> (e.g. compact)
 *     api.toggleMinimap()       phones: show/hide the minimap as a popup
 *     api.relayout()            re-fit the client to the frame
 *     api.send(msg, data)       a control message for the game (comm.send_message)
 *     api.tileImage(tiles, tex) a data URL of tiles (drawn in order) from a tile sheet
 *     api.setTapMode(mode)      what a tap on the map does: 'aim' / 'look' (the
 *                               first tap previews, a tap on the same cell
 *                               confirms), 'map' (a tap on the player asks the
 *                               shell: raBridge.selfTap), or null (upstream's)
 *     api.cellRect(x, y)        a map cell's box in the frame (CSS px), null when not shown
 *     api.viewRect()            the dungeon canvas's box in the frame
 *     api.cellSprite(x, y, px)  a data URL picture of the creature (or player) in a cell
 *     api.playerPos()           the player's map position
 *     api.minimap()             the client's minimap canvas (the shell draws it in its map panel)
 *   raBridge.selfTap()          the player's own cell was tapped (map mode)
 *   raBridge.cellTap(pos|null)  a creature, item or feature cell was tapped once (map
 *                               mode; a second tap does upstream's click), or null
 *                               when the next tap went elsewhere
 *   raBridge.inspecting(pos)    whether that cell's inspection card is open
 *   raBridge.targetPreview(pos) a target was previewed (aim/look mode)
 *   raBridge.focusShell()       hand keyboard focus back to the page
 *   raBridge.mapContext(ctx)    monsters in view and what is underfoot, read
 *                               from the client's map (map_context_reader)
 *   raBridge.zoom               phones: the map's remembered zoom (1 = upstream's size)
 *   raBridge.zoomChanged(zoom)  phones: a pinch ended at this zoom (to remember it)
 */
(function () {
  'use strict';
  var bridge = window.frameElement && window.frameElement.raBridge;
  if (!bridge) {
    document.body.textContent = 'This page runs inside the game player.';
    return;
  }

  // Globals the lobby (client.js) defines and the game client uses.
  window.assert = function () {};
  window.abs = function (x) {
    return x < 0 ? -x : x;
  };
  window.log = function (text) {
    console.log(text);
  };

  require.config({
    baseUrl: 'scripts',
    paths: { jquery: 'contrib/jquery', game: '../game' },
    // Plain jQuery plugins: load after jQuery.
    shim: { 'contrib/jquery.json': ['jquery'] },
    waitSeconds: 0,
  });

  define('comm', ['jquery'], function ($) {
    var message_handlers = {};
    var immediate_handlers = {};

    function send_keycode(code) {
      bridge.send('{"msg":"key","keycode":' + code + '}');
    }

    function send_message(msg, data) {
      data = data || {};
      data.msg = msg;
      if (msg === 'input') {
        // A WebTiles server writes this to the game's terminal. Headless
        // games have none, so each character becomes a key message.
        if (typeof data.text === 'string') {
          for (var ch of data.text) send_keycode(ch.codePointAt(0));
        }
        if (Array.isArray(data.data)) data.data.forEach(send_keycode);
        return;
      }
      bridge.send(JSON.stringify(data));
    }

    function handle_message(msg) {
      var handler = message_handlers[msg.msg];
      if (!handler) {
        console.error('Unknown message type: ' + msg.msg);
        return;
      }
      handler(msg);
    }

    function handle_message_immediately(msg) {
      var handler = immediate_handlers[msg.msg];
      return handler ? handler(msg) : false;
    }

    return {
      send_message: send_message,
      send_keycode: send_keycode,
      register_handlers: function (dict) {
        $.extend(message_handlers, dict);
      },
      register_immediate_handlers: function (dict) {
        $.extend(immediate_handlers, dict);
      },
      handle_message: handle_message,
      handle_message_immediately: handle_message_immediately,
    };
  });

  define('client', ['jquery', 'comm', 'key_conversion'], function ($, comm, key_conversion) {
    var exports = {};
    var message_queue = [];
    var message_inhibit = 0;
    var delay_timeout;
    var current_layer = 'loader';
    var layers = ['crt', 'normal'];

    var map_listener = null;
    function handle_message_backlog() {
      var map_changed = false;
      while (message_queue.length && message_inhibit === 0) {
        var msg = message_queue.shift();
        if (msg.msg === 'map' || msg.msg === 'player') map_changed = true;
        try {
          comm.handle_message(msg);
        } catch (err) {
          console.error('Error in message:', msg);
          console.error(err);
        }
      }
      if (map_changed && map_listener) map_listener();
    }

    function inhibit_messages() {
      message_inhibit++;
    }
    function uninhibit_messages() {
      if (message_inhibit > 0) message_inhibit--;
      handle_message_backlog();
    }

    function delay(ms) {
      if (!document.hidden) {
        clearTimeout(delay_timeout);
        inhibit_messages();
        delay_timeout = setTimeout(function () {
          delay_timeout = undefined;
          uninhibit_messages();
        }, ms);
      }
    }

    function receive(lines) {
      for (var i = 0; i < lines.length; i++) {
        var msgobj;
        try {
          msgobj = JSON.parse(lines[i]);
        } catch (e) {
          console.error('Parsing error:', e, lines[i]);
          continue;
        }
        var msgs = msgobj.msgs == null ? [msgobj] : msgobj.msgs;
        for (var j = 0; j < msgs.length; j++) {
          adjust(msgs[j]);
          if (!comm.handle_message_immediately(msgs[j])) message_queue.push(msgs[j]);
        }
      }
      handle_message_backlog();
    }

    /**
     * Phones show fewer message lines so the map has room (the shell's log
     * keeps the history). The pane is only a view: the game's own message
     * window is unchanged.
     */
    var PHONE_MESSAGE_LINES = 4;
    function adjust(msg) {
      if (
        msg.msg === 'layout' &&
        msg.message_pane &&
        document.documentElement.classList.contains('compact')
      ) {
        msg.message_pane.height = Math.min(msg.message_pane.height, PHONE_MESSAGE_LINES);
      }
    }

    function in_game() {
      return current_layer !== 'loader';
    }

    function set_layer(layer) {
      layers.forEach(function (l) {
        if (l === layer) $('#' + l).show();
        else $('#' + l).hide();
      });
      current_layer = layer;
    }

    function center_element(elem) {
      var left = Math.max(0, $(window).width() / 2 - elem.outerWidth() / 2);
      var top = Math.min(50, Math.max(0, $(window).height() / 2 - elem.outerHeight() / 2));
      var offset = elem.offset();
      if (offset.left !== left || offset.top !== top) elem.offset({ left: left, top: top });
    }

    // --- Keyboard: as upstream client.js handle_keypress / handle_keydown ---

    function retrigger_event(ev, new_type) {
      var new_ev = $.extend({}, ev);
      new_ev.type = new_type;
      $(new_ev.target).trigger(new_ev);
      if (new_ev.isDefaultPrevented()) ev.preventDefault();
      if (new_ev.isPropagationStopped()) {
        ev.stopImmediatePropagation();
        return false;
      }
      return true;
    }

    function is_text_field(element) {
      return $(element).hasClass('text');
    }

    function handle_keypress(e) {
      if (!in_game()) return;
      if (is_text_field(document.activeElement)) return;
      if (e.isDefaultPrevented()) return;
      if (e.ctrlKey || e.altKey) {
        if (!e.ctrlKey || !e.altKey) return; // AltGr arrives as Ctrl+Alt
      }
      if (e.which === 0 || e.which === 8 || e.which === 9) return;
      if (!retrigger_event(e, 'game_keypress')) return;
      e.preventDefault();
      comm.send_message('input', { text: String.fromCharCode(e.which) });
    }

    function handle_keydown(e) {
      if (!in_game()) return;
      if (is_text_field(document.activeElement)) return;
      var code = e.originalEvent && e.originalEvent.code ? e.originalEvent.code : e.code;
      // Normalize numpad keycodes for shift and ctrl mappings.
      if (code && e.which >= 48 && e.which <= 57 && /^Numpad[0-9]$/.test(code)) {
        e.which = 96 + Number(code.charAt(6));
      }
      if (!retrigger_event(e, 'game_keydown')) return;

      if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (e.which in key_conversion.ctrl) {
          e.preventDefault();
          comm.send_keycode(key_conversion.ctrl[e.which]);
        } else if ($.inArray(String.fromCharCode(e.which), key_conversion.captured_control_keys) !== -1) {
          e.preventDefault();
          comm.send_keycode(e.which - 'A'.charCodeAt(0) + 1);
        }
      } else if (!e.ctrlKey && e.shiftKey && !e.altKey) {
        if (e.which in key_conversion.shift) {
          e.preventDefault();
          comm.send_keycode(key_conversion.shift[e.which]);
        }
      } else if (e.ctrlKey && e.shiftKey && !e.altKey) {
        if (e.which in key_conversion.ctrlshift) {
          e.preventDefault();
          comm.send_keycode(key_conversion.ctrlshift[e.which]);
        }
      } else if (!e.ctrlKey && !e.shiftKey && e.altKey) {
        if (e.which < 32) return;
        e.preventDefault();
        comm.send_message('input', { data: [27, e.which] });
      } else if (!e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (
          key_conversion.codes &&
          key_conversion.code_conversion_enabled() &&
          code &&
          code in key_conversion.codes
        ) {
          e.preventDefault();
          comm.send_keycode(key_conversion.codes[code]);
        } else if (e.which in key_conversion.simple) {
          e.preventDefault();
          comm.send_keycode(key_conversion.simple[e.which]);
        } else if (e.which in key_conversion.legacy) {
          e.preventDefault();
          comm.send_keycode(key_conversion.legacy[e.which]);
        }
      }
    }

    // Shell shortcuts that belong to the page, not the game, even when the
    // game frame has keyboard focus.
    function shell_key(e) {
      var oe = e.originalEvent;
      if (!oe || !oe.isTrusted) return false;
      if (oe.key === 'F5' || oe.key === 'F11' || oe.key === 'F12' || oe.metaKey) return true;
      return false;
    }

    $(document).on('keypress.client', handle_keypress);
    $(document).on('keydown.client', function (e) {
      if (shell_key(e)) return;
      handle_keydown(e);
    });

    comm.register_handlers({
      multi: function (data) {
        var msg;
        while ((msg = data.msgs.pop())) message_queue.unshift(msg);
      },
      layer: function (data) {
        set_layer(data.layer);
      },
      html: function (data) {
        $('#' + data.id).html(data.content);
      },
    });

    exports.inhibit_messages = inhibit_messages;
    exports.uninhibit_messages = uninhibit_messages;
    exports.delay = delay;
    exports.in_game = in_game;
    exports.set_layer = set_layer;
    window.set_layer = set_layer;
    exports.register_layer = function (name) {
      if (layers.indexOf(name) === -1) layers.push(name);
    };
    exports.center_element = center_element;
    exports.is_watching = function () {
      return false;
    };
    exports.show_dialog = function () {};
    exports.hide_dialog = function () {};
    exports.receive = receive;
    /** Called after the client has applied map or player messages (not part of upstream's client.js). */
    exports.on_map_change = function (listener) {
      map_listener = listener;
    };
    return exports;
  });

  // Legacy keyCode for a key, as browsers report it in keydown.
  var NAMED_KEYS = {
    Backspace: 8,
    Tab: 9,
    Enter: 13,
    Escape: 27,
    ' ': 32,
    PageUp: 33,
    PageDown: 34,
    End: 35,
    Home: 36,
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
    Insert: 45,
    Delete: 46,
    Clear: 12,
  };
  var PUNCTUATION = {
    ';': 186,
    ':': 186,
    '=': 187,
    '+': 187,
    ',': 188,
    '<': 188,
    '-': 189,
    _: 189,
    '.': 190,
    '>': 190,
    '/': 191,
    '?': 191,
    '`': 192,
    '~': 192,
    '[': 219,
    '{': 219,
    '\\': 220,
    '|': 220,
    ']': 221,
    '}': 221,
    "'": 222,
    '"': 222,
  };
  var SHIFTED_DIGITS = {
    '!': 49,
    '@': 50,
    '#': 51,
    $: 52,
    '%': 53,
    '^': 54,
    '&': 55,
    '*': 56,
    '(': 57,
    ')': 48,
  };

  function legacy_keycode(key, code) {
    if (code && /^Numpad[0-9]$/.test(code)) return 96 + Number(code.charAt(6));
    if (key in NAMED_KEYS) return NAMED_KEYS[key];
    var f = /^F([0-9]{1,2})$/.exec(key);
    if (f) return 111 + Number(f[1]);
    if (key.length === 1) {
      var c = key.toUpperCase().charCodeAt(0);
      if ((c >= 65 && c <= 90) || (c >= 48 && c <= 57)) return c;
      if (key in PUNCTUATION) return PUNCTUATION[key];
      if (key in SHIFTED_DIGITS) return SHIFTED_DIGITS[key];
    }
    return 0;
  }

  function synthetic(type, init, legacy) {
    var event = new KeyboardEvent(type, init);
    // keyCode/charCode/which are not settable through the constructor.
    Object.defineProperty(event, 'keyCode', { value: legacy.keyCode });
    Object.defineProperty(event, 'charCode', { value: legacy.charCode });
    Object.defineProperty(event, 'which', { value: legacy.which });
    return event;
  }

  /** A key from the shell, delivered exactly as if typed into this frame. */
  function press(input) {
    var key = input.key;
    var mods = input.modifiers || {};
    var target =
      document.activeElement && document.activeElement !== document.body
        ? document.activeElement
        : document.body;
    var init = {
      key: key,
      code: input.code || '',
      shiftKey: !!mods.shift,
      ctrlKey: !!mods.ctrl,
      altKey: !!mods.alt,
      bubbles: true,
      cancelable: true,
    };
    var keyCode = legacy_keycode(key, input.code);
    var down = synthetic('keydown', init, { keyCode: keyCode, charCode: 0, which: keyCode });
    var proceed = target.dispatchEvent(down);
    // Printable characters (and Enter) also produce keypress, unless the
    // keydown was handled. Ctrl+letter only does with Alt (AltGr).
    var printable = key.length === 1 || key === 'Enter';
    if (proceed && printable && (!mods.ctrl || mods.alt)) {
      var charCode = key === 'Enter' ? 13 : key.charCodeAt(0);
      target.dispatchEvent(
        synthetic('keypress', init, { keyCode: charCode, charCode: charCode, which: charCode }),
      );
      // A text field gets the character too (synthetic events don't type).
      if (key.length === 1 && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        var start = target.selectionStart;
        var end = target.selectionEnd;
        if (start != null && end != null) {
          target.value = target.value.slice(0, start) + key + target.value.slice(end);
          target.selectionStart = target.selectionEnd = start + 1;
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    }
  }

  /**
   * Touch: a long press on the map describes that square. Upstream's client
   * does that on a right click; phones have none, so a held finger sends one
   * (and the tap's own click, which would travel there, is suppressed).
   */
  /**
   * Character creation places its choices with inline grid-row/grid-column
   * (ui-layouts.js), in several columns; on phones host.css flows them into
   * one. Give each item an `order` from its place, so the single column reads
   * column by column, each group's label first (upstream adds the labels after
   * all the buttons). Desktop keeps upstream's explicit placement, which
   * `order` does not affect.
   */
  function order_newgame_choices() {
    var place = /grid-row:\s*(\d+);\s*grid-column:\s*(\d+)/;
    function order(root) {
      var items = root.querySelectorAll('.newgame-choice .grid > [style]');
      Array.prototype.forEach.call(items, function (item) {
        var match = place.exec(item.getAttribute('style') || '');
        if (match) item.style.order = String(Number(match[2]) * 1000 + Number(match[1]));
      });
    }
    new MutationObserver(function (records) {
      records.forEach(function (record) {
        Array.prototype.forEach.call(record.addedNodes, function (node) {
          if (node.nodeType === 1) order(node);
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /**
   * Phones: in character creation a tap first shows what an option is (its
   * description, as hovering does on desktop: ui-layouts.js focus_button,
   * which also tells the server, so Enter takes it), and a second tap on it
   * chooses it. Upstream chooses on the first click, and a phone has no hover.
   */
  function preview_newgame_choices($) {
    function choice(event) {
      if (!document.documentElement.classList.contains('compact')) return null;
      var target = event.target;
      return (target && target.closest && target.closest('.newgame-choice .main-items .button')) || null;
    }
    // The option the last tap showed: a tap on it again chooses it. (DCSS's own
    // focus can't tell: a tap's emulated mouseover moves it before the click.)
    var previewed = null;
    document.addEventListener(
      'click',
      function (event) {
        var button = choice(event);
        if (!button) return;
        if (button === previewed && document.contains(button)) {
          previewed = null;
          return;
        }
        previewed = button;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        $(button).triggerHandler('hover');
        $(button).triggerHandler('mouseenter');
      },
      true,
    );
  }

  function attach_long_press() {
    var LONG_PRESS_MS = 450;
    var SLOP_PX = 12;
    var timer = null;
    var start = null;
    var fired = false;
    function cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    }
    document.addEventListener(
      'touchstart',
      function (event) {
        cancel();
        fired = false;
        var canvas = document.getElementById('dungeon');
        if (!canvas || event.target !== canvas || event.touches.length !== 1) return;
        var touch = event.touches[0];
        start = { x: touch.clientX, y: touch.clientY };
        timer = setTimeout(function () {
          timer = null;
          fired = true;
          canvas.dispatchEvent(
            new MouseEvent('mousedown', {
              bubbles: true,
              cancelable: true,
              button: 2,
              buttons: 2,
              clientX: start.x,
              clientY: start.y,
            }),
          );
        }, LONG_PRESS_MS);
      },
      { passive: true },
    );
    document.addEventListener(
      'touchmove',
      function (event) {
        var touch = event.touches[0];
        if (start && touch && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > SLOP_PX)
          cancel();
      },
      { passive: true },
    );
    document.addEventListener(
      'touchend',
      function (event) {
        cancel();
        if (fired) event.preventDefault();
        fired = false;
      },
      { passive: false },
    );
    document.addEventListener('touchcancel', cancel, { passive: true });
  }

  /**
   * Phones: pinch to zoom the map and drag to look around, as in the other
   * games, with the client's own drawing (the tiles are drawn at the new size,
   * not stretched):
   * - The zoom multiplies the cell size upstream's fit_to chooses (its tile
   *   size, shrunk so the line of sight fits), so zooming in shows less than
   *   the line of sight; in text mode it scales the glyphs' font instead.
   *   Upstream's own size is zoom 1; the level map (X) keeps its own scale.
   * - A drag moves the view's centre over the client's map knowledge (what
   *   has been seen), as upstream's minimap "farview" does; the game's next
   *   view update (the player moves) centres it on the player again.
   * - Taps and long presses keep working (the view's position is the
   *   client's, so a tap still lands on the cell under the finger).
   */
  function map_gestures(renderer, options, minimap, enums) {
    var MIN_ZOOM = 0.5;
    var MAX_ZOOM = 4;
    var SLOP_PX = 12;
    var zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(bridge.zoom) || 1));
    function compact() {
      return document.documentElement.classList.contains('compact');
    }
    function zooming() {
      return compact() && zoom !== 1 && renderer.ui_state !== enums.ui.VIEW_MAP;
    }
    var fit_to = renderer.fit_to;
    renderer.fit_to = function (width, height, min_diameter) {
      if (!zooming() || options.get('tile_display_mode') === 'glyphs') return fit_to.apply(this, arguments);
      // Upstream's sizing (dungeon_renderer.js fit_to), then the zoom.
      var tile = Math.floor((options.get('tile_cell_pixels') * options.get('tile_viewport_scale')) / 100);
      var fit = Math.min(1, width / (min_diameter * tile), height / (min_diameter * tile));
      var size = Math.max(4, Math.floor(tile * fit * zoom));
      this.set_cell_size(size, size);
      this.set_size(Math.max(1, Math.floor(width / size)), Math.max(1, Math.floor(height / size)));
    };
    var font_name = renderer.glyph_mode_font_name;
    renderer.glyph_mode_font_name = function (scale) {
      var name = font_name.apply(this, arguments);
      if (scale || !zooming()) return name;
      // "<size>px <font>": the size (in device pixels when asked) times the zoom.
      return name.replace(/^(\d+(?:\.\d+)?)px/, function (_, px) {
        return Math.max(4, Math.floor(Number(px) * zoom)) + 'px';
      });
    };

    // The client re-lays out on a resize only when the window's size changed;
    // its options listener (game.js) forces it, so set an option to itself.
    var relayout_pending = false;
    function relayout() {
      if (relayout_pending) return;
      relayout_pending = true;
      requestAnimationFrame(function () {
        relayout_pending = false;
        options.set('tile_viewport_scale', options.get('tile_viewport_scale'));
      });
    }

    var pinch = null;
    var drag = null;
    function distance(touches) {
      return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    }
    function on_map(event) {
      return compact() && event.target === document.getElementById('dungeon');
    }
    document.addEventListener(
      'touchstart',
      function (event) {
        if (!on_map(event)) return;
        if (event.touches.length === 2) {
          drag = null;
          pinch = { distance: distance(event.touches), zoom: zoom };
        } else if (event.touches.length === 1) {
          var touch = event.touches[0];
          drag = {
            x: touch.clientX,
            y: touch.clientY,
            center: { x: renderer.view_center.x, y: renderer.view_center.y },
            moving: false,
          };
        }
      },
      { passive: true },
    );
    document.addEventListener(
      'touchmove',
      function (event) {
        if (pinch && event.touches.length === 2) {
          event.preventDefault();
          var next = Math.min(
            MAX_ZOOM,
            Math.max(MIN_ZOOM, (pinch.zoom * distance(event.touches)) / pinch.distance),
          );
          // Snap to upstream's own size near it, so it can be found again.
          if (Math.abs(next - 1) < 0.06) next = 1;
          if (next !== zoom) {
            zoom = next;
            relayout();
          }
          return;
        }
        if (!drag || event.touches.length !== 1) return;
        var touch = event.touches[0];
        var dx = touch.clientX - drag.x;
        var dy = touch.clientY - drag.y;
        if (!drag.moving && Math.hypot(dx, dy) <= SLOP_PX) return;
        drag.moving = true;
        event.preventDefault();
        // Cell size in CSS pixels (cell_width is in CSS pixels; the canvas is scaled for the device).
        var x = drag.center.x - Math.round(dx / renderer.cell_width);
        var y = drag.center.y - Math.round(dy / renderer.cell_height);
        if (x !== renderer.view_center.x || y !== renderer.view_center.y) {
          renderer.set_view_center(x, y);
          minimap.update_overlay();
        }
      },
      { passive: false },
    );
    function end(event) {
      if (pinch && event.touches.length < 2) {
        pinch = null;
        if (bridge.zoomChanged) bridge.zoomChanged(zoom);
      }
      if (drag && drag.moving) {
        // A drag is not a tap: no click on the cell where it ended.
        event.preventDefault();
      }
      if (event.touches.length === 0) drag = null;
    }
    document.addEventListener('touchend', end, { passive: false });
    document.addEventListener('touchcancel', end, { passive: false });
  }

  /**
   * Context for the touch controls, read (never written) from the client's
   * own map knowledge, the way upstream's monster_list.js reads it:
   * - hostile monsters in view (attitude ATT_HOSTILE, monster_list.js's
   *   exclusions), how many are adjacent and the highest threat;
   * - what the player stands on: the cell's minimap feature (map-feature.h,
   *   enums.js MF_*) for stairs and portals, and its feature tile's name
   *   (tileinfo-feat.js) for altars, shops and portal exits.
   */
  function map_context_reader(map_knowledge, player, enums, dngn, feat) {
    // LOS_MAX_RANGE is 8: nothing further away is in view.
    var VIEW = 9;
    var HOSTILE = 0;
    var names = {};
    Object.keys(feat).forEach(function (name) {
      var value = feat[name];
      if (typeof value === 'number' && !(value in names)) names[value] = name;
    });

    function excluded(mon) {
      // monster_list.js is_excluded: plants and other monsters giving no experience.
      return (
        mon.typedata &&
        mon.typedata.no_exp &&
        !(mon.name === 'active ballistomycete' || /tentacle$/.test(mon.name))
      );
    }

    function feature_name(cell) {
      if (!cell.t || cell.t.bg === undefined) return '';
      var bg = enums.prepare_bg_flags(cell.t.bg);
      return names[dngn.basetile(bg.value)] || '';
    }

    function underfoot(cell) {
      switch (cell.mf) {
        case enums.MF_STAIR_DOWN:
          return 'down';
        case enums.MF_STAIR_BRANCH:
          return 'branch';
        case enums.MF_STAIR_UP:
          return 'up';
        case enums.MF_PORTAL:
          // Gates out of portals and Hell lead up; the Abyss and Pandemonium
          // exits lead "down" (terrain.cc feat_stair_direction).
          var name = feature_name(cell);
          return /^DNGN_(EXIT|RETURN)/.test(name) && !/ABYSS|PANDEMONIUM/.test(name) ? 'exit' : 'portal';
        case enums.MF_FEATURE:
          var feature = feature_name(cell);
          if (/^DNGN_ALTAR/.test(feature)) return 'altar';
          if (/^SHOP_/.test(feature)) return 'shop';
          return null;
        default:
          return null;
      }
    }

    return function read() {
      var pos = player.pos || { x: 0, y: 0 };
      var hostiles = 0;
      var adjacent = 0;
      var max_threat = -1;
      var monsters = [];
      var items = [];
      for (var dy = -VIEW; dy <= VIEW; dy++) {
        for (var dx = -VIEW; dx <= VIEW; dx++) {
          if (dx === 0 && dy === 0) continue;
          var cell = map_knowledge.get(pos.x + dx, pos.y + dy);
          // Items lying in view (what the map shows; no names).
          if (cell.mf === enums.MF_ITEM && map_knowledge.visible(cell))
            items.push({ x: pos.x + dx, y: pos.y + dy, d: Math.max(Math.abs(dx), Math.abs(dy)) });
          var mon = cell.mon;
          if (!mon || !map_knowledge.visible(cell)) continue;
          if (!excluded(mon)) {
            monsters.push({
              x: pos.x + dx,
              y: pos.y + dy,
              name: mon.name || '',
              att: mon.att,
              threat: typeof mon.threat === 'number' ? mon.threat : -1,
              d: Math.max(Math.abs(dx), Math.abs(dy)),
            });
          }
          if (mon.att !== HOSTILE || excluded(mon)) continue;
          hostiles++;
          if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) adjacent++;
          if (typeof mon.threat === 'number' && mon.threat > max_threat) max_threat = mon.threat;
        }
      }
      return {
        hostiles: hostiles,
        adjacent: adjacent,
        maxThreat: max_threat,
        monsters: monsters.sort(function (a, b) {
          return a.d - b.d;
        }).slice(0, 12),
        items: items.sort(function (a, b) {
          return a.d - b.d;
        }).slice(0, 12),
        underfoot:
          map_knowledge.player_on_level() === false ? null : underfoot(map_knowledge.get(pos.x, pos.y)),
      };
    };
  }

  /**
   * Tile pictures for the shell's panels (inventory, skills, spells): drawn
   * from the client's own tile sheets as cell_renderer.js draw_tile places
   * them in a 32x32 cell, cached as data URLs.
   */
  function tile_images(tileinfos) {
    var cache = {};
    return function (tiles, tex) {
      var list = Array.isArray(tiles) ? tiles : [tiles];
      var key = tex + ':' + list.join(',');
      if (key in cache) return cache[key];
      var mod = tileinfos(tex);
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      var ctx = canvas.getContext('2d');
      var drawn = false;
      list.forEach(function (idx) {
        if (!mod || typeof idx !== 'number') return;
        var info = mod.get_tile_info(idx);
        var img = info && document.getElementById(mod.get_img(idx));
        if (!info || !img || !img.complete) return;
        var w = info.ex - info.sx;
        var h = info.ey - info.sy;
        ctx.drawImage(
          img,
          info.sx,
          info.sy,
          w,
          h,
          info.ox + (16 - info.w / 2),
          info.oy + (32 - info.h),
          w,
          h,
        );
        drawn = true;
      });
      var url;
      try {
        url = drawn ? canvas.toDataURL() : '';
      } catch {
        url = '';
      }
      if (drawn) cache[key] = url;
      return url;
    };
  }

  /**
   * Taps on the map. While aiming or looking, a tap previews: the game's
   * cursor moves there (target_cursor, as a mouse hover does) and the game
   * describes what is there; a second tap on the same cell confirms
   * (click_cell, as upstream's single click does). So a stray tap never fires
   * or spends a turn. On the map, a tap on the player's own cell goes to the
   * shell (items here, stairs). Everything else is upstream's.
   */
  function tap_policy(renderer, player, options, comm, map_knowledge, enums) {
    var mode = null;
    var pending = null;
    /** A creature or object cell tapped once on the map (a second tap commits upstream's click). */
    var selected = null;
    function selectable(loc) {
      if (!bridge.cellTap || !map_knowledge) return false;
      var cell = map_knowledge.get(loc.x, loc.y);
      if (!cell) return false;
      if (cell.mon && map_knowledge.visible(cell)) return true;
      return (
        cell.mf === enums.MF_ITEM ||
        cell.mf === enums.MF_STAIR_DOWN ||
        cell.mf === enums.MF_STAIR_UP ||
        cell.mf === enums.MF_STAIR_BRANCH ||
        cell.mf === enums.MF_PORTAL ||
        cell.mf === enums.MF_FEATURE
      );
    }
    var stock = renderer.handle_mouse;
    renderer.handle_mouse = function (ev) {
      if (
        ev.type === 'mousedown' &&
        ev.button === 0 &&
        !ev.shiftKey &&
        !ev.ctrlKey &&
        mode &&
        this.view &&
        options.get('tile_web_mouse_control')
      ) {
        var scaled = this.scaled_size(ev.clientX, ev.clientY);
        var cell = this.scaled_size();
        var loc = {
          x: Math.floor(scaled.width / cell.width) + this.view.x,
          y: Math.floor(scaled.height / cell.height) + this.view.y,
        };
        if (mode === 'aim' || mode === 'look') {
          if (pending && pending.x === loc.x && pending.y === loc.y) {
            pending = null;
            comm.send_message('click_cell', { x: loc.x, y: loc.y, button: 1 });
          } else {
            pending = loc;
            this.last_sent_cursor = { x: loc.x, y: loc.y };
            comm.send_message('target_cursor', loc);
            if (bridge.targetPreview) bridge.targetPreview(loc);
          }
          return;
        }
        if (
          mode === 'map' &&
          player.pos &&
          loc.x === player.pos.x &&
          loc.y === player.pos.y &&
          bridge.selfTap
        ) {
          selected = null;
          bridge.selfTap();
          return;
        }
        // A creature, an item or a feature: the shell shows what it is and
        // what can be done; tapping it again does upstream's click (travel,
        // or attack a hostile in reach).
        if (mode === 'map' && selectable(loc)) {
          // A second tap acts only while that cell's card is still open: a
          // dismissed card makes the next tap show it again, never move or
          // swap places unasked.
          var card_open = !bridge.inspecting || bridge.inspecting({ x: loc.x, y: loc.y });
          if (!(selected && selected.x === loc.x && selected.y === loc.y && card_open)) {
            selected = loc;
            bridge.cellTap({ x: loc.x, y: loc.y });
            return;
          }
          selected = null;
        } else if (mode === 'map') {
          selected = null;
          if (bridge.cellTap) bridge.cellTap(null);
        }
      }
      return stock.apply(this, arguments);
    };
    return function (next) {
      if (next !== mode) {
        pending = null;
        selected = null;
      }
      mode = next;
    };
  }

  /**
   * A cell's creature or player as a picture (no floor, cloud or health bar):
   * the client's own cell renderer drawing what the map knows there, for the
   * shell's portrait and inspection cards. '' when nothing is known there.
   */
  function cell_sprites(cell_renderer, map_knowledge, player) {
    return function (x, y, size) {
      size = size || 64;
      var map_cell = map_knowledge.get(x, y);
      if (!map_cell || !map_cell.t) return '';
      var canvas = document.createElement('canvas');
      var ratio = window.devicePixelRatio || 1;
      canvas.width = canvas.height = Math.floor(size * ratio);
      var r = new cell_renderer.DungeonCellRenderer();
      r.init(canvas);
      r.set_cell_size(size, size);
      // Skip the cell's black fill and bars: just the sprite.
      r.ctx.fillRect = function () {};
      var t = map_cell.t;
      var clone = Object.assign({}, map_cell, {
        t: Object.assign({}, t, { bg: 0, cloud: 0, ov: undefined, icons: [], flv: { f: 0, s: 0 } }),
        flc: 0,
        mon: map_cell.mon,
      });
      var pos = player.pos;
      try {
        // Not the player's cell for the renderer (no hp bar, no cursor).
        player.pos = { x: -1000, y: -1000 };
        r.render_cell(x, y, 0, 0, clone, clone.t);
      } catch (err) {
        console.error('Drawing a sprite failed', err);
        return '';
      } finally {
        player.pos = pos;
      }
      try {
        return canvas.toDataURL();
      } catch {
        return '';
      }
    };
  }

  /** The shell's fonts (its @font-face rules, same origin) for the restyled menus. */
  function copy_fonts() {
    if (document.getElementById('dce-fonts')) return;
    var parent_doc;
    try {
      parent_doc = window.parent.document;
    } catch {
      return;
    }
    var css = [];
    Array.prototype.forEach.call(parent_doc.styleSheets, function (sheet) {
      var rules;
      try {
        rules = sheet.cssRules;
      } catch {
        return;
      }
      var base = sheet.href || parent_doc.baseURI;
      Array.prototype.forEach.call(rules || [], function (rule) {
        if (rule.type !== 5) return; // CSSRule.FONT_FACE_RULE
        if (!/Barlow|Plex/i.test(rule.cssText)) return;
        css.push(
          rule.cssText.replace(/url\((['"]?)([^'")]+)\1\)/g, function (_, q, url) {
            return 'url("' + new URL(url, base).href + '")';
          }),
        );
      });
    });
    var style = document.createElement('style');
    style.id = 'dce-fonts';
    style.textContent = css.join('\n');
    document.head.append(style);
  }

  function load_markup() {
    // Upstream's game.html, as the server would send it: without its script
    // (we load the client below) and stylesheets (index.html links them), and
    // with the server's per-version path pointing at our copy of the client.
    return fetch('game.html')
      .then(function (response) {
        return response.text();
      })
      .then(function (html) {
        return html
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<link[^>]*>/gi, '')
          .replace(/\/gamedata\/\{\{\s*version\s*\}\}\//g, 'game/');
      });
  }

  /** Resolves once the tile sheets in the markup have loaded (as upstream's waitForImages). */
  function images_loaded(root) {
    var images = Array.prototype.slice.call(root.querySelectorAll('img'));
    return Promise.all(
      images.map(function (image) {
        if (image.complete) return null;
        return new Promise(function (resolve) {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', resolve, { once: true });
        });
      }),
    );
  }

  // jQuery first: key_conversion.js (like the lobby) uses the global $ as it loads.
  require(['jquery'], function () {
    require(['jquery', 'client', 'comm'], function ($, client, comm) {
      load_markup().then(function (markup) {
        /** Fresh client state for a game process, as when the server sends the client. */
        function start() {
          client.inhibit_messages();
          $('#game').html(markup);
          $(document).trigger('game_preinit');
          $(document).trigger('game_init');
          return images_loaded(document.getElementById('game')).then(function () {
            client.uninhibit_messages();
          });
        }
        require([
          'game/game',
          'game/minimap',
          'game/enums',
          'game/display',
          'game/map_knowledge',
          'game/player',
          'game/tileinfo-dngn',
          'game/tileinfo-feat',
          'game/dungeon_renderer',
          'game/options',
          'game/tileinfos',
          'game/cell_renderer',
        ], function (
          game,
          minimap,
          enums,
          display,
          map_knowledge,
          player,
          dngn,
          feat,
          renderer,
          options,
          tileinfos,
          cell_renderer,
        ) {
          // Interface data the WebTiles client has no use for (tileweb.cc ra_*).
          comm.register_handlers({ ra_desc: function () {} });
          attach_long_press();
          map_gestures(renderer, options, minimap, enums);
          var set_tap_mode = tap_policy(renderer, player, options, comm, map_knowledge, enums);
          var sprites = cell_sprites(cell_renderer, map_knowledge, player);
          var tile_image = tile_images(tileinfos);
          order_newgame_choices();
          preview_newgame_choices($);
          var read_map_context = map_context_reader(map_knowledge, player, enums, dngn, feat);
          var last_map_context = '';
          client.on_map_change(function () {
            if (!bridge.mapContext) return;
            var context;
            try {
              context = read_map_context();
            } catch (err) {
              console.error('Reading the map context failed', err);
              return;
            }
            var text = JSON.stringify(context);
            if (text === last_map_context) return;
            last_map_context = text;
            bridge.mapContext(context);
          });
          var shell_classes = [];
          var minimap_open = false;
          function apply_classes() {
            document.documentElement.className = shell_classes
              .concat(minimap_open ? ['minimap-open'] : [])
              .join(' ');
          }
          /** Width for the minimap while it is shown as a popup on phones. */
          function popup_width() {
            return Math.min(window.innerWidth - 24, (window.innerHeight - 24) * (enums.gxm / enums.gym));
          }
          // Phones hide the stats column (it opens as a drawer), so the client
          // sizes the minimap beside it to zero width, and drawing a zero-size
          // canvas throws. Keep it at least one pixel per map cell; while the
          // minimap popup is open, use the popup's size.
          var fit_minimap = minimap.fit_to;
          minimap.fit_to = function (width) {
            var args = Array.prototype.slice.call(arguments);
            args[0] = minimap_open
              ? popup_width()
              : shell_classes.indexOf('dce') >= 0
                ? enums.gxm * 4
                : Math.max(width || 0, enums.gxm);
            return fit_minimap.apply(this, args);
          };
          function set_minimap(open) {
            minimap_open = open;
            apply_classes();
            minimap.fit_to(0);
            display.invalidate(true);
            display.display();
            minimap.update_overlay();
          }
          // Tapping outside the popup closes it.
          document.addEventListener('click', function (event) {
            if (minimap_open && event.target === document.getElementById('right_column')) set_minimap(false);
          });
          start().then(function () {
            bridge.ready({
              receive: client.receive,
              key: press,
              restart: function () {
                $(document).trigger('game_cleanup');
                last_map_context = '';
                start();
              },
              setClasses: function (classes) {
                var was_dce = shell_classes.indexOf('dce') >= 0;
                shell_classes = classes;
                apply_classes();
                if (!was_dce && classes.indexOf('dce') >= 0) {
                  copy_fonts();
                  minimap.fit_to(0);
                }
              },
              cellRect: function (x, y) {
                var canvas = renderer.element;
                if (!canvas || !renderer.view || !renderer.in_view(x, y)) return null;
                var rect = canvas.getBoundingClientRect();
                var w = rect.width / (renderer.cols || 1);
                var h = rect.height / (renderer.rows || 1);
                return {
                  left: rect.left + (x - renderer.view.x) * w,
                  top: rect.top + (y - renderer.view.y) * h,
                  width: w,
                  height: h,
                };
              },
              viewRect: function () {
                var canvas = renderer.element;
                if (!canvas) return null;
                var rect = canvas.getBoundingClientRect();
                return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
              },
              cellSprite: sprites,
              playerPos: function () {
                return player.pos ? { x: player.pos.x, y: player.pos.y } : null;
              },
              minimap: function () {
                return document.getElementById('minimap');
              },
              toggleMinimap: function () {
                set_minimap(!minimap_open);
                return minimap_open;
              },
              relayout: function () {
                $(window).trigger('resize');
              },
              send: comm.send_message,
              tileImage: tile_image,
              setTapMode: set_tap_mode,
            });
          });
        });
      });
    });
  });
})();
