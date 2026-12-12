// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The RPG interface: an action bar under the map (Bag, Magic, Skills, Hero,
 * the items underfoot, and quick slots for spells, abilities and usable
 * items) and full panels for each, built from the engine's structured data
 * (ui-data.ts). Panels are views: opening, browsing and closing them never
 * sends anything to the game. Actions go to the game as its own commands:
 * the description actions of an item ("ra_item"), skill training changes
 * ("ra_skill", free like the skill menu), upstream's inv_item_action for
 * usable items, and the game's keys for spells and abilities.
 *
 * While the game aims (a spell, a wand, a throw), a banner explains the tap
 * rule the client host enforces: the first tap on a cell previews, a second
 * tap on it (or Fire) confirms, Cancel backs out.
 */
import type { DcssContext } from './input.ts';
import { PALETTE } from './messages.ts';
import type { MapContext, PlayerState } from './state.ts';
import {
  BAG_CATEGORIES,
  ObjectClass,
  Texture,
  aptitude,
  categoryOf,
  stripArticle,
  tenths,
  type AbilityInfo,
  type FloorItem,
  type InvItem,
  type ItemAction,
  type SkillInfo,
  type SpellInfo,
  type Training,
  type UiData,
} from './ui-data.ts';

export type SheetId = 'bag' | 'ground' | 'magic' | 'skills' | 'hero';

export interface RpgHost {
  /** A control message for the game. */
  send(msg: string, data: Record<string, unknown>): void;
  /** DCSS keys, in order. */
  keys(keys: readonly string[]): void;
  /**
   * Presses `first`, waits for the menu tagged `tag` to open, then presses
   * `then` (so a refused command never turns the next key into a command).
   */
  /**
   * Presses `first`, waits for the menu tagged `tag` (or, with `prompt`, for
   * a key prompt such as "Cast which spell?") and then presses `then`.
   */
  menuThen(first: string, tag: string, then: readonly string[], prompt?: boolean): Promise<boolean>;
  /** A data URL picture of tiles from a sheet ('' if not ready). */
  tile(tiles: readonly number[], tex: number): string;
  /** A short vibration, if the player allows it. */
  haptic(): void;
}

export interface RpgView {
  context: DcssContext | null;
  ui: UiData;
  items: InvItem[];
  player: Partial<PlayerState>;
  map: MapContext;
  aimPrompt: string;
}

