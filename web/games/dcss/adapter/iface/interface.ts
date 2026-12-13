// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The crawler interface: the System's frame around the dungeon.
 *
 * Desktop: a top bar (crawler level, floor, district, experience; panel
 * tabs), a left panel (portrait, health, magic, the five attributes, unspent
 * points, statuses), the dungeon in the middle (~60% of the width), a right
 * panel (district map, objectives, companions, creatures in view) and a
 * bottom bar (expandable event feed, contextual actions, eight quick slots).
 *
 * Phones (portrait): a compact HUD (health, magic, level, floor, critical
 * statuses), the dungeon, contextual actions, six quick slots and the
 * navigation (Bag, Hero, Powers, Map, More); panels open full screen.
 *
 * Every number and button comes from the game's own state (the WebTiles
 * player/inventory messages and the engine's "ui" data) and sends the game's
 * own commands. Panels and announcements are views: they take no game time.
 */
import type { TouchAction, TouchControlLayout } from '@rogue-archive/game-api';
import { h, icon, pressable } from './dom.ts';
import { quip } from './copy.ts';
import { districtMap } from './districtmap.ts';
import { Effects, type Motion } from './effects.ts';
import { Feed, type FeedEntry } from './feed.ts';
import { inspectCard, disposition, dispositionChip } from './inspect.ts';
import { Announcer } from './announce.ts';
import { PANELS, Panels, itemKey, type PanelId, type SeenMonster } from './panels.ts';
import { MAX_SLOTS, QuickSlots, type ResolvedSlot, type SlotCandidate } from './quickslots.ts';
import { STYLE } from './style.ts';
import { findCommand, type DcssContext } from '../input.ts';
import { PALETTE } from '../messages.ts';
import type { MapContext, PlayerState } from '../state.ts';
import {
  ATTRIBUTES,
  ObjectClass,
  Texture,
  stripArticle,
  type CellDescription,
  type Description,
  type EngineEvent,
  type InvItem,
  type ItemDescription,
  type UiData,
} from '../ui-data.ts';

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface IfaceHost {
  send(msg: string, data?: Record<string, unknown>): void;
  keys(keys: readonly string[]): void;
  /** A command of the adapter (DCSS command ids, `key:`/`type:` prefixes, latches). */
  command(id: string): void;
  menuThen(first: string, tag: string, then: readonly string[], prompt?: boolean): Promise<boolean>;
  /** Resolves true once the game reaches this context (false after `ms`). */
  waitFor(context: DcssContext, ms: number): Promise<boolean>;
  tile(tiles: readonly number[], tex: number): string;
  sprite(x: number, y: number, size?: number): string;
  playerPos(): { x: number; y: number } | null;
  /** A map cell's box in the mount, or null when not shown. */
  cellRect(x: number, y: number): Rect | null;
  minimap(): HTMLCanvasElement | null;
  /** Places the game frame in the mount. */
  placeFrame(rect: Rect): void;
  /** Shell commands (palette, keyboard, log, fullscreen, leave). */
  shell(command: string): void;
  /** Where the shell's movement pad goes (px from the mount's bottom and right). */
  padPlace(place: { bottom: number; right: number }): void;
  setting(key: string, value: string): void;
  focusGame(): void;
}

export interface IfaceView {
  /** A game process runs (not the start screen). */
  playing: boolean;
  inGame: boolean;
  context: DcssContext | null;
  ui: UiData;
  items: InvItem[];
  player: Partial<PlayerState>;
  map: MapContext & { monsters?: SeenMonster[] };
  aimPrompt: string;
  layout: TouchControlLayout | null;
  textInput: boolean;
}

export interface IfacePresentation {
  compact: boolean;
}

type Mode = 'desktop' | 'phone' | 'side';

/** Contexts where panels stay open (the game waits for a command, or works). */
const PANEL_CONTEXTS: ReadonlySet<DcssContext | null> = new Set(['map', 'busy', 'more']);

const THREAT_COLOUR = ['#8D97A5', '#D9DEE5', '#F5B942', '#D74747'];

/** Status lights that count as critical on the phone HUD (status.cc colours: red, light red, magenta). */
const CRITICAL_COLOURS = new Set([4, 12, 5, 13]);

export class CrawlerInterface {
  readonly root: HTMLDivElement;
  readonly #mount: HTMLElement;
  readonly #host: IfaceHost;
  readonly #style: HTMLStyleElement;
  #view: IfaceView | null = null;
  #mode: Mode = 'desktop';
  #compact = false;
  #frame: Rect = { left: 0, top: 0, width: 0, height: 0 };
  #motion: Motion = 'full';

  // Parts.
  readonly #feed = new Feed();
  readonly #slots = new QuickSlots();
  readonly #effects = new Effects();
  readonly #panels: Panels;
  readonly #announce: Announcer;
  readonly #desktop: HTMLDivElement;
  readonly #phone: HTMLDivElement;
  readonly #inspect: HTMLDivElement;
  readonly #aim: HTMLDivElement;
  readonly #picker: HTMLDivElement;
  readonly #viewframe: HTMLDivElement;

  // Desktop nodes.
  readonly #top: HTMLDivElement;
  readonly #left: HTMLDivElement;
  readonly #right: HTMLDivElement;
  readonly #bottom: HTMLDivElement;
  readonly #feedBox: HTMLDivElement;
  readonly #feedList: HTMLDivElement;
  readonly #prompt: HTMLDivElement;
  readonly #actions: HTMLDivElement;
  readonly #slotBar: HTMLDivElement;
  // Phone nodes.
  readonly #hud: HTMLDivElement;
  readonly #ticker: HTMLDivElement;
  readonly #mbottom: HTMLDivElement;
  readonly #mactions: HTMLDivElement;
  readonly #mslots: HTMLDivElement;
  readonly #nav: HTMLElement;

