// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The Kettleworks layer over the map (Milestone 04 experiment): the console
 * card for stations next to the crawler, the current objective, the sponsor
 * feed (messages from the surface) and short screen effects and sounds.
 * Fed by the "dce" member of the game's interface data and "dce_event"
 * messages (dce.cc / dce.lua). Original code for this project.
 */
import { play } from './sfx.ts';
import type { BoxOffer, DceData, Station } from './sponsor-state.ts';

export interface RunLayerHost {
  /** A control message for the game. */
  send(msg: string, data: Record<string, unknown>): void;
}

export interface RunLayerView {
  /** The game waits for a command (stations can be used). */
  ready: boolean;
  playing: boolean;
  dce: DceData | null;
  /** Milestone 05: the sponsor's credits and box price factor (from the bid). */
  credits?: number;
  priceFactor?: number;
  /** This crawler is the player's sponsored crawler. */
  sponsored?: boolean;
}

const STYLE = `
.dce-layer{position:absolute;inset:0;pointer-events:none;z-index:2;font:14px/1.35 var(--font-body,system-ui,sans-serif);color:#efe6d2}
.dce-layer [hidden]{display:none!important}
.dce-top{position:absolute;left:8px;right:8px;display:flex;align-items:flex-start;gap:6px;pointer-events:none}
.dce-objective{flex:1;min-width:0;display:flex;justify-content:center;pointer-events:none}
.dce-objective__pill{max-width:min(34rem,100%);padding:4px 12px;border-radius:999px;border:1px solid rgba(214,150,64,.55);
  background:rgba(20,15,10,.82);color:#f3cf8a;font:600 12px/1.3 var(--font-display,system-ui,sans-serif);letter-spacing:.04em;
  text-transform:uppercase;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.45);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dce-stchip{position:absolute;left:8px;pointer-events:auto;display:flex;align-items:center;gap:8px;min-height:44px;max-width:calc(100% - 16px);
  padding:4px 6px 4px 12px;box-sizing:border-box;border:1px solid rgba(214,150,64,.8);border-radius:999px;background:rgba(24,18,12,.94);
  color:#ffd58a;font:700 13px/1.2 var(--font-display,system-ui,sans-serif);letter-spacing:.04em;text-transform:uppercase;cursor:pointer;
  box-shadow:0 2px 12px rgba(0,0,0,.55);-webkit-tap-highlight-color:transparent;animation:dce-rise .16s ease-out}
.dce-stchip__name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dce-stchip__use{flex:none;padding:6px 12px;border-radius:999px;background:#e0aa4a;color:#1d140a;font-size:12px}
.dce-console{position:absolute;left:8px;right:8px;pointer-events:auto;max-width:34rem;margin:0 auto;box-sizing:border-box;overflow-y:auto;
  border:1px solid rgba(214,150,64,.7);border-radius:14px;background:linear-gradient(rgba(38,28,18,.97),rgba(20,15,11,.98));
  box-shadow:0 -4px 22px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,210,140,.12);overflow:hidden;animation:dce-rise .16s ease-out}
@keyframes dce-rise{from{transform:translateY(10px);opacity:0}}
.dce-console__head{display:flex;align-items:center;gap:8px;padding:8px 10px 6px;cursor:pointer;
  background:repeating-linear-gradient(135deg,rgba(214,150,64,.14) 0 8px,rgba(0,0,0,0) 8px 16px)}
.dce-console__title{flex:1;margin:0;font:700 15px/1.2 var(--font-display,system-ui,sans-serif);letter-spacing:.05em;text-transform:uppercase;color:#ffd58a}
.dce-console__toggle{flex:none;min-width:40px;height:32px;border:1px solid rgba(239,230,210,.2);border-radius:8px;background:rgba(0,0,0,.3);
  color:inherit;font-size:14px;cursor:pointer}
.dce-console__body{padding:0 10px 10px}
.dce-console__text{margin:0 0 8px;color:#d9ceb6;font-size:13px}
.dce-console__opts{display:flex;flex-direction:column;gap:6px}
.dce-opt{display:flex;flex-direction:column;align-items:flex-start;gap:1px;min-height:44px;padding:7px 12px;box-sizing:border-box;
  border:1px solid rgba(239,230,210,.22);border-radius:10px;background:rgba(58,42,24,.95);color:inherit;font:inherit;text-align:left;cursor:pointer;
  -webkit-tap-highlight-color:transparent}
.dce-opt:hover,.dce-opt:focus-visible{border-color:#e0aa4a;outline:none}
.dce-opt:active{transform:translateY(1px)}
.dce-opt b{font-size:14px}
.dce-opt span{color:#bfb299;font-size:12px}
.dce-opt[disabled]{opacity:.45;cursor:default}
.dce-feed{position:absolute;left:8px;right:8px;display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none}
.dce-layer[data-narrow=true] .dce-toast{padding:5px 10px;border-radius:10px}
.dce-layer[data-narrow=true] .dce-toast__text{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px}
.dce-toast{max-width:min(30rem,100%);padding:8px 12px;border-radius:12px;border-left:4px solid #e0aa4a;background:rgba(16,13,10,.93);
  box-shadow:0 4px 16px rgba(0,0,0,.55);animation:dce-in .2s ease-out;pointer-events:auto}
.dce-toast[data-kind=good]{border-left-color:#7fc77a}.dce-toast[data-kind=warn]{border-left-color:#e7b34a}
.dce-toast[data-kind=bad]{border-left-color:#e06a5a}
.dce-toast__from{display:block;color:#f3cf8a;font:700 11px/1.2 var(--font-display,system-ui,sans-serif);letter-spacing:.08em;text-transform:uppercase}
.dce-toast__text{font-size:13px}
@keyframes dce-in{from{transform:translateY(-8px);opacity:0}}
.dce-flash{position:absolute;inset:0;pointer-events:none;opacity:0}
.dce-deskbtn{flex:none;pointer-events:auto;min-height:40px;max-width:46%;padding:4px 10px;border-radius:12px;border:1px solid rgba(214,150,64,.7);
  background:rgba(20,15,10,.88);color:#f3cf8a;font:700 12px/1.2 var(--font-display,system-ui,sans-serif);letter-spacing:.03em;cursor:pointer;
  box-shadow:0 2px 10px rgba(0,0,0,.45);text-align:right}
.dce-deskbtn[data-ready=true]{border-color:#7fc77a;color:#c8f0c0;animation:dce-pulse 1.6s ease-in-out infinite}
@keyframes dce-pulse{50%{box-shadow:0 0 0 4px rgba(127,199,122,.35)}}
.dce-deskbtn small{display:block;font-weight:600;color:#cbbd9f}
.dce-desk{position:absolute;left:8px;right:8px;pointer-events:auto;max-width:30rem;margin:0 auto;box-sizing:border-box;padding:10px;overflow-y:auto;
  border:1px solid #7fc77a;border-radius:14px;background:rgba(18,22,16,.97);box-shadow:0 6px 24px rgba(0,0,0,.6);display:grid;gap:6px}
.dce-desk h3{margin:0;font:700 14px/1.2 var(--font-display,system-ui,sans-serif);letter-spacing:.06em;text-transform:uppercase;color:#c8f0c0}
.dce-desk p{margin:0;font-size:12px;color:#bfb299}
@media (prefers-reduced-motion:reduce){.dce-console,.dce-toast,.dce-stchip{animation:none}}
`;