const STYLE = `
.rpg-bar{position:absolute;left:0;right:0;display:flex;align-items:stretch;gap:6px;box-sizing:border-box;height:58px;
  padding:5px 6px;background:linear-gradient(rgba(18,15,11,.94),rgba(10,9,7,.98));border-top:1px solid rgba(236,227,207,.14);
  font:12px/1.2 var(--font-body,system-ui,sans-serif);color:#ece3cf;z-index:2;user-select:none;-webkit-user-select:none;
  touch-action:manipulation}
.rpg-bar[hidden],.rpg-sheet[hidden],.rpg-aim[hidden]{display:none}
.rpg-nav{flex:none;display:flex;gap:4px}
.rpg-btn{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:46px;
  padding:3px 6px;border:1px solid rgba(236,227,207,.16);border-radius:10px;background:rgba(36,31,24,.92);color:inherit;
  font:inherit;font-size:11px;cursor:pointer;-webkit-tap-highlight-color:transparent}
.rpg-btn:active{transform:translateY(1px);background:rgba(60,50,36,.95)}
.rpg-btn svg{width:20px;height:20px}
.rpg-btn[aria-pressed=true]{border-color:#e0aa4a;color:#ffd58a}
.rpg-btn[data-attention=true]{border-color:#e0aa4a;background:rgba(84,60,20,.95);animation:rpg-pulse 1.6s ease-in-out infinite}
@keyframes rpg-pulse{50%{box-shadow:0 0 0 3px rgba(224,170,74,.35)}}
@media (prefers-reduced-motion:reduce){.rpg-btn[data-attention=true]{animation:none}}
.rpg-badge{position:absolute;top:-5px;right:-5px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;
  background:#e0aa4a;color:#1b140a;font-size:10px;font-weight:800;line-height:16px;text-align:center}
.rpg-slots{flex:1;min-width:0;display:flex;gap:4px;overflow-x:auto;overscroll-behavior:contain;scrollbar-width:none}
.rpg-slots::-webkit-scrollbar{display:none}
.rpg-slot{position:relative;flex:none;width:46px;height:46px;padding:0;border:1px solid rgba(236,227,207,.16);border-radius:10px;
  background:rgba(26,22,17,.95);color:inherit;cursor:pointer;overflow:hidden;-webkit-tap-highlight-color:transparent}
.rpg-slot:active{background:rgba(60,50,36,.95)}
.rpg-slot img{width:36px;height:36px;margin:4px;image-rendering:pixelated}
.rpg-slot[data-off=true]{opacity:.42}
.rpg-slot__tag{position:absolute;left:2px;bottom:1px;padding:0 3px;border-radius:4px;background:rgba(0,0,0,.65);font-size:10px;font-weight:700}
.rpg-slot__qty{position:absolute;right:2px;top:1px;padding:0 3px;border-radius:4px;background:rgba(0,0,0,.65);font-size:10px;font-weight:700}
.rpg-slot__name{display:grid;place-items:center;height:100%;padding:2px;font-size:10px;line-height:1.1;text-align:center;overflow:hidden}
.rpg-empty{align-self:center;color:#8f856f;font-size:11px;padding:0 6px;white-space:nowrap}

.rpg-sheet{position:absolute;left:0;right:0;display:flex;flex-direction:column;box-sizing:border-box;
  background:rgba(12,10,8,.985);color:#ece3cf;font:14px/1.35 var(--font-body,system-ui,sans-serif);z-index:3}
.rpg-sheet__head{flex:none;display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid rgba(236,227,207,.12)}
.rpg-sheet__title{flex:1;margin:0;font-size:17px;font-weight:700;letter-spacing:.02em}
.rpg-sheet__sub{color:#b3a88f;font-size:12px;font-weight:400;margin-left:6px}
.rpg-close{flex:none;width:44px;height:40px;border:1px solid rgba(236,227,207,.18);border-radius:10px;background:rgba(36,31,24,.92);
  color:inherit;font-size:20px;cursor:pointer}
.rpg-sheet__body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:8px 10px 14px}
.rpg-sheet__inner{max-width:760px;margin:0 auto}
.rpg-chips{display:flex;gap:6px;overflow-x:auto;padding:0 0 8px;scrollbar-width:none}
.rpg-chip{flex:none;min-height:34px;padding:4px 12px;border:1px solid rgba(236,227,207,.18);border-radius:999px;background:rgba(36,31,24,.92);
  color:inherit;font:inherit;font-size:13px;cursor:pointer}
.rpg-chip[aria-pressed=true]{border-color:#e0aa4a;background:rgba(84,60,20,.95);color:#ffd58a}
.rpg-list{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}
.rpg-row{display:flex;align-items:center;gap:10px;width:100%;min-height:50px;box-sizing:border-box;padding:6px 8px;
  border:1px solid rgba(236,227,207,.1);border-radius:10px;background:rgba(30,26,21,.9);color:inherit;font:inherit;text-align:left;cursor:pointer}
.rpg-row[aria-selected=true]{border-color:#e0aa4a;background:rgba(60,44,20,.9)}
.rpg-row[data-off=true]{opacity:.5}
.rpg-row img,.rpg-icon{flex:none;width:36px;height:36px;image-rendering:pixelated}
.rpg-row__main{flex:1;min-width:0}
.rpg-row__name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rpg-row__meta{display:block;color:#b3a88f;font-size:12px}
.rpg-tag{flex:none;padding:1px 7px;border-radius:999px;background:rgba(224,170,74,.18);color:#ffd58a;font-size:11px;font-weight:700}
.rpg-letter{flex:none;width:18px;color:#8f856f;font-family:ui-monospace,monospace;font-size:12px;text-align:center}
.rpg-section{margin:12px 0 6px;color:#b3a88f;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.rpg-card{position:sticky;bottom:0;margin-top:10px;padding:10px;border:1px solid rgba(224,170,74,.5);border-radius:12px;
  background:rgba(24,20,15,.98);box-shadow:0 -6px 18px rgba(0,0,0,.5)}
.rpg-card__head{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.rpg-card__head img{width:48px;height:48px;image-rendering:pixelated}
.rpg-card__name{font-weight:700}
.rpg-actions{display:flex;flex-wrap:wrap;gap:6px}
.rpg-action{min-height:42px;min-width:76px;padding:6px 14px;border:1px solid rgba(236,227,207,.2);border-radius:10px;
  background:rgba(44,37,28,.95);color:inherit;font:inherit;font-weight:600;cursor:pointer}
.rpg-action[data-primary=true]{border-color:#e0aa4a;background:#b9852f;color:#1b140a}
.rpg-action[data-danger=true]{color:#ffb4a0}
.rpg-action:disabled{opacity:.45;cursor:default}
.rpg-note{color:#b3a88f;font-size:12px;margin:6px 0}
.rpg-progress{display:block;height:5px;margin-top:4px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden}
.rpg-progress>i{display:block;height:100%;width:calc(var(--v,0)*100%);background:#e0aa4a}
.rpg-train{flex:none;min-width:70px;min-height:38px;border:1px solid rgba(236,227,207,.2);border-radius:999px;background:rgba(36,31,24,.92);
  color:#b3a88f;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
.rpg-train[data-train="1"]{border-color:#7fbf6a;color:#bff0a8;background:rgba(40,70,32,.9)}
.rpg-train[data-train="2"]{border-color:#e0aa4a;color:#1b140a;background:#e0aa4a}
.rpg-train:disabled{opacity:.4}
.rpg-target{flex:none;min-width:44px;min-height:38px;border:1px solid rgba(236,227,207,.2);border-radius:10px;background:rgba(36,31,24,.92);
  color:inherit;font:inherit;font-size:12px;cursor:pointer}
.rpg-target[data-set=true]{border-color:#7fb0ff;color:#cfe0ff}
.rpg-stepper{display:flex;align-items:center;gap:6px;margin:4px 0 6px 46px}
.rpg-stepper output{min-width:52px;text-align:center;font-weight:700;font-variant-numeric:tabular-nums}
.rpg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}
.rpg-stat{padding:8px 10px;border-radius:10px;background:rgba(30,26,21,.9)}
.rpg-stat b{display:block;font-size:18px;font-variant-numeric:tabular-nums}
.rpg-stat span{color:#b3a88f;font-size:12px}
.rpg-status{display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border-radius:10px;background:rgba(30,26,21,.9);margin-bottom:4px}
.rpg-status b{flex:none;min-width:70px}
.rpg-aim{position:absolute;left:8px;right:8px;display:flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid rgba(224,170,74,.6);
  border-radius:12px;background:rgba(20,16,10,.92);color:#ece3cf;font:13px/1.3 var(--font-body,system-ui,sans-serif);
  pointer-events:none;z-index:2;box-shadow:0 4px 14px rgba(0,0,0,.45)}
.rpg-aim b{color:#ffd58a}
.rpg-seg{display:inline-flex;border:1px solid rgba(236,227,207,.2);border-radius:999px;overflow:hidden}
.rpg-seg button{min-height:34px;padding:4px 12px;border:0;background:transparent;color:#b3a88f;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.rpg-seg button[aria-pressed=true]{background:#e0aa4a;color:#1b140a}
.rpg-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px}
`;

const ICONS: Record<string, string> = {
  bag: '<path d="M6 8h12l-1 12H7z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
  magic: '<path d="M12 3l2.2 5.6L20 9.3l-4.6 3.8 1.5 5.9L12 15.8 7.1 19l1.5-5.9L4 9.3l5.8-.7z"/>',
  skills: '<path d="M4 20l7-7"/><path d="M14 4l6 6-7 7-6-6z"/>',
  hero: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/>',
  ground: '<path d="M3 19h18"/><path d="M7 15h10l-1-6H8z"/><path d="M10 9V6h4v3"/>',
};

