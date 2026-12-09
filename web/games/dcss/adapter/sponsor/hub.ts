// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The sponsor's desk (Milestones 04–05 experiment). The player is a sponsor:
 * the news since the last visit (an ink story, sponsor.ink, run by inkjs,
 * MIT), the ledger, and the roster of Earth-origin crawlers already in the
 * dungeon. The player bids for a crawler's sponsor slot against rival
 * sponsors, adds an opening gift and a vague note, and, if they win, takes
 * control of the crawler. After a run the desk opens with what the crawler's
 * deeds earned or cost. Original code and text for this project.
 */
import { Story } from 'inkjs';
import storyJson from './sponsor.ink.json';
import { play, setSoundOn, soundOn } from './sfx.ts';
import {
  BACKGROUNDS,
  BIDS,
  CIRCUMSTANCES,
  GIFTS,
  NOTES,
  RIVALS,
  bidAmount,
  fee,
  giftAvailable,
  offerCost,
  storyVariables,
  type AuctionResult,
  type Bid,
  type Crawler,
  type Gift,
  type Note,
  type Offer,
  type RunRecord,
  type SponsorState,
} from './sponsor-state.ts';

const STYLE = `
.dce-hub{position:absolute;inset:0;z-index:4;overflow-y:auto;box-sizing:border-box;padding:max(14px,env(safe-area-inset-top)) 14px 24px;
  background:radial-gradient(120% 70% at 50% 0%,rgba(214,150,64,.16),rgba(0,0,0,0) 60%),
    repeating-linear-gradient(0deg,rgba(255,255,255,.015) 0 2px,rgba(0,0,0,0) 2px 4px),#0d0b09;
  color:#efe6d2;font:15px/1.5 var(--font-body,system-ui,sans-serif)}
.dce-hub[hidden]{display:none}
.dce-hub__inner{max-width:36rem;margin:0 auto;display:grid;gap:14px}
.dce-hub__top{display:flex;align-items:center;gap:10px}
.dce-hub__brand{flex:1;margin:0;font:800 clamp(20px,5vw,26px)/1.1 var(--font-display,system-ui,sans-serif);letter-spacing:.06em;
  text-transform:uppercase;color:#ffd58a;text-shadow:0 2px 0 #3a250e}
.dce-hub__brand small{display:block;font-size:12px;letter-spacing:.18em;color:#b9a682;font-weight:600}
.dce-hub__icon{min-width:44px;height:40px;border:1px solid rgba(239,230,210,.2);border-radius:10px;background:rgba(40,30,20,.9);color:inherit;
  font:inherit;font-size:13px;cursor:pointer}
.dce-ledger{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}
.dce-ledger__cell{padding:8px 10px;border:1px solid rgba(214,150,64,.35);border-radius:10px;background:rgba(30,23,16,.85)}
.dce-ledger__label{display:block;color:#b9a682;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
.dce-ledger__value{font:700 20px/1.2 var(--font-display,system-ui,sans-serif);font-variant-numeric:tabular-nums}
.dce-ledger__value[data-good=true]{color:#8fd68a}
.dce-standing{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px}
.dce-standing span{white-space:nowrap}
.dce-pips{letter-spacing:2px;color:#e0aa4a}
.dce-pips[data-neg=true]{color:#e06a5a}
.dce-story{display:grid;gap:10px;padding:14px;border:1px solid rgba(239,230,210,.12);border-radius:14px;background:rgba(20,16,12,.9)}
.dce-story p{margin:0}
.dce-story p.dce-picked{color:#e7b34a;font-weight:600;padding-left:.6em;border-left:2px solid #e7b34a}
.dce-story p.dce-fresh{animation:dce-fade .35s ease-out}
@keyframes dce-fade{from{opacity:0;transform:translateY(4px)}}
.dce-choices{display:grid;gap:8px}
.dce-choice{min-height:52px;padding:10px 14px;box-sizing:border-box;border:1px solid rgba(214,150,64,.55);border-radius:12px;
  background:linear-gradient(rgba(64,46,26,.95),rgba(40,29,17,.95));color:inherit;font:inherit;text-align:left;cursor:pointer;
  -webkit-tap-highlight-color:transparent}
.dce-choice:hover,.dce-choice:focus-visible{border-color:#ffd58a;outline:none}
.dce-choice:active{transform:translateY(1px)}
.dce-choice b{display:block}
.dce-choice span{display:block;color:#cbbd9f;font-size:13px}
.dce-stake{min-height:54px;border:0;border-radius:12px;background:#e0aa4a;color:#1b1208;font:800 17px/1 var(--font-display,system-ui,sans-serif);
  letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
.dce-outcome{padding:10px 12px;border-left:4px solid #e0aa4a;border-radius:8px;background:rgba(40,30,18,.8);font-size:13px}
.dce-outcome ul{margin:4px 0 0;padding-left:18px}
.dce-hub__hint{margin:0;color:#9d9076;font-size:12px;text-align:center}
@media (prefers-reduced-motion:reduce){.dce-story p.dce-fresh{animation:none}}
.dce-section{display:grid;gap:8px}
.dce-section h3{margin:4px 0 0;font:700 13px/1.2 var(--font-display,system-ui,sans-serif);letter-spacing:.12em;text-transform:uppercase;color:#b9a682}
.dce-card{display:grid;gap:4px;padding:10px 12px;border:1px solid rgba(214,150,64,.35);border-radius:12px;background:rgba(30,23,16,.9)}
.dce-card[data-status=yours]{border-color:#7fc77a}
.dce-card[data-status=rival],.dce-card[data-status=dead],.dce-card[data-status=out]{opacity:.6}
.dce-card__name{font:700 16px/1.2 var(--font-display,system-ui,sans-serif);color:#ffd58a}
.dce-card__meta{color:#cbbd9f;font-size:13px}
.dce-card ul{margin:0;padding-left:18px;font-size:13px;color:#d9ceb6}
.dce-card__rival{font-size:13px;color:#e7b34a}
.dce-row{display:flex;flex-wrap:wrap;gap:6px}
.dce-chip{min-height:44px;padding:6px 12px;border:1px solid rgba(239,230,210,.25);border-radius:10px;background:rgba(58,42,24,.95);color:inherit;
  font:inherit;font-size:14px;cursor:pointer;text-align:left;-webkit-tap-highlight-color:transparent}
.dce-chip[aria-pressed=true]{border-color:#ffd58a;background:#5a4122;color:#fff}
.dce-chip[disabled]{opacity:.4;cursor:default}
.dce-chip small{display:block;color:#bfb299;font-size:12px}
.dce-offer{display:grid;gap:10px;padding:12px;border:1px solid #e0aa4a;border-radius:14px;background:rgba(40,29,17,.96)}
.dce-offer__total{font-weight:700}
.dce-result{padding:8px 10px;border-radius:8px;background:rgba(0,0,0,.3);font-size:14px}
`;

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