const FLASH: Record<string, string> = {
  steam: 'rgba(235,235,225,.55)',
  arc: 'rgba(150,200,255,.6)',
  alarm: 'rgba(230,60,40,.45)',
  drop: 'rgba(240,190,90,.45)',
  lift: 'rgba(240,190,90,.4)',
  vent: 'rgba(120,170,230,.5)',
  attune: 'rgba(200,120,255,.55)',
  drain: 'rgba(90,150,200,.4)',
  shake: 'rgba(255,140,60,.3)',
  hazard: 'rgba(255,200,80,.25)',
  achievement: 'rgba(255,230,120,.35)',
};

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else el.setAttribute(k, v);
  }
  el.append(...children);
  return el;
}

export class DceRunLayer {
  readonly #root: HTMLDivElement;
  readonly #style: HTMLStyleElement;
  readonly #top: HTMLDivElement;
  readonly #objective: HTMLDivElement;
  readonly #pill: HTMLDivElement;
  readonly #chip: HTMLButtonElement;
  readonly #console: HTMLDivElement;
  readonly #feed: HTMLDivElement;
  readonly #flash: HTMLDivElement;
  readonly #deskButton: HTMLButtonElement;
  readonly #desk: HTMLDivElement;
  readonly #host: RunLayerHost;
  readonly #shakeTarget: HTMLElement;
  #signature = '';
  /** The station panel is open (only ever by the player's own tap or click). */
  #open = false;
  #lastStation = '';
  #ready = false;
  #deskOpen = false;
  #deskSignature = '';
  #view: RunLayerView | null = null;

