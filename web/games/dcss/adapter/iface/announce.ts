// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The System's announcements above the routine event feed: animated banners
 * for significant events (they never take focus or input) and broadcast
 * overlays for major ones (achievements, boss introductions, reward box
 * openings). Overlays are dismissible views: while one shows, the interface
 * keeps keys from the game, so dismissing it never spends a turn.
 */
import { h, icon } from './dom.ts';
import { GRADES, TICKER, quip } from './copy.ts';
import { rarityOf, type EngineEvent } from '../ui-data.ts';

type BoxEvent = Extract<EngineEvent, { t: 'box' }>;

export interface Broadcast {
  kind: 'achievement' | 'boss' | 'level';
  kicker: string;
  title: string;
  text: string;
  quip: string;
  art?: string;
  tone?: string;
  /** Closes by itself after this long (ms); 0: waits for the player. */
  timeout?: number;
}

export interface AnnounceHost {
  /** A data URL of main-sheet tiles. */
  tile(tiles: readonly number[]): string;
  reducedMotion(): boolean;
  /** An overlay opened or closed (the interface swallows keys while one is up). */
  changed(): void;
}

const BOX_GLYPH: Record<string, string> = {
  gold: '$',
  skill: 'S',
  spell: '✦',
  recipe: 'R',
  material: 'M',
  enhance: '+',
  ability: 'A',
};

const BOX_KIND: Record<string, string> = {
  gold: 'Gold',
  skill: 'Skill training',
  spell: 'Spell',
  recipe: 'Recipe',
  material: 'Material',
  enhance: 'Upgrade',
  ability: 'Ability',
};

export class Announcer {
  readonly banners: HTMLDivElement;
  readonly stage: HTMLDivElement;
  #queue: (() => HTMLElement)[] = [];
  #current: HTMLElement | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #reveal: ReturnType<typeof setInterval> | undefined;
  #finish: (() => void) | null = null;
  #host: AnnounceHost;

  constructor(host: AnnounceHost) {
    this.#host = host;
    this.banners = h('div', { class: 'wt-banners', role: 'status', 'aria-live': 'polite' });
    this.stage = h('div', { class: 'wt-stage' });
  }

  get active(): boolean {
    return this.#current !== null;
  }

  // ------------------------------------------------------------- banners