function icon(name: string): SVGElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</svg>`;
  return wrap.firstElementChild as SVGElement;
}

type Child = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = String(value);
    else if (key === 'onClick') node.addEventListener('click', value as EventListener);
    else if (key === 'style') node.setAttribute('style', String(value));
    else if (key === 'text') node.textContent = String(value);
    else if (key in node && typeof value !== 'string')
      (node as unknown as Record<string, unknown>)[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Verbs that are an item's main use, in priority order. */
const PRIMARY_VERBS = [
  'quaff',
  'read',
  'evoke',
  'wear',
  'wield',
  'put on',
  'take off',
  'remove',
  'unwield',
  'pick up',
];

function primaryAction(actions: readonly ItemAction[]): ItemAction | null {
  for (const verb of PRIMARY_VERBS) {
    const found = actions.find((action) => action[1] === verb);
    if (found) return found;
  }
  return null;
}

const TRAIN_LABEL: Record<Training, string> = { 0: 'Off', 1: 'Train', 2: 'Focus' };

/** Long press (or right click) on an element: `onLong`; otherwise a click is `onTap`. */
function pressable(element: HTMLElement, onTap: () => void, onLong: () => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let long = false;
  let start: { x: number; y: number } | null = null;
  element.addEventListener('pointerdown', (event) => {
    long = false;
    start = { x: event.clientX, y: event.clientY };
    clearTimeout(timer);
    timer = setTimeout(() => {
      long = true;
      onLong();
    }, 480);
  });
  const cancel = () => clearTimeout(timer);
  element.addEventListener('pointermove', (event) => {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancel();
  });
  element.addEventListener('pointerup', cancel);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('pointerleave', cancel);
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (!long) {
      long = true;
      onLong();
    }
  });
  element.addEventListener('click', () => {
    if (long) {
      long = false;
      return;
    }
    onTap();
  });
}

/** A quick slot: something usable in one tap. */
interface QuickSlot {
  id: string;
  label: string;
  image: string;
  tag?: string;
  qty?: string;
  enabled: boolean;
  use(): void;
  info(): void;
}

export class DcssRpg {
  readonly bar: HTMLDivElement;
  readonly #style: HTMLStyleElement;
  readonly #sheet: HTMLDivElement;
  readonly #aim: HTMLDivElement;
  readonly #nav: HTMLDivElement;
  readonly #slots: HTMLDivElement;
  readonly #host: RpgHost;
  #view: RpgView | null = null;
  #open: SheetId | null = null;
  #barSignature = '';
  /** Bag: the category shown and the selected slot. */
  #bagCategory = 'all';
  #bagSelected: number | null = null;
  #groundSelected: number | null = null;
  #magicTab: 'spells' | 'abilities' = 'spells';
  #magicSelected: string | null = null;
  #skillsAll = false;
  #skillTarget: { id: number; value: number } | null = null;
  #onChange: () => void;

  constructor(container: HTMLElement, host: RpgHost, onChange: () => void) {
    this.#host = host;
    this.#onChange = onChange;
    this.#style = document.createElement('style');
    this.#style.textContent = STYLE;
    this.#nav = h('div', { class: 'rpg-nav' });
    this.#slots = h('div', { class: 'rpg-slots', role: 'toolbar', 'aria-label': 'Quick slots' });
    this.bar = h('div', { class: 'rpg-bar', 'data-testid': 'rpg-bar' }, [this.#nav, this.#slots]);
    this.#sheet = h('div', { class: 'rpg-sheet', role: 'dialog', 'aria-modal': 'true', hidden: true });
    this.#aim = h('div', { class: 'rpg-aim', role: 'status', hidden: true });
    container.append(this.#style, this.#aim, this.#sheet, this.bar);
    this.listenForKeys(window);
  }

  #keyTargets: Window[] = [];

  /** Escape closes an open panel before the game sees it (page or game frame focus). */
  readonly #onKey = (event: KeyboardEvent): void => {
    if (!this.#open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.close();
  };

  listenForKeys(target: Window | null | undefined): void {
    if (!target || this.#keyTargets.includes(target)) return;
    target.addEventListener('keydown', this.#onKey, true);
    this.#keyTargets.push(target);
  }

  destroy(): void {
    for (const target of this.#keyTargets.splice(0)) {
      try {
        target.removeEventListener('keydown', this.#onKey, true);
      } catch {
        // The game frame may already be gone.
      }
    }
    this.#style.remove();
    this.bar.remove();
    this.#sheet.remove();
    this.#aim.remove();
  }

  get height(): number {
    return this.bar.hidden ? 0 : this.bar.getBoundingClientRect().height;
  }

  get openSheet(): SheetId | null {
    return this.#open;
  }

  /** Places the bar `bottom` px above the mount's bottom; panels fill from `top` to the bar. */
  place(top: number, bottom: number): void {
    this.bar.style.bottom = `${bottom}px`;
    const barHeight = this.bar.hidden ? 0 : 58;
    this.#sheet.style.top = `${top}px`;
    this.#sheet.style.bottom = `${bottom + barHeight}px`;
    this.#aim.style.top = `${top + 8}px`;
  }

  update(view: RpgView): void {
    this.#view = view;
    const playing = !!view.player.hp_max && view.context !== 'launcher' && view.context !== 'game-over';
    this.bar.hidden = !playing;
    // Panels need the game waiting for a command: close them when it is not.
    if (this.#open && (!playing || (view.context !== 'map' && view.context !== 'busy'))) this.close(false);
    this.#renderBar(view);
    this.#renderAim(view);
    if (this.#open) this.#renderSheet();
  }

  toggle(sheet: SheetId): void {
    if (this.#open === sheet) this.close();
    else this.openPanel(sheet);
  }

  openPanel(sheet: SheetId): void {
    if (this.#view?.context !== 'map') return;
    this.#host.haptic();
    this.#open = sheet;
    this.#bagSelected = null;
    this.#groundSelected = null;
    this.#magicSelected = null;
    this.#skillTarget = null;
    this.#sheet.hidden = false;
    this.#renderSheet();
    this.#barSignature = '';
    if (this.#view) this.#renderBar(this.#view);
    this.#onChange();
  }

  close(notify = true): void {
    if (!this.#open) return;
    this.#open = null;
    this.#sheet.hidden = true;
    this.#sheet.replaceChildren();
    this.#barSignature = '';
    if (this.#view) this.#renderBar(this.#view);
    if (notify) this.#onChange();
  }

  /** The player's own cell was tapped: show what is here. */
  selfTap(): void {
    if ((this.#view?.ui.floor.length ?? 0) > 0) this.openPanel('ground');
  }

  // ---------------------------------------------------------------- bar

  #renderBar(view: RpgView): void {
    const slots = this.#quickSlots(view);
    const signature = JSON.stringify([
      this.#open,
      view.ui.floor.length,
      view.items.length,
      slots.map((slot) => [slot.id, slot.label, slot.image.length, slot.tag, slot.qty, slot.enabled]),
    ]);
    if (signature === this.#barSignature) return;
    this.#barSignature = signature;

    const nav = (id: SheetId, label: string, badge?: number, attention = false) => {
      const button = h(
        'button',
        {
          type: 'button',
          class: 'rpg-btn',
          'aria-pressed': String(this.#open === id),
          'aria-label': label,
          'data-sheet': id,
          'data-attention': attention ? 'true' : undefined,
          onClick: () => this.toggle(id),
        },
        [icon(id), h('span', { text: label })],
      );
      if (badge) button.append(h('span', { class: 'rpg-badge', text: String(badge) }));
      return button;
    };
    const floor = view.ui.floor.length;
    this.#nav.replaceChildren(
      ...(floor > 0 ? [nav('ground', 'Here', floor, true)] : []),
      nav('bag', 'Bag'),
      nav('magic', 'Magic'),
      nav('skills', 'Skills'),
      nav('hero', 'Hero'),
    );

    if (slots.length === 0) {
      this.#slots.replaceChildren(
        h('span', { class: 'rpg-empty', text: 'Usable items and spells appear here' }),
      );
      return;
    }
    this.#slots.replaceChildren(
      ...slots.map((slot) => {
        const button = h(
          'button',
          {
            type: 'button',
            class: 'rpg-slot',
            title: slot.label,
            'aria-label': `${slot.label}${slot.qty ? ` (${slot.qty})` : ''}`,
            'data-off': slot.enabled ? undefined : 'true',
            'data-slot': slot.id,
          },
          [
            slot.image
              ? h('img', { src: slot.image, alt: '' })
              : h('span', { class: 'rpg-slot__name', text: slot.label }),
            slot.tag ? h('span', { class: 'rpg-slot__tag', text: slot.tag }) : null,
            slot.qty ? h('span', { class: 'rpg-slot__qty', text: slot.qty }) : null,
          ],
        );
        pressable(
          button,
          () => {
            if (this.#view?.context !== 'map') return;
            this.#host.haptic();
            this.close(false);
            slot.use();
          },
          () => {
            if (this.#view?.context !== 'map') return;
            this.#host.haptic();
            slot.info();
          },
        );
        return button;
      }),
    );
  }

  #quickSlots(view: RpgView): QuickSlot[] {
    const host = this.#host;
    const out: QuickSlot[] = [];
    for (const spell of view.ui.spells) {
      if (!spell.key) continue;
      out.push({
        id: `spell:${spell.name}`,
        label: spell.name,
        image: host.tile([spell.tile], spell.tex),
        tag: `${spell.fail}%`,
        enabled: spell.usable,
        // Z is the engine's own "cast anyway" (no target in reach); aiming
        // still needs a confirming tap, so nothing is spent by accident.
        use: () => void host.menuThen(spell.usable ? 'z' : 'Z', 'spell', [spell.key], true),
        info: () => this.#openMagic('spells', spell.name),
      });
    }
    for (const ability of view.ui.abilities) {
      if (!ability.key || !ability.usable) continue;
      out.push({
        id: `ability:${ability.name}`,
        label: ability.name,
        image: host.tile([ability.tile], ability.tex),
        tag: ability.fail ? `${ability.fail}%` : undefined,
        enabled: ability.usable,
        use: () => void host.menuThen('a', 'ability', [ability.key]),
        info: () => this.#openMagic('abilities', ability.name),
      });
    }
    // Usable items: what upstream's action panel shows, and evocable tools.
    const usable = view.items
      .filter(
        (item) =>
          !item.useless &&
          (item.action_panel_order >= 0 ||
            (view.ui.item_actions[item.slot] ?? []).some((action) => action[1] === 'evoke')),
      )
      .sort(
        (a, b) =>
          (a.action_panel_order < 0 ? 99 : a.action_panel_order) -
          (b.action_panel_order < 0 ? 99 : b.action_panel_order),
      );
    for (const item of usable) {
      const charges =
        item.base_type === ObjectClass.WANDS || item.base_type === ObjectClass.MISCELLANY
          ? undefined
          : item.quantity > 1
            ? String(item.quantity)
            : undefined;
      out.push({
        id: `item:${item.slot}`,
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
        info: () => {
          this.#bagCategory = 'all';
          this.openPanel('bag');
          this.#bagSelected = item.slot;
          this.#renderSheet();
        },
      });
    }
    return out;
  }

  #renderAim(view: RpgView): void {
    const context = view.context;
    if (context !== 'aim' && context !== 'look') {
      this.#aim.hidden = true;
      return;
    }
    this.#aim.hidden = false;
    const prompt = view.aimPrompt.replace(/\s*\(.*\)\s*$/, '');
    this.#aim.replaceChildren(
      h('span', {}, [
        h('b', { text: context === 'aim' ? (prompt ? prompt : 'Choose a target') : 'Looking around' }),
        ' — ',
        context === 'aim'
          ? 'tap a cell to preview, tap it again or press Fire to confirm. Cancel backs out.'
          : 'tap a cell to see what is there; tap it again for details.',
      ]),
    );
  }

  // ---------------------------------------------------------------- sheets

  #openMagic(tab: 'spells' | 'abilities', name: string): void {
    this.openPanel('magic');
    this.#magicTab = tab;
    this.#magicSelected = name;
    this.#renderSheet();
  }

  #renderSheet(): void {
    const view = this.#view;
    if (!view || !this.#open) return;
    const body = h('div', { class: 'rpg-sheet__inner' });
    let title = '';
    let sub = '';
    switch (this.#open) {
      case 'bag':
        title = 'Bag';
        sub = `${view.items.length}/52`;
        this.#renderBag(body, view);
        break;
      case 'ground':
        title = 'Here';
        sub = `${view.ui.floor.length} item${view.ui.floor.length === 1 ? '' : 's'}`;
        this.#renderGround(body, view);
        break;
      case 'magic':
        title = 'Magic';
        this.#renderMagic(body, view);
        break;
      case 'skills':
        title = 'Skills';
        this.#renderSkills(body, view);
        break;
      case 'hero':
        title = view.player.name || 'Hero';
        sub = view.player.title ?? '';
        this.#renderHero(body, view);
        break;
    }
    const scroller = this.#sheet.querySelector('.rpg-sheet__body');
    const scroll = scroller?.scrollTop ?? 0;
    const newBody = h('div', { class: 'rpg-sheet__body' }, [body]);
    this.#sheet.replaceChildren(
      h('div', { class: 'rpg-sheet__head' }, [
        h('h2', { class: 'rpg-sheet__title' }, [
          title,
          sub ? h('span', { class: 'rpg-sheet__sub', text: sub }) : null,
        ]),
        h('button', {
          type: 'button',
          class: 'rpg-close',
          'aria-label': 'Close',
          text: '✕',
          onClick: () => this.close(),
        }),
      ]),
      newBody,
    );
    this.#sheet.setAttribute('aria-label', title);
    this.#sheet.dataset.sheet = this.#open;
    newBody.scrollTop = scroll;
  }

  /** Runs a game action from a panel: the panel closes so the game's answer is seen. */
  #act(run: () => void): void {
    this.#host.haptic();
    this.close();
    run();
  }

  #actionButtons(
    actions: readonly ItemAction[],
    run: (key: string) => void,
    describe: () => void,
  ): HTMLElement {
    const primary = primaryAction(actions);
    const ordered = [...actions].sort((a, b) => (a === primary ? -1 : b === primary ? 1 : 0));
    return h('div', { class: 'rpg-actions' }, [
      ...ordered.map((action) =>
        h('button', {
          type: 'button',
          class: 'rpg-action',
          'data-primary': action === primary ? 'true' : undefined,
          'data-danger': action[1] === 'drop' ? 'true' : undefined,
          'data-action': action[1],
          text: capitalise(action[1]),
          onClick: () => this.#act(() => run(action[0])),
        }),
      ),
      h('button', {
        type: 'button',
        class: 'rpg-action',
        'data-action': 'describe',
        text: 'Details',
        onClick: () => this.#act(describe),
      }),
    ]);
  }

  #renderBag(body: HTMLElement, view: RpgView): void {
    const host = this.#host;
    const equipped = new Set(view.ui.equipped);
    const counts = new Map<string, number>();
    for (const item of view.items)
      counts.set(categoryOf(item.base_type), (counts.get(categoryOf(item.base_type)) ?? 0) + 1);
    const chips = BAG_CATEGORIES.filter((category) => category.id === 'all' || counts.get(category.id)).map(
      (category) =>
        h('button', {
          type: 'button',
          class: 'rpg-chip',
          'aria-pressed': String(this.#bagCategory === category.id),
          'data-category': category.id,
          text: `${category.label}${category.id === 'all' ? '' : ` ${counts.get(category.id)}`}`,
          onClick: () => {
            this.#bagCategory = category.id;
            this.#bagSelected = null;
            this.#renderSheet();
          },
        }),
    );
    if (!chips.some((chip) => chip.getAttribute('aria-pressed') === 'true')) this.#bagCategory = 'all';
    body.append(h('div', { class: 'rpg-chips', role: 'tablist' }, chips));

    const shown = view.items.filter(
      (item) => this.#bagCategory === 'all' || categoryOf(item.base_type) === this.#bagCategory,
    );
    if (shown.length === 0) body.append(h('p', { class: 'rpg-note', text: 'Nothing here.' }));
    const list = h('ul', { class: 'rpg-list' });
    for (const item of shown) {
      const worn = equipped.has(item.slot);
      list.append(
        h('li', {}, [
          h(
            'button',
            {
              type: 'button',
              class: 'rpg-row',
              'aria-selected': String(this.#bagSelected === item.slot),
              'data-off': item.useless ? 'true' : undefined,
              'data-item': item.letter,
              onClick: () => {
                this.#bagSelected = this.#bagSelected === item.slot ? null : item.slot;
                this.#renderSheet();
              },
            },
            [
              h('span', { class: 'rpg-letter', text: item.letter }),
              h('img', { src: host.tile(item.tile, Texture.MAIN), alt: '' }),
              h('span', { class: 'rpg-row__main' }, [
                h('span', { class: 'rpg-row__name', text: stripArticle(item.name) }),
                item.inscription
                  ? h('span', { class: 'rpg-row__meta', text: `{${item.inscription}}` })
                  : null,
              ]),
              worn ? h('span', { class: 'rpg-tag', text: 'equipped' }) : null,
            ],
          ),
        ]),
      );
    }
    body.append(list);

    const selected = view.items.find((item) => item.slot === this.#bagSelected);
    if (selected) {
      const actions = view.ui.item_actions[selected.slot] ?? [];
      body.append(
        h('div', { class: 'rpg-card', 'data-testid': 'item-card' }, [
          h('div', { class: 'rpg-card__head' }, [
            h('img', { src: host.tile(selected.tile, Texture.MAIN), alt: '' }),
            h('div', {}, [
              h('div', { class: 'rpg-card__name', text: stripArticle(selected.name) }),
              h('div', {
                class: 'rpg-row__meta',
                text: `${equipped.has(selected.slot) ? 'Equipped · ' : ''}${selected.useless ? 'Of no use to you · ' : ''}slot ${selected.letter}`,
              }),
            ]),
          ]),
          this.#actionButtons(
            actions,
            (key) => host.send('ra_item', { slot: selected.slot, key }),
            () => host.send('ra_item', { slot: selected.slot, key: '?' }),
          ),
        ]),
      );
    }
  }

  #renderGround(body: HTMLElement, view: RpgView): void {
    const host = this.#host;
    const floor = view.ui.floor;
    if (floor.length === 0) {
      body.append(h('p', { class: 'rpg-note', text: 'There is nothing here.' }));
      return;
    }
    if (floor.length > 1) {
      body.append(
        h('div', { class: 'rpg-toolbar' }, [
          h('button', {
            type: 'button',
            class: 'rpg-action',
            'data-primary': 'true',
            'data-action': 'pickup-all',
            text: 'Pick up all',
            onClick: () => this.#act(() => void host.menuThen('g', 'pickup', [',', 'Enter'])),
          }),
          h('span', {
            class: 'rpg-note',
            text: 'Picking up takes a turn. Choose items one at a time below.',
          }),
        ]),
      );
    }
    const list = h('ul', { class: 'rpg-list' });
    floor.forEach((item: FloorItem, index: number) => {
      list.append(
        h('li', {}, [
          h(
            'button',
            {
              type: 'button',
              class: 'rpg-row',
              'aria-selected': String(this.#groundSelected === index),
              'data-off': item.useless ? 'true' : undefined,
              'data-floor': String(index),
              onClick: () => {
                this.#groundSelected = this.#groundSelected === index ? null : index;
                this.#renderSheet();
              },
            },
            [
              h('img', { src: host.tile(item.tile, Texture.MAIN), alt: '' }),
              h('span', { class: 'rpg-row__main' }, [
                h('span', { class: 'rpg-row__name', text: stripArticle(item.name) }),
                item.useless ? h('span', { class: 'rpg-row__meta', text: 'Of no use to you' }) : null,
              ]),
            ],
          ),
        ]),
      );
    });
    body.append(list);
    const selected = this.#groundSelected !== null ? floor[this.#groundSelected] : undefined;
    if (selected && this.#groundSelected !== null) {
      const index = this.#groundSelected;
      body.append(
        h('div', { class: 'rpg-card', 'data-testid': 'item-card' }, [
          h('div', { class: 'rpg-card__head' }, [
            h('img', { src: host.tile(selected.tile, Texture.MAIN), alt: '' }),
            h('div', { class: 'rpg-card__name', text: stripArticle(selected.name) }),
          ]),
          this.#actionButtons(
            selected.actions,
            (key) => host.send('ra_item', { floor: index, key }),
            () => host.send('ra_item', { floor: index, key: '?' }),
          ),
        ]),
      );
    }
  }

  #renderMagic(body: HTMLElement, view: RpgView): void {
    const host = this.#host;
    const tab = (id: 'spells' | 'abilities', label: string) =>
      h('button', {
        type: 'button',
        class: 'rpg-chip',
        'aria-pressed': String(this.#magicTab === id),
        'data-tab': id,
        text: label,
        onClick: () => {
          this.#magicTab = id;
          this.#magicSelected = null;
          this.#renderSheet();
        },
      });
    body.append(
      h('div', { class: 'rpg-chips' }, [
        tab('spells', `Spells ${view.ui.spells.length}`),
        tab('abilities', `Abilities ${view.ui.abilities.length}`),
      ]),
    );
    const mp = view.player.mp_max ? `MP ${view.player.mp ?? 0}/${view.player.mp_max}` : '';

    if (this.#magicTab === 'spells') {
      body.append(
        h('div', { class: 'rpg-toolbar' }, [
          mp ? h('span', { class: 'rpg-note', text: mp }) : null,
          h('button', {
            type: 'button',
            class: 'rpg-action',
            'data-action': 'memorise',
            text: 'Learn spells',
            onClick: () => this.#act(() => host.keys(['M'])),
          }),
        ]),
      );
      if (view.ui.spells.length === 0)
        body.append(
          h('p', { class: 'rpg-note', text: 'You know no spells. Spellbooks you find can teach you some.' }),
        );
      const list = h('ul', { class: 'rpg-list' });
      for (const spell of view.ui.spells) list.append(h('li', {}, [this.#spellRow(spell)]));
      body.append(list);
      const selected = view.ui.spells.find((spell) => spell.name === this.#magicSelected);
      if (selected) {
        body.append(
          h('div', { class: 'rpg-card', 'data-testid': 'spell-card' }, [
            h('div', { class: 'rpg-card__head' }, [
              h('img', { src: host.tile([selected.tile], selected.tex), alt: '' }),
              h('div', {}, [
                h('div', { class: 'rpg-card__name', text: selected.name }),
                h('div', {
                  class: 'rpg-row__meta',
                  text: `${selected.schools} · level ${selected.level} · ${selected.mp} MP · fail ${selected.fail}% · power ${selected.power}%${selected.range > 0 ? ` · range ${selected.range}` : ''}`,
                }),
                selected.usable
                  ? null
                  : h('div', {
                      class: 'rpg-row__meta',
                      text: 'Not useful right now (no target in reach, or not enough magic).',
                    }),
              ]),
            ]),
            h('div', { class: 'rpg-actions' }, [
              h('button', {
                type: 'button',
                class: 'rpg-action',
                'data-primary': 'true',
                'data-action': 'cast',
                text: selected.usable ? 'Cast' : 'Cast anyway',
                onClick: () =>
                  this.#act(
                    () => void host.menuThen(selected.usable ? 'z' : 'Z', 'spell', [selected.key], true),
                  ),
              }),
              h('button', {
                type: 'button',
                class: 'rpg-action',
                'data-action': 'describe',
                text: 'Details',
                onClick: () => this.#act(() => void host.menuThen('I', 'spell', [selected.key])),
              }),
            ]),
          ]),
        );
      }
      return;
    }

    if (view.ui.abilities.length === 0) body.append(h('p', { class: 'rpg-note', text: 'No abilities yet.' }));
    const groups: [string, AbilityInfo[]][] = [
      ['Your abilities', view.ui.abilities.filter((ability) => !ability.god)],
      ['Invocations', view.ui.abilities.filter((ability) => ability.god)],
    ];
    for (const [label, abilities] of groups) {
      if (!abilities.length) continue;
      body.append(h('div', { class: 'rpg-section', text: label }));
      const list = h('ul', { class: 'rpg-list' });
      for (const ability of abilities) list.append(h('li', {}, [this.#abilityRow(ability)]));
      body.append(list);
    }
    const selected = view.ui.abilities.find((ability) => ability.name === this.#magicSelected);
    if (selected) {
      body.append(
        h('div', { class: 'rpg-card', 'data-testid': 'ability-card' }, [
          h('div', { class: 'rpg-card__head' }, [
            h('img', { src: host.tile([selected.tile], selected.tex), alt: '' }),
            h('div', {}, [
              h('div', { class: 'rpg-card__name', text: selected.name }),
              h('div', { class: 'rpg-row__meta', text: `Cost: ${selected.cost} · fail ${selected.fail}%` }),
            ]),
          ]),
          h('div', { class: 'rpg-actions' }, [
            h('button', {
              type: 'button',
              class: 'rpg-action',
              'data-primary': 'true',
              'data-action': 'use',
              disabled: !selected.usable || !selected.key,
              text: 'Use',
              onClick: () => this.#act(() => void host.menuThen('a', 'ability', [selected.key])),
            }),
            h('button', {
              type: 'button',
              class: 'rpg-action',
              'data-action': 'describe',
              disabled: !selected.key,
              text: 'Details',
              onClick: () => this.#act(() => void host.menuThen('a', 'ability', ['!', selected.key])),
            }),
          ]),
        ]),
      );
    }
  }

  #spellRow(spell: SpellInfo): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'rpg-row',
        'aria-selected': String(this.#magicSelected === spell.name),
        'data-off': spell.usable ? undefined : 'true',
        'data-spell': spell.key,
        onClick: () => {
          this.#magicSelected = this.#magicSelected === spell.name ? null : spell.name;
          this.#renderSheet();
        },
      },
      [
        h('span', { class: 'rpg-letter', text: spell.key }),
        h('img', { src: this.#host.tile([spell.tile], spell.tex), alt: '' }),
        h('span', { class: 'rpg-row__main' }, [
          h('span', { class: 'rpg-row__name', text: spell.name }),
          h('span', { class: 'rpg-row__meta', text: `${spell.schools} · L${spell.level} · ${spell.mp} MP` }),
        ]),
        h('span', { class: 'rpg-tag', text: `${spell.fail}%` }),
      ],
    );
  }

  #abilityRow(ability: AbilityInfo): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'rpg-row',
        'aria-selected': String(this.#magicSelected === ability.name),
        'data-off': ability.usable ? undefined : 'true',
        'data-ability': ability.key,
        onClick: () => {
          this.#magicSelected = this.#magicSelected === ability.name ? null : ability.name;
          this.#renderSheet();
        },
      },
      [
        h('span', { class: 'rpg-letter', text: ability.key }),
        h('img', { src: this.#host.tile([ability.tile], ability.tex), alt: '' }),
        h('span', { class: 'rpg-row__main' }, [
          h('span', { class: 'rpg-row__name', text: ability.name }),
          h('span', { class: 'rpg-row__meta', text: ability.cost }),
        ]),
        ability.fail ? h('span', { class: 'rpg-tag', text: `${ability.fail}%` }) : null,
      ],
    );
  }

  #renderSkills(body: HTMLElement, view: RpgView): void {
    const host = this.#host;
    const auto = view.ui.auto_training;
    const mode = (value: boolean, label: string) =>
      h('button', {
        type: 'button',
        'aria-pressed': String(auto === value),
        'data-mode': value ? 'auto' : 'manual',
        text: label,
        onClick: () => {
          if (auto !== value) host.send('ra_skill', { auto: value });
        },
      });
    const fixed = view.ui.fixed_training;
    if (fixed) {
      body.append(
        h('p', {
          class: 'rpg-note',
          text: 'Your kind trains every skill at once: experience is shared out evenly and cannot be steered.',
        }),
      );
    } else {
      body.append(
        h('div', { class: 'rpg-toolbar' }, [
          h('div', { class: 'rpg-seg', role: 'group', 'aria-label': 'Training mode' }, [
            mode(true, 'Automatic'),
            mode(false, 'Manual'),
          ]),
          h('button', {
            type: 'button',
            class: 'rpg-chip',
            'aria-pressed': String(this.#skillsAll),
            text: 'Show all',
            onClick: () => {
              this.#skillsAll = !this.#skillsAll;
              this.#renderSheet();
            },
          }),
        ]),
        h('p', {
          class: 'rpg-note',
          text: auto
            ? 'Automatic: skills you use train by themselves. Tap Train / Focus / Off to steer them. Changes take no time.'
            : 'Manual: only skills set to Train or Focus improve. Focus trains twice as fast. Changes take no time.',
        }),
      );
    }
    // The game's own "useful" rule (skill-menu.cc _show_skill): trainable and
    // seen or being trained, or already learnt.
    const trainable = (skill: SkillInfo): boolean => skill.can || view.ui.fixed_training;
    const skills = view.ui.skills.filter(
      (skill) =>
        this.#skillsAll || skill.level > 0 || (trainable(skill) && (skill.shown || skill.percent > 0)),
    );
    const list = h('ul', { class: 'rpg-list' });
    for (const skill of skills) {
      list.append(h('li', {}, [this.#skillRow(skill)]));
      if (this.#skillTarget?.id === skill.id) list.append(h('li', {}, [this.#targetStepper(skill)]));
    }
    body.append(list);
    body.append(
      h('div', { class: 'rpg-actions', style: 'margin-top:10px' }, [
        h('button', {
          type: 'button',
          class: 'rpg-action',
          'data-action': 'skill-screen',
          text: 'Full skill screen',
          onClick: () => this.#act(() => host.keys(['m'])),
        }),
      ]),
    );
  }

  #skillRow(skill: SkillInfo): HTMLElement {
    const host = this.#host;
    const next = ((skill.train + 1) % 3) as Training;
    const level =
      skill.effective !== skill.level
        ? `${tenths(skill.effective)} (${tenths(skill.level)})`
        : tenths(skill.level);
    const fixed = this.#view?.ui.fixed_training ?? false;
    const row = h(
      'div',
      {
        class: 'rpg-row',
        'data-off': skill.can ? undefined : 'true',
        'data-skill': skill.name,
        style: 'cursor:default',
      },
      [
        h('img', { src: host.tile([skill.tile], skill.tex), alt: '' }),
        h('span', { class: 'rpg-row__main' }, [
          h('span', { class: 'rpg-row__name' }, [skill.name, ' ', h('b', { text: level })]),
          h('span', {
            class: 'rpg-row__meta',
            text: `Apt ${aptitude(skill.apt)}${skill.percent ? ` · ${skill.percent}% of XP` : ''}${skill.target ? ` · target ${tenths(skill.target)}` : ''}${skill.manual ? ' · manual' : ''}`,
          }),
          h('span', { class: 'rpg-progress', style: `--v:${skill.progress / 100}` }, [h('i')]),
        ]),
        fixed
          ? null
          : h('button', {
              type: 'button',
              class: 'rpg-target',
              'data-set': skill.target ? 'true' : undefined,
              'aria-label': `Training target for ${skill.name}`,
              text: skill.target ? `🎯${Math.round(skill.target / 10)}` : '🎯',
              onClick: () => {
                this.#skillTarget =
                  this.#skillTarget?.id === skill.id
                    ? null
                    : {
                        id: skill.id,
                        value: skill.target || Math.min(270, (Math.floor(skill.level / 10) + 1) * 10),
                      };
                this.#renderSheet();
              },
            }),
        fixed
          ? null
          : h('button', {
              type: 'button',
              class: 'rpg-train',
              'data-train': String(skill.train),
              disabled: !skill.can,
              'aria-label': `${skill.name}: ${TRAIN_LABEL[skill.train]}. Tap for ${TRAIN_LABEL[next]}`,
              text: TRAIN_LABEL[skill.train],
              onClick: () => {
                host.haptic();
                host.send('ra_skill', { skill: skill.id, train: next });
              },
            }),
      ],
    );
    return row;
  }

  #targetStepper(skill: SkillInfo): HTMLElement {
    const host = this.#host;
    const state = this.#skillTarget!;
    const step = (delta: number) => {
      state.value = Math.max(10, Math.min(270, state.value + delta));
      this.#renderSheet();
    };
    return h('div', { class: 'rpg-stepper' }, [
      h('button', {
        type: 'button',
        class: 'rpg-action',
        text: '−',
        'aria-label': 'Lower target',
        onClick: () => step(-10),
      }),
      h('output', { text: tenths(state.value) }),
      h('button', {
        type: 'button',
        class: 'rpg-action',
        text: '+',
        'aria-label': 'Raise target',
        onClick: () => step(10),
      }),
      h('button', {
        type: 'button',
        class: 'rpg-action',
        'data-primary': 'true',
        text: 'Set',
        onClick: () => {
          host.send('ra_skill', { skill: skill.id, target: state.value });
          this.#skillTarget = null;
        },
      }),
      skill.target
        ? h('button', {
            type: 'button',
            class: 'rpg-action',
            text: 'Clear',
            onClick: () => {
              host.send('ra_skill', { skill: skill.id, target: 0 });
              this.#skillTarget = null;
            },
          })
        : null,
    ]);
  }

  #renderHero(body: HTMLElement, view: RpgView): void {
    const host = this.#host;
    const p = view.player as Partial<PlayerState> & Record<string, unknown>;
    const num = (value: unknown) => (typeof value === 'number' ? value : 0);
    const stat = (label: string, value: string, note?: string) =>
      h('div', { class: 'rpg-stat' }, [
        h('b', { text: value }),
        h('span', { text: note ? `${label} · ${note}` : label }),
      ]);
    const place = p.place ? `${p.place}${p.depth ? `:${p.depth}` : ''}` : '';
    body.append(
      h('p', {
        class: 'rpg-note',
        text: [p.species, p.god ? `of ${p.god}` : '', place ? `· ${place}` : ''].filter(Boolean).join(' '),
      }),
      h('div', { class: 'rpg-grid' }, [
        stat('Health', `${num(p.hp)}/${num(p.hp_max)}`),
        stat('Magic', `${num(p.mp)}/${num(p.mp_max)}`),
        stat('Level', String(num(p.xl)), `${num(p.progress)}% to next`),
        stat('Armour', String(num(p.ac))),
        stat('Evasion', String(num(p.ev))),
        stat('Shield', String(num(p.sh))),
        stat('Strength', String(num(p.str))),
        stat('Intelligence', String(num(p.int))),
        stat('Dexterity', String(num(p.dex))),
        stat('Gold', String(num(p.gold))),
        stat('Turns', String(num(p.turn))),
      ]),
    );
    const statuses = (p.status ?? []).filter((status) => status.light || status.text);
    if (statuses.length) {
      body.append(h('div', { class: 'rpg-section', text: 'Status' }));
      for (const status of statuses as (PlayerState['status'][number] & { desc?: string })[]) {
        body.append(
          h('div', { class: 'rpg-status' }, [
            h('b', {
              text: status.light || status.text,
              style: status.col !== undefined ? `color:${PALETTE[status.col] ?? 'inherit'}` : undefined,
            }),
            h('span', { class: 'rpg-row__meta', text: status.desc ?? status.text ?? '' }),
          ]),
        );
      }
    }
    const lines = (title: string, rows: { title: string; text: string }[]): void => {
      if (!rows.length) return;
      body.append(h('div', { class: 'rpg-section', text: title }));
      for (const row of rows) {
        body.append(
          h('div', { class: 'rpg-status' }, [
            h('b', { text: row.title }),
            h('span', { class: 'rpg-row__meta', text: row.text }),
          ]),
        );
      }
    };
    lines('Where you are', view.ui.district);
    if (view.ui.unopened_boxes > 0) {
      body.append(
        h('p', {
          class: 'rpg-note',
          text: `${view.ui.unopened_boxes} reward box${view.ui.unopened_boxes === 1 ? '' : 'es'} to open in a safe room.`,
        }),
      );
    }
    lines('Crafting', view.ui.crafting);
    const achievements = view.ui.achievements;
    body.append(
      h('div', {
        class: 'rpg-section',
        text: achievements.length ? `System achievements (${achievements.length})` : 'System achievements',
      }),
    );
    if (!achievements.length) {
      body.append(h('p', { class: 'rpg-note', text: 'None yet. The System is watching.' }));
    }
    for (const ach of [...achievements].reverse()) {
      body.append(
        h('div', { class: 'rpg-status rpg-achievement' }, [
          h('b', { text: ach.title, style: 'color:#f2d16b' }),
          h('span', { class: 'rpg-row__meta', text: ach.text }),
        ]),
      );
    }
    body.append(
      h('div', { class: 'rpg-section', text: 'More' }),
      h('div', { class: 'rpg-actions' }, [
        h('button', {
          type: 'button',
          class: 'rpg-action',
          text: 'Character sheet',
          onClick: () => this.#act(() => host.keys(['%'])),
        }),
        h('button', {
          type: 'button',
          class: 'rpg-action',
          text: 'Traits & mutations',
          onClick: () => this.#act(() => host.keys(['A'])),
        }),
        h('button', {
          type: 'button',
          class: 'rpg-action',
          text: 'Religion',
          onClick: () => this.#act(() => host.keys(['^'])),
        }),
        h('button', {
          type: 'button',
          class: 'rpg-action',
          text: 'Dungeon overview',
          onClick: () => this.#act(() => host.keys(['Ctrl+o'])),
        }),
        h('button', {
          type: 'button',
          class: 'rpg-action',
          text: 'Message history',
          onClick: () => this.#act(() => host.keys(['Ctrl+p'])),
        }),
      ]),
    );
  }
}