  constructor(container: HTMLElement, host: RunLayerHost) {
    this.#host = host;
    this.#shakeTarget = container;
    this.#style = h('style');
    this.#style.textContent = STYLE;
    this.#pill = h('div', { class: 'dce-objective__pill', 'data-testid': 'dce-objective' });
    this.#objective = h('div', { class: 'dce-objective' }, [this.#pill]);
    this.#chip = h('button', {
      class: 'dce-stchip',
      type: 'button',
      'data-testid': 'dce-console-open',
    });
    this.#chip.addEventListener('click', () => {
      this.#open = true;
      this.#signature = '';
      play('choose');
      if (this.#view) this.update(this.#view);
    });
    this.#console = h('div', {
      class: 'dce-console',
      role: 'region',
      'aria-label': 'Station controls',
      'data-testid': 'dce-console',
    });
    this.#feed = h('div', {
      class: 'dce-feed',
      role: 'log',
      'aria-live': 'polite',
      'data-testid': 'dce-feed',
    });
    this.#flash = h('div', { class: 'dce-flash' });
    this.#deskButton = h('button', {
      class: 'dce-deskbtn',
      type: 'button',
      'data-testid': 'dce-desk-open',
      'aria-label': 'Sponsor desk',
    });
    this.#deskButton.addEventListener('click', () => {
      this.#deskOpen = !this.#deskOpen;
      this.#deskSignature = '';
      play('choose');
      if (this.#view) this.update(this.#view);
    });
    this.#desk = h('div', {
      class: 'dce-desk',
      role: 'dialog',
      'aria-label': 'Sponsor desk',
      'data-testid': 'dce-desk',
    });
    this.#top = h('div', { class: 'dce-top' }, [this.#objective, this.#deskButton]);
    this.#root = h('div', { class: 'dce-layer' }, [
      this.#flash,
      this.#top,
      this.#feed,
      this.#chip,
      this.#console,
      this.#desk,
    ]);
    this.#objective.hidden = true;
    this.#chip.hidden = true;
    this.#console.hidden = true;
    this.#deskButton.hidden = true;
    this.#desk.hidden = true;
    container.append(this.#style, this.#root);
  }

  destroy(): void {
    this.#style.remove();
    this.#root.remove();
  }

  /**
   * Map area: `top` px below the mount's top, `bottom` px above its bottom.
   * The top strip (objective + sponsor desk button) and one feed line sit at
   * the map's top edge; the station chip at its bottom-left corner. The map
   * centre, where the crawler stands, stays clear unless the player opens a
   * panel.
   */
  place(top: number, bottom: number): void {
    const height = this.#root.getBoundingClientRect().height || window.innerHeight;
    const width = this.#root.getBoundingClientRect().width || window.innerWidth;
    this.#root.dataset.narrow = String(width < 700);
    this.#top.style.top = `${top + 6}px`;
    this.#feed.style.top = `${top + 52}px`;
    this.#chip.style.bottom = `${bottom + 8}px`;
    this.#console.style.bottom = `${bottom + 8}px`;
    const room = Math.max(160, height - top - bottom - 70);
    this.#console.style.maxHeight = `${Math.round(room * 0.62)}px`;
    this.#desk.style.top = `${top + 52}px`;
    this.#desk.style.maxHeight = `${Math.round(room * 0.8)}px`;
  }

  update(view: RunLayerView): void {
    this.#view = view;
    this.#ready = view.ready;
    this.#updateDesk(view);
    const run = view.dce?.run;
    const objective = view.playing && run?.here ? (run.objective ?? '') : '';
    this.#objective.hidden = !objective;
    if (this.#pill.textContent !== objective) this.#pill.textContent = objective;

    const stations = view.playing ? (view.dce?.stations ?? []) : [];
    const station = stations[0];
    // Walking to another station (or away) closes the panel: it only opens
    // when the player asks for it.
    if (!station || station.id !== this.#lastStation) this.#open = false;
    this.#lastStation = station?.id ?? '';
    const signature = JSON.stringify([stations, view.ready, this.#open]);
    if (signature === this.#signature) return;
    this.#signature = signature;
    if (!station) {
      this.#chip.hidden = true;
      this.#console.hidden = true;
      this.#console.replaceChildren();
      return;
    }
    if (!this.#open) {
      this.#console.hidden = true;
      this.#chip.replaceChildren(
        h('span', { class: 'dce-stchip__name' }, [`⚙ ${station.title}`]),
        h('span', { class: 'dce-stchip__use' }, ['Use']),
      );
      this.#chip.setAttribute('aria-label', `Use the ${station.title.toLowerCase()}`);
      this.#chip.hidden = false;
      return;
    }
    this.#chip.hidden = true;
    this.#renderConsole(station, view.ready);
  }

  /** Closes the station panel (back to the chip). */
  #close(): void {
    this.#open = false;
    this.#signature = '';
    if (this.#view) this.update(this.#view);
  }

  /** Milestone 05: the sponsor's side during the run (views, box tokens, boxes). */
  #updateDesk(view: RunLayerView): void {
    const run = view.dce?.run;
    const show = view.playing && !!view.sponsored && !!run?.bg;
    this.#deskButton.hidden = !show;
    if (!show || !run) {
      this.#desk.hidden = true;
      this.#deskOpen = false;
      return;
    }
    const tokens = run.tokens ?? 0;
    const label = `${run.title ? `${run.title} · ` : ''}${(run.views ?? 0).toLocaleString('en')} views`;
    const sub = tokens > 0 ? `${tokens} box${tokens > 1 ? 'es' : ''} ready` : 'Sponsor desk';
    if (this.#deskButton.dataset.label !== label + sub) {
      this.#deskButton.dataset.label = label + sub;
      this.#deskButton.replaceChildren(label, h('small', {}, [sub]));
    }
    this.#deskButton.dataset.ready = String(tokens > 0);
    const boxes = view.dce?.boxes ?? [];
    const credits = view.credits ?? 0;
    const factor = view.priceFactor ?? 1;
    const signature = JSON.stringify([this.#deskOpen, tokens, boxes, credits, factor, view.ready, run.ask]);
    if (signature === this.#deskSignature) return;
    this.#deskSignature = signature;
    this.#desk.hidden = !this.#deskOpen;
    if (!this.#deskOpen) return;
    const items: Node[] = [
      h('h3', {}, ['Sponsor desk']),
      h('p', {}, [
        `${credits} cr. ${tokens > 0 ? 'The audience is watching: you can send a box.' : 'Views earn the next box.'}` +
          (run.ask ? ` Your crawler asked for ${run.ask}.` : ''),
      ]),
    ];
    if (tokens > 0) {
      for (const box of boxes) items.push(this.#boxButton(box, credits, factor, view.ready));
    }
    const close = h('button', { class: 'dce-opt', type: 'button', 'data-testid': 'dce-desk-close' }, [
      h('b', {}, ['Close']),
    ]);
    close.addEventListener('click', () => {
      this.#deskOpen = false;
      this.#deskSignature = '';
      this.#updateDesk(view);
    });
    items.push(close);
    this.#desk.replaceChildren(...items);
  }

  #boxButton(box: BoxOffer, credits: number, factor: number, ready: boolean): HTMLButtonElement {
    const price = Math.round(box.cost * factor);
    const button = h(
      'button',
      { class: 'dce-opt', type: 'button', 'data-box': box.id, 'data-testid': `dce-box-${box.id}` },
      [
        h('b', {}, [`${box.label} · ${price} cr${box.asked ? ' · asked for' : ''}`]),
        h('span', {}, [box.note]),
      ],
    );
    const off = !ready || price > credits;
    if (off) button.setAttribute('disabled', '');
    button.addEventListener('click', () => {
      if (off || !this.#ready) return;
      play('stamp');
      this.#deskOpen = false;
      this.#deskSignature = '';
      this.#host.send('dce_box', { id: box.id });
    });
    return button;
  }

  #renderConsole(station: Station, ready: boolean): void {
    const close = h(
      'button',
      {
        class: 'dce-console__toggle',
        type: 'button',
        'aria-label': 'Close the controls',
        'data-testid': 'dce-console-close',
      },
      ['✕'],
    );
    close.addEventListener('click', () => this.#close());
    const head = h('div', { class: 'dce-console__head' }, [
      h('h3', { class: 'dce-console__title' }, [station.title]),
      close,
    ]);
    const body = h('div', { class: 'dce-console__body' });
    body.append(h('p', { class: 'dce-console__text' }, [station.text]));
    const opts = h('div', { class: 'dce-console__opts' });
    station.opts.forEach((opt, index) => {
      const button = h('button', { class: 'dce-opt', type: 'button', 'data-opt': opt.k }, [
        h('b', {}, [`${index + 1}. ${opt.label}`]),
        ...(opt.note ? [h('span', {}, [opt.note])] : []),
      ]);
      if (opt.off || !ready) button.setAttribute('disabled', '');
      button.addEventListener('click', () => {
        if (opt.off || !this.#ready) return;
        play('choose');
        // One deliberate action per opening: the panel closes so the
        // crawler sees what happened.
        this.#open = false;
        this.#signature = '';
        this.#host.send('dce_act', { id: station.id, opt: opt.k });
        if (this.#view) this.update(this.#view);
      });
      opts.append(button);
    });
    if (station.opts.length) body.append(opts);
    this.#console.replaceChildren(head, body);
    this.#console.hidden = false;
  }

  /** A "dce_event" message from the game. */
  event(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const event = data as { type?: string; from?: string; text?: string; kind?: string };
    if (event.type === 'feed' && event.text) this.toast(event.from ?? '', event.text, event.kind ?? 'info');
    else if (event.type === 'fx' && event.kind) this.effect(event.kind);
    else if (event.type === 'hazard') this.effect('hazard');
  }

  toast(from: string, text: string, kind = 'info'): void {
    const toast = h('div', { class: 'dce-toast', 'data-kind': kind }, [
      ...(from ? [h('span', { class: 'dce-toast__from' }, [from])] : []),
      h('span', { class: 'dce-toast__text' }, [text]),
    ]);
    toast.addEventListener('click', () => toast.remove());
    this.#feed.append(toast);
    // Phones show one line of news at a time (the game's message log keeps
    // them all); wide screens up to three.
    const narrow = this.#root.dataset.narrow === 'true';
    while (this.#feed.childElementCount > (narrow ? 1 : 3)) this.#feed.firstElementChild?.remove();
    setTimeout(() => toast.remove(), narrow ? 5000 : 7000);
    play('feed');
  }

  effect(kind: string): void {
    play(kind);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const colour = FLASH[kind];
    if (colour && this.#flash.animate) {
      this.#flash.style.background = colour;
      this.#flash.animate([{ opacity: reduced ? 0.4 : 0.9 }, { opacity: 0 }], {
        duration: reduced ? 250 : 450,
        easing: 'ease-out',
      });
    }
    if (!reduced && (kind === 'shake' || kind === 'drop' || kind === 'vent') && this.#shakeTarget.animate) {
      this.#shakeTarget.animate(
        [
          { transform: 'translate(0,0)' },
          { transform: 'translate(-4px,2px)' },
          { transform: 'translate(4px,-2px)' },
          { transform: 'translate(-2px,1px)' },
          { transform: 'translate(0,0)' },
        ],
        { duration: 280 },
      );
    }
    if (kind === 'shake' || kind === 'alarm') navigator.vibrate?.(60);
  }
}