  banner(text: string, options: { tag?: string; tone?: 'sys' | 'gold' | 'red' } = {}): void {
    const node = h(
      'div',
      { class: 'wt-banner', 'data-tone': options.tone ?? 'sys', 'data-testid': 'wt-banner' },
      [
        h('span', { class: 'wt-banner__tag', text: options.tag ?? 'SYSTEM' }),
        h('span', { class: 'wt-banner__text', text }),
      ],
    );
    node.addEventListener('click', () => this.#dropBanner(node));
    while (this.banners.childElementCount >= 3) this.banners.firstElementChild?.remove();
    this.banners.append(node);
    setTimeout(() => this.#dropBanner(node), 4200 + Math.min(3000, text.length * 25));
  }

  /** Removes banners saying this (a broadcast is about to say it bigger). */
  dropBanners(text: string): void {
    for (const node of [...this.banners.children] as HTMLElement[])
      if (node.querySelector('.wt-banner__text')?.textContent === text) this.#dropBanner(node);
  }

  #dropBanner(node: HTMLElement): void {
    if (!node.isConnected || node.dataset.out) return;
    node.dataset.out = 'true';
    setTimeout(() => node.remove(), this.#host.reducedMotion() ? 0 : 400);
  }

  // ------------------------------------------------------------ overlays

  broadcast(cast: Broadcast): void {
    this.#enqueue(() => this.#castNode(cast));
  }

  box(event: BoxEvent): void {
    this.#enqueue(() => this.#boxNode(event));
  }

  /** Closes the overlay showing (finishing a box reveal first). */
  dismiss(): void {
    if (this.#finish) {
      const finish = this.#finish;
      this.#finish = null;
      finish();
      return;
    }
    if (!this.#current) return;
    clearTimeout(this.#timer);
    this.#current.remove();
    this.#current = null;
    this.#next();
  }

  #enqueue(build: () => HTMLElement): void {
    this.#queue.push(build);
    if (!this.#current) this.#next();
  }

  #next(): void {
    const build = this.#queue.shift();
    if (!build) {
      this.#host.changed();
      return;
    }
    this.#current = build();
    this.stage.append(this.#current);
    this.#host.changed();
  }

  #frame(tone: string, label: string, body: HTMLElement[], foot: HTMLElement[]): HTMLElement {
    const frame = h('div', { class: 'wt-cast__frame', style: `--tone:${tone}` }, [
      h('div', { class: 'wt-cast__bar' }, [
        h('span', { class: 'wt-live', text: 'LIVE' }),
        h('span', { text: label }),
        h('span', { style: 'margin-left:auto', class: 'wt-num', text: 'SYS-FEED 01' }),
      ]),
      ...body,
      h('div', { class: 'wt-cast__foot' }, [
        h('div', { class: 'wt-cast__ticker', text: TICKER }),
        ...foot,
      ]),
    ]);
    frame.addEventListener('click', (event) => event.stopPropagation());
    return frame;
  }

  #castNode(cast: Broadcast): HTMLElement {
    const tone = cast.tone ?? '#F5B942';
    const close = h('button', {
      type: 'button',
      class: 'wt-btn',
      'data-gold': cast.kind !== 'boss' ? 'true' : undefined,
      'data-danger': cast.kind === 'boss' ? 'true' : undefined,
      'data-testid': 'wt-cast-close',
      text: cast.kind === 'boss' ? 'Bring it' : 'Noted',
      onClick: () => this.dismiss(),
    });
    const root = h(
      'div',
      {
        class: 'wt-cast',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${cast.kicker}: ${cast.title}`,
        'data-kind': cast.kind,
        'data-testid': 'wt-cast',
      },
      [
        this.#frame(
          tone,
          cast.kind === 'boss' ? 'Featured bout' : 'System broadcast',
          [
            h('div', { class: 'wt-cast__body' }, [
              h('div', { class: 'wt-cast__art' }, [
                cast.art
                  ? h('img', { src: cast.art, alt: '' })
                  : icon(cast.kind === 'boss' ? 'skull' : 'feats', 64),
              ]),
              h('div', {}, [
                h('div', { class: 'wt-cast__kicker', text: cast.kicker }),
                h('h2', { class: 'wt-cast__title', text: cast.title }),
                cast.text ? h('div', { class: 'wt-cast__text', text: cast.text }) : null,
                h('div', { class: 'wt-cast__quip', text: cast.quip }),
              ]),
            ]),
          ],
          [close],
        ),
      ],
    );
    root.addEventListener('click', () => this.dismiss());
    if (cast.timeout) this.#timer = setTimeout(() => this.dismiss(), cast.timeout);
    requestAnimationFrame(() => close.focus({ preventScroll: true }));
    return root;
  }

  #boxNode(event: BoxEvent): HTMLElement {
    const grade = GRADES[event.grade] ?? GRADES[0];
    const art = this.#host.tile(event.tile);
    const missing = event.items.filter((item) => !item.got).length;
    const items = event.items.map((item, i) => {
      const rarity = item.k === 'item' ? rarityOf(item.r) : null;
      const picture = item.tile?.length ? this.#host.tile(item.tile) : '';
      return h(
        'div',
        {
          class: `wt-box-item${rarity ? ` wt-r-${rarity.tone}` : ''}`,
          'data-got': String(item.got),
          'data-hidden': 'true',
          'data-testid': 'wt-box-item',
          style: `animation-delay:${i * 0.02}s`,
        },
        [
          picture
            ? h('img', { src: picture, alt: '' })
            : h('span', { class: 'wt-box-glyph', text: BOX_GLYPH[item.k] ?? '?' }),
          h('span', {}, [
            h('b', { style: 'display:block;font-weight:600;color:var(--text)', text: item.name }),
            h('small', {
              style: 'color:var(--dim)',
              text: rarity ? rarity.label : (BOX_KIND[item.k] ?? item.k),
            }),
          ]),
        ],
      );
    });
    const glyph = h('div', { class: 'wt-cast__art' }, [
      art ? h('img', { src: art, alt: '' }) : icon('box', 64),
    ]);
    const note = h('p', {
      class: 'wt-note',
      style: 'padding:0 22px;margin:0 0 10px;color:var(--red)',
      text:
        missing > 0
          ? `${missing} item${missing === 1 ? '' : 's'} did not fit in your pack. ${missing === 1 ? 'It waits' : 'They wait'} in the opened box: make room, then open it again.`
          : '',
      hidden: true,
    });
    const skip = h('button', {
      type: 'button',
      class: 'wt-btn',
      'data-testid': 'wt-box-skip',
      text: 'Skip reveal',
    });
    const done = h('button', {
      type: 'button',
      class: 'wt-btn',
      'data-gold': 'true',
      'data-testid': 'wt-box-done',
      text: 'Collect',
      hidden: true,
      onClick: () => this.dismiss(),
    });
    let shown = 0;
    const finish = () => {
      clearInterval(this.#reveal);
      for (const item of items) item.dataset.hidden = 'false';
      shown = items.length;
      glyph.classList.remove('wt-shake');
      skip.hidden = true;
      done.hidden = false;
      note.hidden = missing === 0;
      this.#finish = null;
      done.focus({ preventScroll: true });
    };
    skip.addEventListener('click', finish);
    this.#finish = finish;
    const root = h(
      'div',
      {
        class: 'wt-cast wt-boxui',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${grade.name} ${event.cat} box`,
        'data-testid': 'wt-box',
      },
      [
        this.#frame(
          grade.color,
          'Reward delivery',
          [
            h('div', { class: 'wt-cast__body' }, [
              glyph,
              h('div', {}, [
                h('span', { class: 'wt-box-grade', style: `--tone:${grade.color}`, text: grade.name }),
                h('h2', { class: 'wt-cast__title', text: `${event.cat} box` }),
                event.reason
                  ? h('div', { class: 'wt-cast__text', text: `Awarded for: ${event.reason}` })
                  : null,
                h('div', { class: 'wt-cast__quip', text: quip.box(event.reason || event.cat, event.grade) }),
              ]),
            ]),
            h('div', { class: 'wt-box-items' }, items),
            note,
          ],
          [skip, done],
        ),
      ],
    );
    root.addEventListener('click', () => {
      if (this.#finish) finish();
    });
    if (this.#host.reducedMotion() || items.length === 0) {
      requestAnimationFrame(finish);
    } else {
      glyph.classList.add('wt-shake');
      // The box rattles, then the contents come out one by one.
      setTimeout(() => {
        if (shown >= items.length) return;
        glyph.classList.remove('wt-shake');
        this.#reveal = setInterval(() => {
          const next = items[shown++];
          if (next) next.dataset.hidden = 'false';
          if (shown >= items.length) finish();
        }, 360);
      }, 700);
    }
    return root;
  }
}