function pips(n: number): HTMLElement {
  const text = n === 0 ? '·' : (n > 0 ? '◆' : '◇').repeat(Math.abs(n));
  return h('span', { class: 'dce-pips', 'data-neg': String(n < 0) }, [text]);
}

export interface HubCallbacks {
  /** Runs the auction for a crawler's slot (the ledger lives with the caller). */
  auction(crawlerId: string, offer: Offer): AuctionResult;
  /** The slot is won: take control of the crawler. */
  stake(run: RunRecord): void;
  /** No slot open: let a week pass on the feeds. */
  wait(): SponsorState;
  close(): void;
}

function chip(
  label: string,
  detail: string,
  pressed: boolean,
  testid: string,
  disabled = false,
): HTMLButtonElement {
  const b = h(
    'button',
    { class: 'dce-chip', type: 'button', 'aria-pressed': String(pressed), 'data-testid': testid },
    [label, ...(detail ? [h('small', {}, [detail])] : [])],
  );
  if (disabled) b.setAttribute('disabled', '');
  return b;
}

export class SponsorHub {
  readonly #root: HTMLDivElement;
  readonly #style: HTMLStyleElement;
  readonly #ledger: HTMLDivElement;
  readonly #outcome: HTMLDivElement;
  readonly #story: HTMLDivElement;
  readonly #news: HTMLDivElement;
  readonly #roster: HTMLDivElement;
  readonly #offer: HTMLDivElement;
  readonly #sound: HTMLButtonElement;
  readonly #callbacks: HubCallbacks;
  #state: SponsorState | null = null;
  #selected = '';
  #draft: Offer = { bid: 'standard', gift: 'none', note: '' };
  #result = '';
  #won: RunRecord | null = null;

