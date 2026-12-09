// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The sponsor's office (Milestone 04 experiment): before a run the player is
 * the backer on Brindle Quay. The scene is an ink story (sponsor.ink, run by
 * inkjs, MIT) fed with the ledger (sponsor-state.ts); its choices pick the
 * patron, the crawler and the help sent down with them. After a run the
 * same screen opens with the news: what the crawler's actions earned or cost.
 * Original code and text for this project.
 */
import { Story } from 'inkjs';
import storyJson from './sponsor.ink.json';
import { play, setSoundOn, soundOn } from './sfx.ts';
import {
  RECRUITS,
  storyVariables,
  type Aid,
  type Patron,
  type Recruit,
  type RunRecord,
  type SponsorState,
} from './sponsor-state.ts';

export interface SponsorChoice {
  patron: Patron;
  recruit: Recruit;
  aid: Aid;
}

export interface HubCallbacks {
  stake(choice: SponsorChoice): void;
  close(): void;
}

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

/** "Label — detail" choices show the detail on a second line. */
function choiceLabel(text: string): (Node | string)[] {
  const [label, detail] = text.split(' — ');
  return detail ? [h('b', {}, [label ?? text]), h('span', {}, [detail])] : [h('b', {}, [text])];
}

export class SponsorHub {
  readonly #root: HTMLDivElement;
  readonly #style: HTMLStyleElement;
  readonly #ledger: HTMLDivElement;
  readonly #outcome: HTMLDivElement;
  readonly #story: HTMLDivElement;
  readonly #choices: HTMLDivElement;
  readonly #sound: HTMLButtonElement;
  readonly #callbacks: HubCallbacks;
  #ink: Story | null = null;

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
    const brand = h('h2', { class: 'dce-hub__brand' }, [
      h('small', {}, ['Brindle Quay']),
      'Tallow & Daughter',
    ]);
    this.#ledger = h('div', { class: 'dce-ledger', 'data-testid': 'dce-ledger' });
    this.#outcome = h('div', { class: 'dce-outcome', 'data-testid': 'dce-outcome' });
    this.#story = h('div', { class: 'dce-story', 'data-testid': 'dce-story', 'aria-live': 'polite' });
    this.#choices = h('div', { class: 'dce-choices', 'data-testid': 'dce-choices' });
    const inner = h('div', { class: 'dce-hub__inner' }, [
      h('div', { class: 'dce-hub__top' }, [brand, this.#sound, back]),
      this.#ledger,
      this.#outcome,
      this.#story,
      this.#choices,
      h('p', { class: 'dce-hub__hint' }, ['Your ledger is kept in this browser, like your saved games.']),
    ]);
    this.#root = h(
      'div',
      { class: 'dce-hub', role: 'dialog', 'aria-label': 'Sponsor office', 'data-testid': 'dce-hub' },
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

  /** Opens the office: the ledger, the latest outcome (if any), the scene. */
  show(state: SponsorState, settled?: RunRecord): void {
    this.#root.hidden = false;
    this.#root.scrollTop = 0;
    this.#renderLedger(state);
    this.#renderOutcome(settled ?? null);
    const ink = new Story(storyJson as unknown as string);
    for (const [name, value] of Object.entries(storyVariables(state))) {
      ink.variablesState.$(name, value);
    }
    this.#ink = ink;
    this.#story.replaceChildren();
    this.#continue();
  }

  #renderSound(): void {
    this.#sound.textContent = soundOn() ? 'Sound on' : 'Sound off';
    this.#sound.setAttribute('aria-pressed', String(soundOn()));
  }

  #renderLedger(state: SponsorState): void {
    const cell = (label: string, value: string, good = false) =>
      h('div', { class: 'dce-ledger__cell' }, [
        h('span', { class: 'dce-ledger__label' }, [label]),
        h('span', { class: 'dce-ledger__value', 'data-good': String(good) }, [value]),
      ]);
    const s = state.standing;
    this.#ledger.replaceChildren(
      cell('Debt to the Board', state.debt > 0 ? `${state.debt} cr` : 'Paid', state.debt <= 0),
      cell('In the till', `${state.credits} cr`),
      h('div', { class: 'dce-standing' }, [
        h('span', {}, ['Assay Board ', pips(s.board)]),
        h('span', {}, ['Lamplighters ', pips(s.lamp)]),
        h('span', {}, ['Quay ', pips(s.quay)]),
        h('span', {}, [`Crawlers backed: ${state.runs}`]),
      ]),
    );
  }

  #renderOutcome(run: RunRecord | null): void {
    const lines = run?.outcome?.lines ?? [];
    this.#outcome.hidden = lines.length === 0;
    if (!run || !lines.length) return;
    const o = run.outcome!;
    const changes = [
      o.debt ? `debt ${o.debt > 0 ? '+' : ''}${o.debt}` : '',
      o.credits ? `till ${o.credits > 0 ? '+' : ''}${o.credits}` : '',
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

  #continue(): void {
    const ink = this.#ink;
    if (!ink) return;
    for (const old of this.#story.querySelectorAll('.dce-fresh')) old.classList.remove('dce-fresh');
    while (ink.canContinue) {
      const text = (ink.Continue() ?? '').trim();
      if (text) this.#story.append(h('p', { class: 'dce-fresh' }, [text]));
    }
    this.#choices.replaceChildren();
    if (ink.currentChoices.length) {
      for (const choice of ink.currentChoices) {
        const button = h('button', { class: 'dce-choice', type: 'button' }, choiceLabel(choice.text));
        button.addEventListener('click', () => {
          play('choose');
          // The chosen line stays in the transcript, so the writ reads back.
          this.#story.append(h('p', { class: 'dce-picked' }, [choice.text.split(' — ')[0] ?? choice.text]));
          ink.ChooseChoiceIndex(choice.index);
          this.#continue();
          button.blur();
          this.#story.lastElementChild?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        });
        this.#choices.append(button);
      }
      return;
    }
    // The story ended: the writ is signed.
    const choice: SponsorChoice = {
      patron: String(ink.variablesState.$('patron')) as Patron,
      recruit: String(ink.variablesState.$('recruit')) as Recruit,
      aid: String(ink.variablesState.$('aid')) as Aid,
    };
    const who = RECRUITS[choice.recruit];
    const stake = h('button', { class: 'dce-stake', type: 'button', 'data-testid': 'dce-stake' }, [
      `Send ${who?.name ?? 'them'} down`,
    ]);
    stake.addEventListener('click', () => {
      play('stamp');
      this.#callbacks.stake(choice);
    });
    this.#choices.append(stake);
  }
}