  #feedExpanded = false;
  #feedRendered = 0;
  #signatures = new Map<string, string>();
  /** The cell being inspected and its description once it arrives. */
  #inspecting: { x: number; y: number; sprite: string; desc: CellDescription | null } | null = null;
  #descriptions = new Map<string, ItemDescription>();
  #asked = new Set<string>();
  /** What was announced already (baselines set when a game is first seen). */
  #seen: {
    game: number | null;
    xl: number;
    achievements: number;
    boxes: number;
    points: number;
    district: string;
    floor: number;
    safe: boolean;
    hp: number;
  } = { game: null, xl: 0, achievements: 0, boxes: 0, points: 0, district: '', floor: 0, safe: false, hp: 0 };
  #bosses = new Set<string>();
  /** Telegraphed cells (the latest 'warn' event), re-placed on every update. */
  #warnCells: [number, number][] = [];
  #keyTargets: Window[] = [];
  #portrait = '';
  #portraitAt = '';

  constructor(mount: HTMLElement, host: IfaceHost, motion: Motion) {
    this.#mount = mount;
    this.#host = host;
    this.#motion = motion;
    this.#effects.motion = motion;
    this.#style = h('style', { text: STYLE });
    this.root = h('div', { class: 'wt', 'data-motion': motion, 'data-testid': 'wt' });

    this.#panels = new Panels({
      send: (msg, data) => host.send(msg, data),
      keys: (keys) => host.keys(keys),
      menuThen: (first, tag, then, prompt) => host.menuThen(first, tag, then, prompt),
      tile: (tiles, tex) => host.tile(tiles, tex),
      itemDescription: (request, name) => this.#itemDescription(request, name),
      portrait: () => this.#portraitImage(),
      minimap: () => host.minimap(),
      pin: (key, label) => this.#openPicker({ pinKey: key, label }),
      shell: (command) => host.shell(command),
      setMotion: (value) => this.setMotion(value, true),
      close: () => this.closePanel(),
    });
    this.#announce = new Announcer({
      tile: (tiles) => host.tile(tiles, Texture.MAIN),
      reducedMotion: () => this.#reduced(),
      changed: () => this.root.toggleAttribute('data-cast', this.#announce.active),
    });

    // Desktop.
    this.#top = h('div', { class: 'wt-chrome wt-top', 'data-testid': 'wt-top' });
    this.#left = h('div', { class: 'wt-chrome wt-side wt-left', 'data-testid': 'wt-left' });
    this.#right = h('div', { class: 'wt-chrome wt-side wt-right', 'data-testid': 'wt-right' });
    this.#feedList = h('div', { class: 'wt-feed__list', role: 'log', 'aria-live': 'polite', 'data-testid': 'wt-feed' });
    this.#prompt = h('div', { class: 'wt-prompt', hidden: true });
    this.#feedBox = h('div', { class: 'wt-feed' }, [
      h('div', { class: 'wt-feed__head' }, [
        h('span', { class: 'wt-label', text: 'Event feed' }),
        h('span', { style: 'flex:1' }),
        h('button', {
          type: 'button',
          class: 'wt-chip',
          text: 'Comms',
          onClick: () => this.togglePanel('comms'),
        }),
        h(
          'button',
          {
            type: 'button',
            class: 'wt-chip',
            'data-testid': 'wt-feed-expand',
            onClick: () => this.#setFeedExpanded(!this.#feedExpanded),
          },
          ['Expand'],
        ),
      ]),
      this.#feedList,
      this.#prompt,
    ]);
    this.#actions = h('div', { class: 'wt-actions', role: 'toolbar', 'aria-label': 'Actions', 'data-testid': 'wt-actions' });
    this.#slotBar = h('div', { class: 'wt-slots', role: 'toolbar', 'aria-label': 'Quick slots', 'data-testid': 'wt-slots' });
    this.#bottom = h('div', { class: 'wt-chrome wt-bottom', 'data-testid': 'wt-bottom' }, [
      this.#feedBox,
      h('div', { class: 'wt-dock' }, [this.#actions, this.#slotBar]),
    ]);
    this.#desktop = h('div', { class: 'wt-desktop' }, [this.#top, this.#left, this.#right, this.#bottom]);

    // Phone.
    this.#hud = h('div', { class: 'wt-chrome wt-hud', 'data-testid': 'wt-hud' });
    this.#ticker = h('div', { class: 'wt-ticker', 'data-empty': 'true', 'data-testid': 'wt-ticker' });
    this.#ticker.addEventListener('click', () => this.togglePanel('comms'));
    this.#mactions = h('div', { class: 'wt-mactions', role: 'toolbar', 'aria-label': 'Actions', 'data-testid': 'wt-mactions' });
    this.#mslots = h('div', { class: 'wt-mslots', role: 'toolbar', 'aria-label': 'Quick slots', 'data-testid': 'wt-mslots' });
    this.#nav = h('nav', { class: 'wt-nav', 'aria-label': 'Crawler' });
    this.#mbottom = h('div', { class: 'wt-chrome wt-mbottom', 'data-testid': 'wt-mbottom' }, [
      this.#mactions,
      this.#mslots,
      this.#nav,
    ]);
    this.#phone = h('div', { class: 'wt-phone' }, [this.#hud, this.#ticker, this.#mbottom]);

    this.#viewframe = h('div', { class: 'wt-viewframe' });
    this.#inspect = h('div', { class: 'wt-inspect-wrap', hidden: true });
    this.#aim = h('div', { class: 'wt-aim', role: 'status', hidden: true });
    this.#picker = h('div', { class: 'wt-picker', hidden: true });
    this.#picker.addEventListener('click', (event) => {
      if (event.target === this.#picker) this.#closePicker();
    });

    this.root.append(
      this.#viewframe,
      this.#effects.element,
      this.#desktop,
      this.#phone,
      this.#announce.banners,
      this.#aim,
      this.#inspect,
      this.#panels.element,
      this.#picker,
      this.#announce.stage,
    );
    mount.append(this.#style, this.root);
    this.listenForKeys(window);
    // Desktop: after a click on the chrome, keys go back to the game (a focused
    // button would otherwise keep them), unless a panel or overlay wants them.
    this.root.addEventListener('click', (event) => {
      if (this.#mode !== 'desktop' || (event.target as HTMLElement | null)?.closest('input, textarea, select')) return;
      queueMicrotask(() => {
        if (!this.#panels.open && !this.#announce.active && this.#picker.hidden) this.#host.focusGame();
      });
    });
  }

  destroy(): void {
    clearTimeout(this.#portraitRetry);
    for (const target of this.#keyTargets.splice(0)) {
      try {
        target.removeEventListener('keydown', this.#onKey, true);
      } catch {
        // The game frame may be gone.
      }
    }
    this.root.remove();
    this.#style.remove();
  }

  get currentPanel(): PanelId | null {
    return this.#panels.open;
  }

  get motion(): Motion {
    return this.#motion;
  }

  setMotion(motion: Motion, persist = false): void {
    this.#motion = motion;
    this.#effects.motion = motion;
    this.root.dataset.motion = motion;
    if (persist) this.#host.setting('animations', motion);
  }

  #reduced(): boolean {
    return (
      this.#motion !== 'full' ||
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
    );
  }

  // ---------------------------------------------------------------- layout

  setPresentation(presentation: IfacePresentation): void {
    this.#compact = presentation.compact;
    this.layout();
  }

  /** Places the chrome and the game frame for the mount's size. */
  layout(): void {
    const rect = this.#mount.getBoundingClientRect();
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    const view = this.#view;
    const mode: Mode = !this.#compact ? 'desktop' : H >= W ? 'phone' : 'side';
    this.#mode = mode;
    this.root.className = `wt wt--${mode}${mode === 'phone' || mode === 'side' ? ' wt--mobile' : ''}`;
    const playing = !!view?.playing;
    const inGame = playing && !!view?.inGame && !!view?.player.hp_max;
    this.root.dataset.ingame = String(inGame);
    this.#desktop.hidden = mode !== 'desktop' || !playing;
    this.#phone.hidden = mode === 'desktop' || !playing;
    // Before the dungeon (character creation): only the actions.
    for (const node of [this.#top, this.#left, this.#right, this.#hud, this.#ticker, this.#mslots, this.#nav])
      node.hidden = !inGame;
    this.#feedBox.hidden = !inGame;
    this.#slotBar.hidden = !inGame;
    this.#viewframe.hidden = !inGame;

    let frame: Rect;
    let panel: Rect;
    let pad = { bottom: 8, right: 8 };
    if (!playing) {
      frame = { left: 0, top: 0, width: W, height: H };
      panel = frame;
    } else if (mode === 'desktop') {
      const topH = inGame ? 48 : 0;
      const bottomH = inGame ? 150 : Math.max(56, this.#bottom.offsetHeight);
      const leftW = inGame ? (W >= 1360 ? 272 : W >= 1100 ? 236 : 208) : 0;
      const rightW = inGame ? (W >= 1360 ? 300 : W >= 1100 ? 256 : 220) : 0;
      Object.assign(this.#top.style, { height: `${topH}px` });
      Object.assign(this.#left.style, { width: `${leftW}px`, bottom: `${bottomH}px` });
      Object.assign(this.#right.style, { width: `${rightW}px`, bottom: `${bottomH}px` });
      Object.assign(this.#bottom.style, { height: inGame ? `${bottomH}px` : 'auto' });
      this.#bottom.dataset.slim = String(!inGame);
      frame = { left: leftW, top: topH, width: W - leftW - rightW, height: H - topH - bottomH };
      panel = frame;
    } else if (mode === 'phone') {
      const hudH = inGame ? this.#hud.offsetHeight || 60 : 0;
      const bottomH = this.#mbottom.offsetHeight || 160;
      frame = { left: 0, top: hudH, width: W, height: Math.max(80, H - hudH - bottomH) };
      const navH = inGame ? this.#nav.offsetHeight || 50 : 0;
      panel = { left: 0, top: 0, width: W, height: H - navH };
      this.#ticker.style.top = `${hudH}px`;
      Object.assign(this.#hud.style, { left: '0px', width: '', right: '0px' });
      Object.assign(this.#mbottom.style, { left: '0px', width: '', top: '' });
      pad = { bottom: bottomH + 8, right: 8 };
    } else {
      const sideW = Math.min(260, Math.max(200, Math.round(W * 0.3)));
      Object.assign(this.#hud.style, { left: `${W - sideW}px`, width: `${sideW}px`, right: '' });
      const hudH = inGame ? this.#hud.offsetHeight || 60 : 0;
      Object.assign(this.#mbottom.style, { left: `${W - sideW}px`, width: `${sideW}px`, top: `${hudH}px` });
      frame = { left: 0, top: 0, width: W - sideW, height: H };
      panel = { left: 0, top: 0, width: W, height: H };
      this.#ticker.style.top = '0px';
      this.#ticker.style.right = `${sideW}px`;
      pad = { bottom: 8, right: sideW + 8 };
    }
    this.#frame = frame;
    this.#host.placeFrame(frame);
    this.#host.padPlace(pad);
    const place = (node: HTMLElement, r: Rect) =>
      Object.assign(node.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    place(this.#viewframe, frame);
    this.#effects.place(frame);
    place(this.#panels.element, panel);
    Object.assign(this.#announce.banners.style, {
      left: `${frame.left}px`,
      width: `${frame.width}px`,
      top: `${frame.top + (mode === 'desktop' ? 14 : 44)}px`,
    });
    Object.assign(this.#aim.style, { left: `${frame.left + 10}px`, top: `${frame.top + 10}px`, maxWidth: `${frame.width - 20}px` });
    if (mode === 'desktop') {
      Object.assign(this.#inspect.style, {
        left: `${frame.left + frame.width - Math.min(360, frame.width - 20) - 10}px`,
        top: `${frame.top + 10}px`,
        width: `${Math.min(360, frame.width - 20)}px`,
        bottom: '',
        maxHeight: `${frame.height - 20}px`,
      });
    } else {
      Object.assign(this.#inspect.style, {
        left: `${frame.left}px`,
        width: `${frame.width}px`,
        top: '',
        bottom: `${H - frame.top - frame.height}px`,
        maxHeight: `${Math.round(frame.height * 0.7)}px`,
      });
    }
  }

  // ---------------------------------------------------------------- update

  update(view: IfaceView): void {
    const previous = this.#view;
    this.#view = view;
    const ui = view.ui;
    if (ui.crawler && view.player.name) this.#slots.load(`${view.player.name}:${ui.world.game ?? ''}`);
    this.#announceChanges(view);
    if (this.#panels.open && !PANEL_CONTEXTS.has(view.context)) this.#panels.hide();
    if (this.#inspecting && view.context !== 'map' && view.context !== 'busy' && view.context !== 'more')
      this.#closeInspect();
    if (
      this.#inspecting &&
      previous?.player.pos &&
      view.player.pos &&
      (previous.player.pos.x !== view.player.pos.x || previous.player.pos.y !== view.player.pos.y)
    )
      this.#closeInspect();
    this.#panels.update({ ...view, feed: this.#feed.entries, motion: this.#motion });
    const wasInGame = this.root.dataset.ingame === 'true';
    const inGame = view.playing && view.inGame && !!view.player.hp_max;
    if (wasInGame !== inGame || previous?.playing !== view.playing) this.layout();
    if (view.playing) this.#render(view);
    this.#renderAim(view);
  }

  #changed(key: string, value: unknown): boolean {
    const signature = JSON.stringify(value);
    if (this.#signatures.get(key) === signature) return false;
    this.#signatures.set(key, signature);
    return true;
  }

  #render(view: IfaceView): void {
    const actions = this.#actionList(view);
    const candidates = this.#candidates(view);
    const count = this.#mode === 'desktop' ? MAX_SLOTS : 6;
    const slots = this.#slots.resolve(candidates, count);
    const slotSig = slots.map((slot) => [
      slot.index,
      slot.pinned,
      slot.missing,
      slot.candidate && [slot.candidate.key, slot.candidate.qty, slot.candidate.tag, slot.candidate.enabled, slot.candidate.image.length],
    ]);
    if (this.#mode === 'desktop') {
      if (this.#changed('top', [view.player.xl, view.player.progress, view.ui.crawler?.floor, view.ui.crawler?.district, view.ui.crawler?.safe, this.#panels.open, view.ui.unopened_boxes, view.ui.crawler?.points, view.ui.floor.length]))
        this.#renderTop(view);
      this.#portraitImage();
      if (this.#changed('left', [this.#portraitAt, this.#portrait.length, view.player.name, view.player.title, view.player.hp, view.player.hp_max, view.player.mp, view.player.mp_max, view.ui.crawler, view.player.str, view.player.int, view.player.dex, view.player.ac, view.player.ev, view.player.sh, view.player.status, view.player.gold]))
        this.#renderLeft(view);
      if (this.#changed('right', [view.ui.world, view.ui.district, view.ui.contracts, view.ui.companions, view.ui.unopened_boxes, view.map.monsters, view.ui.crawler?.safe]))
        this.#renderRight(view);
      if (this.#changed('actions', [view.context, actions])) this.#renderActions(this.#actions, actions, view);
      if (this.#changed('slots', slotSig)) this.#renderSlots(this.#slotBar, slots, view);
      this.#renderFeed(view);
    } else {
      this.#portraitImage();
      if (this.#changed('hud', [this.#portrait.length, this.#portraitAt, view.player.hp, view.player.hp_max, view.player.mp, view.player.mp_max, view.player.xl, view.ui.crawler?.floor, view.ui.crawler?.district, view.player.status, view.ui.crawler?.points, view.ui.crawler?.safe]))
        this.#renderHud(view);
      if (this.#changed('mactions', [view.context, actions])) this.#renderActions(this.#mactions, actions, view);
      if (this.#changed('mslots', slotSig)) this.#renderSlots(this.#mslots, slots, view);
      if (this.#changed('nav', [this.#panels.open, view.ui.unopened_boxes, view.ui.crawler?.points, view.ui.floor.length]))
        this.#renderNav(view);
      this.#renderTicker();
      // The bottom's height can change (actions come and go): re-place the frame.
      const bottom = this.#mbottom.offsetHeight;
      if (this.#changed('mbottom-h', bottom)) this.layout();
    }
  }

  // -------------------------------------------------------- desktop chrome

  #renderTop(view: IfaceView): void {
    const p = view.player;
    const c = view.ui.crawler;
    const floor = c?.floor || view.ui.world.floor || 0;
    const badge = (id: PanelId): number =>
      id === 'feats' ? view.ui.unopened_boxes : id === 'hero' ? (c?.points ?? 0) : id === 'ground' ? view.ui.floor.length : 0;
    this.#top.replaceChildren(
      h('div', { class: 'wt-brand' }, [h('i'), 'Working Title']),
      h('div', { class: 'wt-stat' }, [
        h('span', { class: 'wt-label', text: 'Crawler' }),
        h('b', { class: 'wt-num', text: `Lv ${p.xl ?? 0}`, 'data-testid': 'wt-level' }),
      ]),
      h('div', { class: 'wt-stat' }, [
        h('span', { class: 'wt-label', text: 'Floor' }),
        h('b', { class: 'wt-num', text: floor ? String(floor) : '—', 'data-testid': 'wt-floor' }),
      ]),
      h('div', { class: 'wt-stat wt-stat--district' }, [
        h('span', { class: 'wt-label', text: c?.safe ? 'District · safe room' : 'District' }),
        h('b', { text: c?.district || p.place || '—', 'data-testid': 'wt-district', style: c?.safe ? 'color:var(--green)' : undefined }),
      ]),
      h('div', { class: 'wt-stat wt-stat--xp' }, [
        h('span', { class: 'wt-label', text: `Experience · ${p.progress ?? 0}% to level ${(p.xl ?? 0) + 1}` }),
        h('div', { class: 'wt-bar', 'data-kind': 'xp', style: `--v:${(p.progress ?? 0) / 100}` }, [h('i'), h('b')]),
      ]),
      h(
        'div',
        { class: 'wt-tabs', role: 'toolbar', 'aria-label': 'Panels' },
        [
          ...PANELS.filter((panel) => panel.id !== 'ground' || view.ui.floor.length > 0).map((panel) =>
            h(
              'button',
              {
                type: 'button',
                class: 'wt-tab',
                'aria-pressed': String(this.#panels.open === panel.id),
                'data-panel': panel.id,
                title: panel.key ? `${panel.label} (${panel.key})` : panel.label,
                onClick: () => this.togglePanel(panel.id),
              },
              [
                icon(panel.icon, 16),
                panel.label,
                badge(panel.id) ? h('span', { class: 'wt-badge', text: String(badge(panel.id)) }) : null,
              ],
            ),
          ),
          h(
            'button',
            { type: 'button', class: 'wt-tab', title: 'Full screen', 'aria-label': 'Full screen', onClick: () => this.#host.shell('shell:fullscreen') },
            [icon('full', 16)],
          ),
          h(
            'button',
            { type: 'button', class: 'wt-tab', title: 'Commands and settings', 'aria-label': 'Menu', onClick: () => this.#host.shell('shell:palette') },
            [icon('menu', 16)],
          ),
        ],
      ),
    );
  }

  #renderLeft(view: IfaceView): void {
    const p = view.player;
    const c = view.ui.crawler;
    const portrait = this.#portrait;
    const hpLow = !!p.hp_max && (p.hp ?? 0) <= p.hp_max * 0.3;
    const attrs = h('div', { class: 'wt-attrs', 'data-testid': 'wt-attrs' });
    ATTRIBUTES.forEach((attr, i) => {
      const value = c?.attrs[i] ?? [p.str, p.dex, undefined, p.int, undefined][i];
      attrs.append(
        h('div', { class: 'wt-attr', title: attr.name }, [
          h('b', { text: value === undefined ? '—' : String(value) }),
          h('span', { text: attr.key }),
        ]),
      );
    });
    const statuses = (p.status ?? []).filter((status) => status.light);
    this.#left.replaceChildren(
      h('div', { class: 'wt-card' }, [
        h('div', { class: 'wt-ident' }, [
          h(
            'button',
            { type: 'button', class: 'wt-portrait', style: 'cursor:pointer;padding:0', 'aria-label': 'Character sheet', onClick: () => this.togglePanel('hero') },
            [portrait ? h('img', { src: portrait, alt: '' }) : icon('hero', 40)],
          ),
          h('div', { style: 'min-width:0' }, [
            h('div', { class: 'wt-name', text: p.name ?? '' }),
            h('div', { class: 'wt-sub', text: c?.occupation ? `Formerly: ${c.occupation}` : (p.title ?? '') }),
            h('div', { class: 'wt-sub', text: `${c?.race || p.species || ''} · ${c?.cls || 'Unassigned'}` }),
          ]),
        ]),
        h('div', { class: 'wt-vital' }, [
          h('span', { class: 'wt-label', text: 'HP' }),
          h('div', { class: 'wt-bar', 'data-kind': 'hp', 'data-low': String(hpLow), style: `--v:${p.hp_max ? (p.hp ?? 0) / p.hp_max : 0}` }, [h('i'), h('b')]),
          h('span', { class: 'wt-num', text: `${p.hp ?? 0}/${p.hp_max ?? 0}`, 'data-testid': 'wt-hp' }),
        ]),
        h('div', { class: 'wt-vital' }, [
          h('span', { class: 'wt-label', text: 'MP' }),
          h('div', { class: 'wt-bar', 'data-kind': 'mp', style: `--v:${p.mp_max ? (p.mp ?? 0) / p.mp_max : 0}` }, [h('i'), h('b')]),
          h('span', { class: 'wt-num', text: `${p.mp ?? 0}/${p.mp_max ?? 0}` }),
        ]),
      ]),
      h('div', { class: 'wt-card' }, [
        h('div', { class: 'wt-sec', text: 'Attributes' }),
        attrs,
        c && c.points > 0
          ? h('button', { type: 'button', class: 'wt-points', style: 'width:100%;cursor:pointer', onClick: () => this.togglePanel('hero') }, [
              h('span', { text: c.alloc ? 'Unspent points · spend in a safe room' : 'Unspent attribute points' }),
              h('b', { text: String(c.points), 'data-testid': 'wt-points' }),
            ])
          : null,
        h('div', { class: 'wt-defs' }, [
          h('div', {}, [h('span', { text: 'AC' }), h('b', { class: 'wt-num', text: String(p.ac ?? 0) })]),
          h('div', {}, [h('span', { text: 'EV' }), h('b', { class: 'wt-num', text: String(p.ev ?? 0) })]),
          h('div', {}, [h('span', { text: 'SH' }), h('b', { class: 'wt-num', text: String(p.sh ?? 0) })]),
        ]),
        h('div', { class: 'wt-note', text: `Gold ${p.gold ?? 0}` }),
      ]),
      h('div', { class: 'wt-card' }, [
        h('div', { class: 'wt-sec' }, ['Status', h('small', { text: statuses.length ? String(statuses.length) : '' })]),
        statuses.length
          ? h(
              'div',
              { class: 'wt-statuses', 'data-testid': 'wt-statuses' },
              statuses.map((status) =>
                h('span', {
                  class: 'wt-status',
                  'data-bad': String(status.col !== undefined && CRITICAL_COLOURS.has(status.col)),
                  style: status.col !== undefined ? `color:${PALETTE[status.col] ?? 'inherit'}` : undefined,
                  title: status.desc || status.text || status.light,
                  text: status.light,
                }),
              ),
            )
          : h('div', { class: 'wt-empty', text: 'Nothing affecting you.' }),
      ]),
    );
  }

  #renderRight(view: IfaceView): void {
    const ui = view.ui;
    const objectives = h('div', {});
    for (const line of ui.district)
      objectives.append(h('div', { class: 'wt-obj' }, [h('i'), h('span', {}, [h('b', { text: `${line.title}: ` }), line.text])]));
    for (const line of ui.contracts)
      objectives.append(h('div', { class: 'wt-obj', 'data-tone': 'gold' }, [h('i'), h('span', {}, [h('b', { text: `${line.title}: ` }), line.text])]));
    if (ui.unopened_boxes > 0)
      objectives.append(
        h('div', { class: 'wt-obj', 'data-tone': 'gold' }, [
          h('i'),
          h('span', {
            text: `Open ${ui.unopened_boxes} reward box${ui.unopened_boxes === 1 ? '' : 'es'} in a safe room${ui.crawler?.safe ? ' (you are in one)' : ''}.`,
          }),
        ]),
      );
    if (!objectives.childElementCount) objectives.append(h('div', { class: 'wt-empty', text: 'No standing objectives. Survive.' }));

    const monsters = view.map.monsters ?? [];
    const inView = h('div', { 'data-testid': 'wt-inview' });
    for (const mon of monsters.slice(0, 8)) {
      const d = disposition({ att: mon.att, attrs: [], candidate: false, companion: false });
      inView.append(
        h(
          'button',
          {
            type: 'button',
            class: 'wt-row',
            style: `min-height:38px;--tone:${mon.threat >= 0 ? (THREAT_COLOUR[mon.threat] ?? 'var(--line)') : 'var(--line)'}`,
            onClick: () => this.cellTap({ x: mon.x, y: mon.y }),
          },
          [
            h('span', { class: 'wt-row__main' }, [h('span', { class: 'wt-row__name', text: stripArticle(mon.name) })]),
            dispositionChip(d),
          ],
        ),
      );
    }
    if (!monsters.length) inView.append(h('div', { class: 'wt-empty', text: 'Nothing in sight.' }));

    const companions = h('div', {});
    for (const comp of ui.companions)
      companions.append(
        h('div', { class: 'wt-comp' }, [
          comp.seen && comp.x !== undefined && comp.y !== undefined
            ? h('img', { src: this.#host.sprite(comp.x, comp.y, 36), alt: '' })
            : h('span', { class: 'wt-box-glyph', text: '?' }),
          h('div', { style: 'min-width:0' }, [
            h('b', { text: comp.name }),
            h('div', { class: 'wt-row__meta', text: comp.seen ? `${comp.kind} · ${comp.health ?? ''}` : `${comp.kind} · not in view` }),
            comp.seen && comp.dam !== undefined
              ? h('div', { class: 'wt-healthbar', style: '--hc:var(--green)' }, Array.from({ length: 6 }, (_, i) => h('i', { 'data-on': String(i < 6 - (comp.dam ?? 0)) })))
              : null,
          ]),
        ]),
      );
    if (!ui.companions.length) companions.append(h('div', { class: 'wt-empty', text: 'None bonded. Treats help.' }));

    const mapNode = ui.world.maps.length
      ? districtMap(ui.world)
      : h('div', { class: 'wt-empty', text: 'No district data on this level.' });
    const mapButton = h('button', { type: 'button', style: 'display:block;width:100%;padding:0;border:0;background:none;cursor:pointer', 'aria-label': 'Open the district map', onClick: () => this.togglePanel('map') }, [mapNode]);
    this.#right.replaceChildren(
      h('div', { class: 'wt-card', 'data-testid': 'wt-dmap-card' }, [
        h('div', { class: 'wt-sec' }, ['District map', h('small', { text: ui.world.floor ? `F${ui.world.floor}` : '' })]),
        mapButton,
      ]),
      h('div', { class: 'wt-card' }, [h('div', { class: 'wt-sec', text: 'Objectives' }), objectives]),
      h('div', { class: 'wt-card' }, [h('div', { class: 'wt-sec', text: 'Companions' }), companions]),
      h('div', { class: 'wt-card' }, [h('div', { class: 'wt-sec' }, ['In view', h('small', { text: monsters.length ? String(monsters.length) : '' })]), inView]),
    );
  }

  #renderFeed(view: IfaceView): void {
    const entries = this.#feed.entries;
    const last = entries[entries.length - 1]?.id ?? 0;
    if (last !== this.#feedRendered || this.#feedList.childElementCount === 0) {
      this.#feedRendered = last;
      const shown = entries.slice(-80);
      const latestTurn = shown[shown.length - 1]?.turn;
      this.#feedList.replaceChildren(
        ...shown.map((entry) =>
          h('div', { class: 'wt-feed__item', 'data-ch': entry.tone, 'data-old': String(entry.turn !== undefined && latestTurn !== undefined && entry.turn < latestTurn - 20) }, [
            entry.turn !== undefined ? h('span', { class: 'wt-feed__turn', text: String(entry.turn) }) : null,
            ...entry.runs.map((run) => h('span', { style: run.color && entry.tone === 'plain' ? `color:${run.color}` : undefined, text: run.text })),
            entry.repeats > 1 ? h('span', { class: 'wt-feed__turn', text: ` ×${entry.repeats}` }) : null,
          ]),
        ),
      );
      this.#feedList.scrollTop = this.#feedList.scrollHeight;
    }
    const prompt =
      view.context === 'more'
        ? 'More below: Enter or Continue'
        : view.context === 'yesno'
          ? 'The game asks: answer below (y / n)'
          : view.context === 'prompt' || view.context === 'text'
            ? 'The game is waiting for your answer'
            : '';
    this.#prompt.hidden = !prompt;
    this.#prompt.textContent = prompt;
  }

  #setFeedExpanded(open: boolean): void {
    this.#feedExpanded = open;
    this.#feedBox.dataset.expanded = String(open);
    const button = this.#feedBox.querySelector('[data-testid=wt-feed-expand]');
    if (button) button.textContent = open ? 'Collapse' : 'Expand';
    this.#feedList.scrollTop = this.#feedList.scrollHeight;
  }

  // ---------------------------------------------------------- phone chrome

  #renderHud(view: IfaceView): void {
    const p = view.player;
    const c = view.ui.crawler;
    const floor = c?.floor || view.ui.world.floor || 0;
    const critical = (p.status ?? []).filter((status) => status.col !== undefined && CRITICAL_COLOURS.has(status.col)).slice(0, 3);
    const hpLow = !!p.hp_max && (p.hp ?? 0) <= p.hp_max * 0.3;
    this.#hud.replaceChildren(
      h('button', { type: 'button', class: 'wt-hud__face', 'aria-label': 'Character sheet', onClick: () => this.togglePanel('hero') }, [
        this.#portrait ? h('img', { src: this.#portrait, alt: '' }) : icon('hero', 28),
        c && c.points > 0 ? h('span', { class: 'wt-badge', text: String(c.points) }) : null,
      ]),
      h('div', { class: 'wt-hud__vitals' }, [
        h('div', { class: 'wt-hud__line' }, [
          h('div', { class: 'wt-bar', 'data-kind': 'hp', 'data-low': String(hpLow), style: `--v:${p.hp_max ? (p.hp ?? 0) / p.hp_max : 0}` }, [h('i'), h('b')]),
          h('span', { class: 'wt-num', text: `${p.hp ?? 0}/${p.hp_max ?? 0}`, 'data-testid': 'wt-hp' }),
        ]),
        h('div', { class: 'wt-hud__line' }, [
          h('div', { class: 'wt-bar', 'data-kind': 'mp', style: `--v:${p.mp_max ? (p.mp ?? 0) / p.mp_max : 0}` }, [h('i'), h('b')]),
          h('span', { class: 'wt-num', text: `${p.mp ?? 0}/${p.mp_max ?? 0}` }),
        ]),
        h('div', { class: 'wt-hud__meta' }, [
          h('b', { text: `Lv ${p.xl ?? 0}`, 'data-testid': 'wt-level' }),
          h('span', { text: '·' }),
          h('b', { text: floor ? `F${floor}` : (p.place ?? ''), 'data-testid': 'wt-floor' }),
          c?.district ? h('span', { text: `· ${c.district}`, style: c.safe ? 'color:var(--green)' : undefined }) : null,
          ...critical.map((status) => h('em', { text: status.light })),
        ]),
      ]),
      h(
        'button',
        { type: 'button', class: 'wt-icon-btn wt-hud__btn', 'aria-label': 'Comms and log', onClick: () => this.togglePanel('comms') },
        [icon('log', 20)],
      ),
    );
  }

  #renderTicker(): void {
    const entries = this.#feed.entries.slice(-3);
    const last = entries[entries.length - 1]?.id ?? 0;
    if (!this.#changed('ticker', [last, entries.map((e) => e.repeats)])) return;
    this.#ticker.dataset.empty = String(entries.length === 0);
    this.#ticker.replaceChildren(
      ...entries.map((entry, i) =>
        h('div', { class: 'wt-ticker__item', 'data-fresh': String(i === entries.length - 1), 'data-ch': entry.tone, text: `${entry.text}${entry.repeats > 1 ? ` ×${entry.repeats}` : ''}` }),
      ),
    );
  }

  #renderNav(view: IfaceView): void {
    const item = (id: PanelId, label: string, name: string, badge = 0) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(this.#panels.open === id || (id === 'more' && !!this.#panels.open && !['bag', 'hero', 'powers', 'map'].includes(this.#panels.open))),
          'data-panel': id,
          onClick: () => this.togglePanel(id),
        },
        [icon(name, 22), label, badge ? h('span', { class: 'wt-badge', text: String(badge) }) : null],
      );
    this.#nav.replaceChildren(
      item('bag', 'Bag', 'bag', view.ui.floor.length),
      item('hero', 'Hero', 'hero', view.ui.crawler?.points ?? 0),
      item('powers', 'Powers', 'powers'),
      item('map', 'Map', 'map'),
      item('more', 'More', 'more', view.ui.unopened_boxes),
    );
  }

  // ------------------------------------------------------ actions & slots

  /** The contextual actions: the touch layout's, without what the chrome already offers. */
  #actionList(view: IfaceView): TouchAction[] {
    const actions = (view.layout?.actions ?? []).map((action) => (typeof action === 'string' ? { command: action } : action));
    if (!view.inGame) return actions;
    // The phone's More and the desktop tabs cover the command palette.
    return actions.filter((action) => !(view.context === 'map' && action.command === 'shell:palette'));
  }

  #renderActions(container: HTMLElement, actions: TouchAction[], view: IfaceView): void {
    container.replaceChildren(
      ...actions.map((action) => {
        const command = findCommand(action.command);
        const label = action.label ?? command?.shortLabel ?? command?.label ?? action.command;
        const button = h('button', {
          type: 'button',
          class: 'wt-btn',
          'data-primary': action.emphasis === 'primary' ? 'true' : undefined,
          'aria-pressed': action.active ? 'true' : undefined,
          'data-wide': action.wide ? 'true' : undefined,
          'data-command': action.command,
          title: command?.shortcut ? `${command.label} (${command.shortcut})` : (command?.label ?? label),
          text: label,
        });
        const alternates = action.alternates ?? [];
        pressable(
          button,
          () => this.#runCommand(action.command),
          () => {
            if (alternates.length) this.#openPicker({ alternates: [action.command, ...alternates] });
          },
        );
        if (alternates.length) button.append(h('span', { class: 'wt-more-dot', 'aria-hidden': 'true' }));
        return button;
      }),
    );
    void view;
  }

  #runCommand(command: string): void {
    if (command.startsWith('rpg:')) {
      this.togglePanel(command.slice(4) as PanelId);
      return;
    }
    if (command === 'inventory' && this.#view?.context === 'map') {
      this.togglePanel('bag');
      return;
    }
    if (command.startsWith('shell:')) {
      this.#host.shell(command);
      return;
    }
    this.#closeInspect();
    this.#host.command(command);
  }

  #candidates(view: IfaceView): SlotCandidate[] {
    const host = this.#host;
    const out: SlotCandidate[] = [];
    for (const spell of view.ui.spells) {
      if (!spell.key) continue;
      out.push({
        key: `spell:${spell.name}`,
        label: spell.name,
        image: host.tile([spell.tile], spell.tex),
        tag: `${spell.fail}%`,
        enabled: spell.usable,
        use: () => void host.menuThen(spell.usable ? 'z' : 'Z', 'spell', [spell.key], true),
        info: () => this.openPanel('powers', { power: spell.name, tab: 'spells' }),
      });
    }
    for (const ability of view.ui.abilities) {
      if (!ability.key) continue;
      out.push({
        key: `ability:${ability.name}`,
        label: ability.name,
        image: host.tile([ability.tile], ability.tex),
        tag: ability.fail ? `${ability.fail}%` : undefined,
        enabled: ability.usable,
        use: () => void host.menuThen('a', 'ability', [ability.key]),
        info: () => this.openPanel('powers', { power: ability.name, tab: 'abilities' }),
      });
    }
    const usable = view.items
      .filter(
        (item) =>
          !item.useless &&
          (item.action_panel_order >= 0 || (view.ui.item_actions[item.slot] ?? []).some((action) => action[1] === 'evoke')),
      )
      .sort(
        (a, b) =>
          (a.action_panel_order < 0 ? 99 : a.action_panel_order) - (b.action_panel_order < 0 ? 99 : b.action_panel_order),
      );
    const seen = new Set<string>();
    for (const item of usable) {
      const key = itemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      const charges =
        item.base_type === ObjectClass.WANDS || item.base_type === ObjectClass.MISCELLANY
          ? undefined
          : item.quantity > 1
            ? String(item.quantity)
            : undefined;
      out.push({
        key,
        label: stripArticle(item.name),
        image: host.tile(item.tile, Texture.MAIN),
        qty: charges,
        tag: item.letter,
        enabled: true,
        use: () => {
          const actions = view.ui.item_actions[item.slot] ?? [];
          const evoke = actions.find((action) => action[1] === 'evoke');
          if (item.action_panel_order < 0 && evoke) host.send('ra_item', { slot: item.slot, key: evoke[0] });
          else host.send('inv_item_action', { slot: item.slot });
        },
        info: () => this.openPanel('bag', { item: item.slot }),
      });
    }
    return out;
  }

  #renderSlots(container: HTMLElement, slots: ResolvedSlot[], view: IfaceView): void {
    const desktop = this.#mode === 'desktop';
    container.replaceChildren(
      ...slots.map((slot) => {
        const c = slot.candidate;
        const button = h(
          'button',
          {
            type: 'button',
            class: 'wt-slot',
            'data-empty': c ? undefined : 'true',
            'data-off': c && !c.enabled ? 'true' : undefined,
            'data-slot': String(slot.index + 1),
            title: c ? `${c.label}${desktop ? ` (F${slot.index + 1})` : ''} · hold to change` : slot.missing ? `${slot.missing} (none carried) · hold to change` : 'Empty slot · hold to choose',
            'aria-label': c ? `Quick slot ${slot.index + 1}: ${c.label}${c.qty ? ` (${c.qty})` : ''}` : `Quick slot ${slot.index + 1}: ${slot.missing ?? 'empty'}`,
          },
          [
            c?.image ? h('img', { src: c.image, alt: '' }) : h('span', { class: 'wt-slot__name', text: c?.label ?? slot.missing ?? '' }),
            desktop ? h('span', { class: 'wt-slot__key', text: `F${slot.index + 1}` }) : null,
            c?.qty ? h('span', { class: 'wt-slot__qty', text: c.qty }) : null,
            c?.tag && !c.qty ? h('span', { class: 'wt-slot__tag', text: c.tag }) : null,
            slot.pinned ? h('span', { class: 'wt-slot__pin', 'aria-hidden': 'true' }) : null,
          ],
        );
        pressable(
          button,
          () => this.#useSlot(slot),
          () => this.#openPicker({ slot: slot.index }),
        );
        return button;
      }),
    );
    void view;
  }

  #useSlot(slot: ResolvedSlot): void {
    if (!slot.candidate) {
      this.#openPicker({ slot: slot.index });
      return;
    }
    if (this.#view?.context !== 'map') return;
    this.closePanel();
    this.#closeInspect();
    slot.candidate.use();
  }

  /**
   * A chooser sheet: what goes in a quick slot (`slot`), which slot a thing
   * is pinned to (`pinKey`), or a button's related commands (`alternates`).
   */
  #openPicker(what: { slot?: number; pinKey?: string; label?: string; alternates?: string[] }): void {
    const view = this.#view;
    if (!view) return;
    const body = h('div', { class: 'wt-panel__body' });
    let title = '';
    const count = this.#mode === 'desktop' ? MAX_SLOTS : 6;
    if (what.alternates) {
      title = 'Related actions';
      body.append(
        h(
          'ul',
          { class: 'wt-list' },
          what.alternates.map((id) => {
            const command = findCommand(id);
            return h('li', {}, [
              h('button', { type: 'button', class: 'wt-row', onClick: () => { this.#closePicker(); this.#runCommand(id); } }, [
                h('span', { class: 'wt-row__main' }, [
                  h('span', { class: 'wt-row__name', text: command?.label ?? id }),
                  command?.description ? h('span', { class: 'wt-row__meta', text: command.description }) : null,
                ]),
                command?.shortcut ? h('kbd', { class: 'wt-tag', text: command.shortcut }) : null,
              ]),
            ]);
          }),
        ),
      );
    } else if (what.pinKey) {
      title = `Pin ${what.label ?? ''}`;
      const candidate = this.#candidates(view).find((c) => c.key === what.pinKey);
      const resolved = this.#slots.resolve(this.#candidates(view), count);
      body.append(
        h('p', { class: 'wt-note', text: 'Choose its quick slot. Pinned slots keep their contents.' }),
        h(
          'div',
          { class: 'wt-mslots', style: 'padding:0' },
          resolved.map((slot) =>
            h('button', {
              type: 'button',
              class: 'wt-slot',
              style: 'width:100%;height:56px',
              'aria-label': `Slot ${slot.index + 1}`,
              onClick: () => {
                if (candidate) this.#slots.pin(slot.index, candidate);
                this.#closePicker();
                this.#signatures.delete('slots');
                this.#signatures.delete('mslots');
                if (this.#view) this.#render(this.#view);
              },
            }, [h('span', { class: 'wt-slot__name', text: `${slot.index + 1}${slot.candidate ? `\n${slot.candidate.label}` : ''}` })]),
          ),
        ),
      );
    } else if (what.slot !== undefined) {
      const index = what.slot;
      title = `Quick slot ${index + 1}`;
      const candidates = this.#candidates(view);
      body.append(
        h('div', { class: 'wt-toolbar' }, [
          h('button', {
            type: 'button',
            class: 'wt-btn',
            text: 'Automatic',
            title: 'Fill this slot with whatever is usable',
            onClick: () => {
              this.#slots.pin(index, null);
              this.#closePicker();
              this.#signatures.clear();
              if (this.#view) this.#render(this.#view);
            },
          }),
          h('span', { class: 'wt-note', text: 'Or pin one of these:' }),
        ]),
        candidates.length
          ? h(
              'ul',
              { class: 'wt-list' },
              candidates.map((c) =>
                h('li', {}, [
                  h('button', {
                    type: 'button',
                    class: 'wt-row',
                    'data-off': c.enabled ? undefined : 'true',
                    onClick: () => {
                      this.#slots.pin(index, c);
                      this.#closePicker();
                      this.#signatures.clear();
                      if (this.#view) this.#render(this.#view);
                    },
                  }, [
                    c.image ? h('img', { src: c.image, alt: '' }) : null,
                    h('span', { class: 'wt-row__main' }, [h('span', { class: 'wt-row__name', text: c.label }), h('span', { class: 'wt-row__meta', text: c.key.split(':')[0] })]),
                  ]),
                ]),
              ),
            )
          : h('p', { class: 'wt-empty', text: 'Nothing usable yet: spells, abilities, potions, scrolls, wands and tools appear here.' }),
      );
    }
    this.#picker.replaceChildren(
      h('div', { class: 'wt-picker__sheet', role: 'dialog', 'aria-label': title }, [
        h('div', { class: 'wt-panel__head' }, [
          h('h2', { class: 'wt-panel__title', style: 'font-size:18px', text: title }),
          h('span', { style: 'margin-left:auto' }),
          h('button', { type: 'button', class: 'wt-icon-btn', 'aria-label': 'Close', onClick: () => this.#closePicker() }, [icon('close', 18)]),
        ]),
        body,
      ]),
    );
    this.#picker.hidden = false;
  }

  #closePicker(): void {
    this.#picker.hidden = true;
    this.#picker.replaceChildren();
  }

  // ---------------------------------------------------------------- panels

  togglePanel(id: PanelId): void {
    if (this.#panels.open === id) this.closePanel();
    else this.openPanel(id);
  }

  openPanel(id: PanelId, select?: { item?: number; power?: string; tab?: 'spells' | 'abilities' }): void {
    const view = this.#view;
    if (!view?.inGame || !PANEL_CONTEXTS.has(view.context)) return;
    this.#closeInspect();
    this.#closePicker();
    if (this.#feedExpanded) this.#setFeedExpanded(false);
    this.#panels.show(id, select);
    this.#signatures.delete('top');
    this.#signatures.delete('nav');
    this.#render(view);
  }

  closePanel(): void {
    if (!this.#panels.open) return;
    this.#panels.hide();
    this.#signatures.delete('top');
    this.#signatures.delete('nav');
    if (this.#view) this.#render(this.#view);
    this.#host.focusGame();
  }

  #itemDescription(request: { slot: number } | { floor: number }, name: string): ItemDescription | null {
    const key = 'slot' in request ? `slot:${request.slot}:${name}` : `floor:${request.floor}:${name}`;
    const known = this.#descriptions.get(key);
    if (known) return known;
    if (!this.#asked.has(key)) {
      this.#asked.add(key);
      this.#host.send('ra_describe', { ...request });
    }
    return null;
  }

  /** Descriptions the engine sent (asked for by panels and inspection). */
  descriptions(list: Description[]): void {
    let panel = false;
    for (const desc of list) {
      if (desc.kind === 'item') {
        const key = desc.slot !== undefined ? `slot:${desc.slot}` : `floor:${desc.floor}`;
        // Inventory names and descriptions name items the same way (DESC_A);
        // file it under every name asked for at that place.
        for (const asked of this.#asked) {
          if (asked.startsWith(`${key}:`)) this.#descriptions.set(asked, desc);
        }
        this.#descriptions.set(`${key}:${desc.name}`, desc);
        panel = true;
      } else if (this.#inspecting && desc.x === this.#inspecting.x && desc.y === this.#inspecting.y) {
        this.#inspecting.desc = desc;
        this.#renderInspect();
      }
    }
    if (this.#descriptions.size > 200) {
      this.#descriptions.clear();
      this.#asked.clear();
    }
    if (panel) this.#panels.render();
  }

  // ------------------------------------------------------------ inspection

  /** A creature, item or feature was tapped on the map (null: a tap elsewhere). */
  cellTap(pos: { x: number; y: number } | null): void {
    if (!pos) {
      this.#closeInspect();
      return;
    }
    if (this.#view?.context !== 'map') return;
    this.closePanel();
    this.#inspecting = { ...pos, sprite: this.#host.sprite(pos.x, pos.y, 64), desc: null };
    this.#host.send('ra_describe', { x: pos.x, y: pos.y });
    this.#renderInspect();
  }

  /** That cell's card is open now (closed cards make the next tap select again). */
  inspecting(pos: { x: number; y: number }): boolean {
    return !!this.#inspecting && this.#inspecting.x === pos.x && this.#inspecting.y === pos.y;
  }

  selfTap(): void {
    if ((this.#view?.ui.floor.length ?? 0) > 0) this.openPanel('ground');
  }

  #renderInspect(): void {
    const target = this.#inspecting;
    const view = this.#view;
    if (!target || !view) {
      this.#inspect.hidden = true;
      return;
    }
    const treat = view.items.find((item) => item.base_type === ObjectClass.MISCELLANY && /treat/i.test(item.name));
    const treatKey = treat ? (view.ui.item_actions[treat.slot] ?? []).find((action) => action[1] === 'evoke')?.[0] : undefined;
    this.#inspect.replaceChildren(
      inspectCard(
        target,
        target.sprite,
        target.desc,
        {
          click: (x, y) => this.#host.send('click_cell', { x, y, button: 1 }),
          fireAt: (x, y) => void this.#fireAt(x, y),
          treat: treat && treatKey ? () => this.#host.send('ra_item', { slot: treat.slot, key: treatKey }) : null,
          command: () => this.#host.command('key:t'),
          talk: (x, y) => this.#host.send('ra_talk', { x, y }),
          canFire: !!view.player.quiver_available,
          close: () => this.#closeInspect(),
        },
        (tiles, tex) => this.#host.tile(tiles, tex),
      ),
    );
    this.#inspect.hidden = false;
  }

  async #fireAt(x: number, y: number): Promise<void> {
    this.#host.command('fire');
    if (await this.#host.waitFor('aim', 2000)) this.#host.send('click_cell', { x, y, button: 1 });
  }

  #closeInspect(): void {
    if (!this.#inspecting) return;
    this.#inspecting = null;
    this.#inspect.hidden = true;
    this.#inspect.replaceChildren();
  }

  #renderAim(view: IfaceView): void {
    const context = view.context;
    if (context !== 'aim' && context !== 'look') {
      this.#aim.hidden = true;
      return;
    }
    this.#aim.hidden = false;
    const prompt = view.aimPrompt.replace(/\s*\(.*\)\s*$/, '');
    this.#aim.replaceChildren(
      icon('target', 18),
      h('span', {}, [
        h('b', { text: context === 'aim' ? prompt || 'Choose a target' : 'Looking' }),
        ' ',
        context === 'aim'
          ? 'Tap a cell to preview it, tap again or Fire to confirm.'
          : 'Tap a cell to see it; tap again for details.',
      ]),
    );
  }

  #portraitRetry: ReturnType<typeof setTimeout> | undefined;
  #portraitTries = 0;

  #portraitImage(): string {
    const pos = this.#host.playerPos();
    const at = pos ? `${pos.x},${pos.y}:${JSON.stringify(this.#view?.items.filter((i) => (this.#view?.ui.inv_extra[i.slot]?.on ?? 0) > 0).map((i) => i.name) ?? [])}` : '';
    if (pos && (at !== this.#portraitAt || !this.#portrait)) {
      const image = this.#host.sprite(pos.x, pos.y, 64);
      if (image) {
        this.#portrait = image;
        this.#portraitAt = at;
        this.#portraitTries = 0;
      } else if (this.#portraitRetry === undefined && this.#portraitTries++ < 20) {
        // The map is not drawn yet (a game just started): try again shortly,
        // since nothing else may update the interface until the player acts.
        this.#portraitRetry = setTimeout(() => {
          this.#portraitRetry = undefined;
          if (this.#view?.playing) this.#render(this.#view);
        }, 500);
      }
    }
    return this.#portrait;
  }

  // ------------------------------------------------------- announcements

  /** New game messages: into the feed; System lines also as banners. */
  messages(message: { messages?: { text?: string; channel?: number; turn?: number; repeats?: number }[]; rollback?: number; old_msgs?: number }): void {
    const added = this.#feed.apply(message);
    if (!this.#view?.inGame) return;
    for (const entry of added) this.#bannerFor(entry);
  }

  #bannerFor(entry: FeedEntry): void {
    if (entry.tone !== 'sys') return;
    if (/^\*\*\* ACHIEVEMENT/.test(entry.text)) return;
    const text = entry.text.replace(/^System:\s*/, '');
    // An achievement's own line is in its broadcast.
    if (this.#view?.ui.achievements.some((ach) => ach.text === text)) return;
    this.#announce.banner(text, { tag: 'SYSTEM' });
  }

  #announceChanges(view: IfaceView): void {
    const ui = view.ui;
    const c = ui.crawler;
    if (!view.inGame || !view.player.hp_max || !c) return;
    const game = ui.world.game ?? 0;
    const seen = this.#seen;
    if (seen.game !== game) {
      // A game seen for the first time (or loaded): nothing to announce yet.
      this.#seen = {
        game,
        xl: view.player.xl ?? 0,
        achievements: ui.achievements.length,
        boxes: ui.unopened_boxes,
        points: c.points,
        district: c.district,
        floor: c.floor,
        safe: c.safe,
        hp: view.player.hp ?? 0,
      };
      try {
        this.#bosses = new Set(JSON.parse(localStorage.getItem(`wt.bosses.${game}`) ?? '[]') as string[]);
      } catch {
        this.#bosses = new Set();
      }
      return;
    }
    const xl = view.player.xl ?? 0;
    if (xl > seen.xl) this.#announce.banner(`Crawler level ${xl}. ${quip.level(String(xl))}`, { tag: 'LEVEL UP', tone: 'gold' });
    seen.xl = xl;
    if (ui.achievements.length > seen.achievements) {
      const fresh = ui.achievements.slice(seen.achievements);
      fresh.forEach((ach) => this.#announce.dropBanners(ach.text));
      fresh.slice(0, 2).forEach((ach) =>
        this.#announce.broadcast({
          kind: 'achievement',
          kicker: 'Achievement unlocked',
          title: ach.title,
          text: ach.text,
          quip: quip.achievement(ach.title),
          art: this.#portraitImage(),
          tone: '#F5B942',
          timeout: 9000,
        }),
      );
      for (const ach of fresh.slice(2)) this.#announce.banner(ach.title, { tag: 'ACHIEVEMENT', tone: 'gold' });
    }
    const broadcastNow = ui.achievements.length > seen.achievements;
    seen.achievements = ui.achievements.length;
    // A new box: the game's own System line announces it (a banner); the
    // objectives list and the Feats badge keep the reminder.
    seen.boxes = ui.unopened_boxes;
    if (c.points > seen.points)
      this.#announce.banner(`${c.points} attribute point${c.points === 1 ? '' : 's'} to spend.`, { tag: 'ATTRIBUTES', tone: 'gold' });
    seen.points = c.points;
    if (c.floor !== seen.floor && c.floor)
      this.#announce.banner(`Floor ${c.floor}. ${quip.district(`f${c.floor}`)}`, { tag: 'NEW FLOOR' });
    else if (c.district && c.district !== seen.district && !broadcastNow)
      this.#announce.banner(`${c.district}. ${quip.district(c.district)}`, { tag: 'DISTRICT' });
    seen.floor = c.floor;
    seen.district = c.district;
    // Entering a safe room: the game's own System line says so (a banner).
    seen.safe = c.safe;
  }

  /** Engine events: effects over the dungeon, boss introductions, box reveals. */
  events(list: EngineEvent[]): void {
    const view = this.#view;
    const frame = this.#frame;
    const local = (rect: Rect | null) =>
      rect ? { x: rect.left - frame.left, y: rect.top - frame.top, w: rect.width, h: rect.height } : null;
    const pos = this.#host.playerPos();
    const player = pos ? local(this.#host.cellRect(pos.x, pos.y)) : null;
    for (const event of list) {
      if (event.t === 'warn') {
        this.#warnCells = Array.isArray(event.cells) ? event.cells : [];
        continue;
      }
      if (event.t === 'box') {
        this.#announce.box(event);
        continue;
      }
      if (event.t === 'boss') {
        const key = `${event.mid}`;
        if (!this.#bosses.has(key)) {
          this.#bosses.add(key);
          try {
            localStorage.setItem(`wt.bosses.${view?.ui.world.game ?? 0}`, JSON.stringify([...this.#bosses].slice(-50)));
          } catch {
            // Not remembered past this visit.
          }
          this.#announce.broadcast({
            kind: 'boss',
            kicker: event.rank ? `${event.rank} encounter` : 'Boss encounter',
            title: stripArticle(event.name),
            text: event.threat >= 3 ? 'Threat assessment: lethal.' : event.threat === 2 ? 'Threat assessment: serious.' : 'Threat assessment: manageable, allegedly.',
            quip: quip.boss(event.name),
            art: this.#host.sprite(event.x, event.y, 96),
            tone: '#D74747',
            timeout: 10000,
          });
        }
      }
      this.#effects.event(event, local(this.#host.cellRect(event.x, event.y)), player);
    }
    this.#effects.warn(this.#warnCells.map(([x, y]) => local(this.#host.cellRect(x, y))));
    // The player's own wounds (their health is in the player message).
    if (view?.inGame) {
      const hp = view.player.hp ?? 0;
      if (hp < this.#seen.hp && this.#seen.game !== null) {
        const adjacent = (view.map.monsters ?? []).find((mon) => mon.d <= 1 && mon.att === 0);
        const from = adjacent && pos ? { dx: Math.sign(adjacent.x - pos.x), dy: Math.sign(adjacent.y - pos.y) } : null;
        this.#effects.playerHurt(this.#seen.hp - hp, player, from);
      }
      this.#seen.hp = hp;
    }
  }

  // ------------------------------------------------------------- keyboard

  listenForKeys(target: Window | null | undefined): void {
    if (!target || this.#keyTargets.includes(target)) return;
    target.addEventListener('keydown', this.#onKey, true);
    this.#keyTargets.push(target);
  }

  readonly #onKey = (event: KeyboardEvent): void => {
    if (event.metaKey || event.key === 'F5' || event.key === 'F11' || event.key === 'F12') return;
    const swallow = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    // Broadcasts: any of the usual keys dismisses; nothing reaches the game.
    if (this.#announce.active) {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') this.#announce.dismiss();
      swallow();
      return;
    }
    if (!this.#picker.hidden) {
      if (event.key === 'Escape') this.#closePicker();
      swallow();
      return;
    }
    const view = this.#view;
    if (!view?.inGame) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const panelKey = this.#panelKey(event);
    if (this.#panels.open) {
      if (event.key === 'Escape') this.closePanel();
      else if (panelKey) this.togglePanel(panelKey);
      // Browsing takes no game time: keys stay out of the game.
      swallow();
      return;
    }
    if (this.#feedExpanded && event.key === 'Escape') {
      this.#setFeedExpanded(false);
      swallow();
      return;
    }
    if (this.#inspecting && event.key === 'Escape') {
      this.#closeInspect();
      swallow();
      return;
    }
    if (view.context !== 'map') return;
    if (panelKey) {
      this.openPanel(panelKey);
      swallow();
      return;
    }
    // Quick slots: F1-F8, or Alt+1-8.
    const f = /^F([1-8])$/.exec(event.key);
    const digit = event.altKey && /^Digit([1-8])$/.exec(event.code);
    const index = f ? Number(f[1]) - 1 : digit ? Number(digit[1]) - 1 : -1;
    if (index >= 0 && this.#mode === 'desktop') {
      const slots = this.#slots.resolve(this.#candidates(view), MAX_SLOTS);
      const slot = slots[index];
      if (slot) this.#useSlot(slot);
      swallow();
    }
  };

  #panelKey(event: KeyboardEvent): PanelId | null {
    if (event.ctrlKey && !event.altKey && (event.key === 'p' || event.key === 'P')) return 'comms';
    if (event.ctrlKey || event.altKey) return null;
    switch (event.key) {
      case 'i':
        return 'bag';
      case '%':
        return 'hero';
      case 'm':
        return 'skills';
      case 'I':
        return 'powers';
      case 'F9':
        return 'map';
      case 'F10':
        return 'feats';
      default:
        return null;
    }
  }
}