  constructor(container: HTMLElement, callbacks: HubCallbacks) {
    this.#callbacks = callbacks;
    this.#style = h('style');
    this.#style.textContent = STYLE;
    this.#sound = h('button', { class: 'dce-hub__icon', type: 'button' });
    this.#sound.addEventListener('click', () => {
      setSoundOn(!soundOn());
      this.#renderSound();
      play('choose');
    });
    const back = h(
      'button',
      { class: 'dce-hub__icon', type: 'button', 'aria-label': 'Back to the start screen' },
      ['Back'],
    );
    back.addEventListener('click', () => callbacks.close());
    const brand = h('h2', { class: 'dce-hub__brand' }, [h('small', {}, ['Crawl feeds']), 'Sponsor desk']);
    this.#ledger = h('div', { class: 'dce-ledger', 'data-testid': 'dce-ledger' });
    this.#outcome = h('div', { class: 'dce-outcome', 'data-testid': 'dce-outcome' });
    this.#story = h('div', { class: 'dce-story', 'data-testid': 'dce-story', 'aria-live': 'polite' });
    this.#news = h('div', { class: 'dce-section', 'data-testid': 'dce-news' });
    this.#roster = h('div', { class: 'dce-section', 'data-testid': 'dce-roster' });
    this.#offer = h('div', { class: 'dce-offer', 'data-testid': 'dce-offer' });
    const inner = h('div', { class: 'dce-hub__inner' }, [
      h('div', { class: 'dce-hub__top' }, [brand, this.#sound, back]),
      this.#ledger,
      this.#outcome,
      this.#story,
      this.#news,
      this.#roster,
      this.#offer,
      h('p', { class: 'dce-hub__hint' }, ['Your ledger is kept in this browser, like your saved games.']),
    ]);
    this.#root = h(
      'div',
      { class: 'dce-hub', role: 'dialog', 'aria-label': 'Sponsor desk', 'data-testid': 'dce-hub' },
      [inner],
    );
    this.#root.hidden = true;
    container.append(this.#style, this.#root);
    this.#renderSound();
  }

  get visible(): boolean {
    return !this.#root.hidden;
  }

  destroy(): void {
    this.#style.remove();
    this.#root.remove();
  }

  hide(): void {
    this.#root.hidden = true;
  }

  /** Opens the desk: the ledger, the latest outcome (if any), news, roster. */
  show(state: SponsorState, settled?: RunRecord): void {
    this.#root.hidden = false;
    this.#root.scrollTop = 0;
    this.#state = state;
    this.#selected = '';
    this.#result = '';
    this.#won = null;
    this.#renderOutcome(settled ?? null);
    const ink = new Story(storyJson as unknown as string);
    for (const [name, value] of Object.entries(storyVariables(state))) ink.variablesState.$(name, value);
    this.#story.replaceChildren();
    while (ink.canContinue) {
      const text = (ink.Continue() ?? '').trim();
      if (text) this.#story.append(h('p', { class: 'dce-fresh' }, [text]));
    }
    this.#render();
  }

  #render(): void {
    const state = this.#state;
    if (!state) return;
    this.#renderLedger(state);
    this.#renderNews(state);
    this.#renderRoster(state);
    this.#renderOffer(state);
  }

  #renderSound(): void {
    this.#sound.textContent = soundOn() ? 'Sound on' : 'Sound off';
    this.#sound.setAttribute('aria-pressed', String(soundOn()));
  }

  #renderLedger(state: SponsorState): void {
    const cell = (label: string, value: string) =>
      h('div', { class: 'dce-ledger__cell' }, [
        h('span', { class: 'dce-ledger__label' }, [label]),
        h('span', { class: 'dce-ledger__value', 'data-testid': `dce-ledger-${label.toLowerCase()}` }, [
          value,
        ]),
      ]);
    const s = state.standing;
    this.#ledger.replaceChildren(
      cell('Credits', `${state.credits} cr`),
      cell('Sponsored', String(state.runs)),
      h('div', { class: 'dce-standing' }, [
        h('span', {}, ['Regard: Assay Board ', pips(s.board)]),
        h('span', {}, ['Lamplighters ', pips(s.lamp)]),
        h('span', {}, ['Quay ', pips(s.quay)]),
      ]),
    );
  }

  #renderOutcome(run: RunRecord | null): void {
    const o = run?.outcome ?? run?.chapter;
    const lines = o?.lines ?? [];
    this.#outcome.hidden = lines.length === 0;
    if (!run || !o || !lines.length) return;
    const changes = [
      o.credits ? `credits ${o.credits > 0 ? '+' : ''}${o.credits}` : '',
      o.board ? `Board ${o.board > 0 ? '+' : ''}${o.board}` : '',
      o.lamp ? `Lamplighters ${o.lamp > 0 ? '+' : ''}${o.lamp}` : '',
      o.quay ? `Quay ${o.quay > 0 ? '+' : ''}${o.quay}` : '',
    ].filter(Boolean);
    this.#outcome.replaceChildren(
      h('b', {}, [`${run.name}'s run settled`]),
      h(
        'ul',
        {},
        lines.map((line) => h('li', {}, [line])),
      ),
      ...(changes.length ? [h('div', {}, [changes.join(' · ')])] : []),
    );
  }

  #renderNews(state: SponsorState): void {
    const playing = Object.values(state.active);
    const items = [
      ...state.news,
      ...playing.map(
        (r) => `${r.name} is still in the dungeon under your slot. Continue from the start screen.`,
      ),
    ];
    this.#news.hidden = items.length === 0;
    this.#news.replaceChildren(
      h('h3', {}, ['On the feeds']),
      h(
        'ul',
        {},
        items.map((t) => h('li', {}, [t])),
      ),
    );
  }

  #renderRoster(state: SponsorState): void {
    const cards = state.roster.map((c) => this.#card(state, c));
    const open = state.roster.some((c) => c.status === 'available');
    const nodes: Node[] = [h('h3', {}, ['Crawlers with open slots']), ...cards];
    if (!this.#won) {
      // Always possible; the main action only when every slot is closed.
      const wait = h(
        'button',
        { class: open ? 'dce-chip' : 'dce-stake', type: 'button', 'data-testid': 'dce-wait' },
        ['Let a week pass'],
      );
      wait.addEventListener('click', () => {
        play('choose');
        this.#state = this.#callbacks.wait();
        this.#result = '';
        this.#render();
      });
      nodes.push(wait);
    }
    this.#roster.replaceChildren(...nodes);
  }

  #card(state: SponsorState, c: Crawler): HTMLElement {
    const status: Record<string, string> = {
      available: `Slot open · fee ${fee(c)} cr`,
      rival: c.rival ? `Signed with ${RIVALS[c.rival.who].name}` : 'Signed elsewhere',
      yours: 'Your crawler',
      dead: 'Dead',
      out: 'Left the show',
    };
    const lines = [
      ...c.record,
      BACKGROUNDS[c.bg].brings,
      ...c.circ.map((k) => CIRCUMSTANCES[k] ?? '').filter(Boolean),
    ];
    const card = h(
      'div',
      { class: 'dce-card', 'data-status': c.status, 'data-testid': `dce-crawler-${c.id}` },
      [
        h('span', { class: 'dce-card__name' }, [`${c.name} ${c.surname}`]),
        h('span', { class: 'dce-card__meta' }, [
          `${BACKGROUNDS[c.bg].title} · ${c.views} views · ${status[c.status]}`,
        ]),
        h(
          'ul',
          {},
          lines.map((t) => h('li', {}, [t])),
        ),
      ],
    );
    if (c.rival && c.status === 'available') {
      card.append(
        h('span', { class: 'dce-card__rival' }, [
          `${RIVALS[c.rival.who].name} is bidding ${c.rival.bid} cr; it wants ${RIVALS[c.rival.who].wants}.`,
        ]),
      );
    }
    if (c.status === 'available' && !this.#won) {
      const pick = chip(
        this.#selected === c.id ? 'Making an offer' : 'Bid for this slot',
        '',
        this.#selected === c.id,
        `dce-pick-${c.id}`,
      );
      pick.addEventListener('click', () => {
        play('choose');
        this.#selected = c.id;
        this.#draft = { bid: 'standard', gift: 'none', note: '' };
        this.#result = '';
        this.#render();
        this.#offer.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      });
      card.append(pick);
    }
    void state;
    return card;
  }

  #renderOffer(state: SponsorState): void {
    const c = state.roster.find((x) => x.id === this.#selected);
    if (this.#won) {
      const run = this.#won;
      const stake = h('button', { class: 'dce-stake', type: 'button', 'data-testid': 'dce-stake' }, [
        `Take control of ${run.name}`,
      ]);
      stake.addEventListener('click', () => {
        play('stamp');
        this.#callbacks.stake(run);
      });
      this.#offer.hidden = false;
      this.#offer.replaceChildren(
        h('div', { class: 'dce-result', 'data-testid': 'dce-result' }, [this.#result]),
        stake,
      );
      return;
    }
    if (!c) {
      this.#offer.hidden = !this.#result;
      this.#offer.replaceChildren(
        h('div', { class: 'dce-result', 'data-testid': 'dce-result' }, [this.#result]),
      );
      return;
    }
    this.#offer.hidden = false;
    const d = this.#draft;
    const set = (patch: Partial<Offer>) => {
      play('choose');
      this.#draft = { ...this.#draft, ...patch };
      this.#renderOffer(state);
    };
    const bids = h(
      'div',
      { class: 'dce-row' },
      (Object.keys(BIDS) as Bid[]).map((b) => {
        const button = chip(
          `${BIDS[b].label}: ${bidAmount(c, b)} cr`,
          b === 'above' ? 'Boxes cost less' : b === 'below' ? 'Boxes cost more' : '',
          d.bid === b,
          `dce-bid-${b}`,
        );
        button.addEventListener('click', () => set({ bid: b }));
        return button;
      }),
    );
    const gifts = h(
      'div',
      { class: 'dce-row' },
      (Object.keys(GIFTS) as Gift[]).map((g) => {
        const ok = giftAvailable(state, g);
        const button = chip(
          `${GIFTS[g].label}${GIFTS[g].cost ? ` (${GIFTS[g].cost} cr)` : ''}`,
          ok ? GIFTS[g].text : 'Needs better regard',
          d.gift === g,
          `dce-gift-${g}`,
          !ok,
        );
        button.addEventListener('click', () => set({ gift: g }));
        return button;
      }),
    );
    const notes = h(
      'div',
      { class: 'dce-row' },
      (Object.keys(NOTES) as Note[]).map((n) => {
        const button = chip(NOTES[n], '', d.note === n, `dce-note-${n || 'none'}`);
        button.addEventListener('click', () => set({ note: n }));
        return button;
      }),
    );
    const cost = offerCost(c, d);
    const place = h('button', { class: 'dce-stake', type: 'button', 'data-testid': 'dce-place-bid' }, [
      `Place bid · ${cost} cr`,
    ]);
    if (cost > state.credits) place.setAttribute('disabled', '');
    place.addEventListener('click', () => {
      play('stamp');
      const result = this.#callbacks.auction(c.id, this.#draft);
      this.#state = result.state;
      this.#result = result.text;
      this.#selected = '';
      if (result.won) this.#won = result.run;
      this.#render();
      this.#offer.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
    this.#offer.replaceChildren(
      h('b', {}, [`Offer for ${c.name}'s slot`]),
      h('span', { class: 'dce-card__meta' }, ['Your bid']),
      bids,
      h('span', { class: 'dce-card__meta' }, ['Opening gift (arrives with them)']),
      gifts,
      h('span', { class: 'dce-card__meta' }, ['A note (sponsors may only hint; they decide)']),
      notes,
      h('span', { class: 'dce-offer__total' }, [`Total ${cost} cr of ${state.credits} cr`]),
      place,
      ...(this.#result
        ? [h('div', { class: 'dce-result', 'data-testid': 'dce-result' }, [this.#result])]
        : []),
    );
  }
}
