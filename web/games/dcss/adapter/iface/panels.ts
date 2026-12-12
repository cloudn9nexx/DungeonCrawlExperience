// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The crawler's dedicated panels: Bag (equipment, categories, item
 * inspection and comparison), Here (items underfoot), Hero (the character
 * sheet), Skills, Powers (spells and abilities), Map (districts, and the
 * tactical minimap), Feats (achievements), Comms (what has been said) and
 * More. Panels are views: opening, browsing and closing them sends nothing
 * to the game, so no game time passes. Their buttons send the game's own
 * commands (description actions "ra_item", training "ra_skill", keys).
 */
import { capitalise, h, icon } from './dom.ts';
import { districtLegend, districtMap, linkKindName } from './districtmap.ts';
import type { FeedEntry } from './feed.ts';
import { PALETTE } from '../messages.ts';
import type { DcssContext } from '../input.ts';
import type { MapContext, PlayerState } from '../state.ts';
import {
  ATTRIBUTES,
  BAG_CATEGORIES,
  EquipSlot,
  ObjectClass,
  Texture,
  aptitude,
  categoryOf,
  rarityOf,
  stripArticle,
  tenths,
  type AbilityInfo,
  type InvItem,
  type ItemAction,
  type ItemDescription,
  type SkillInfo,
  type SpellInfo,
  type Training,
  type UiData,
} from '../ui-data.ts';

export type PanelId = 'bag' | 'ground' | 'hero' | 'skills' | 'powers' | 'map' | 'feats' | 'comms' | 'more';

export const PANELS: readonly { id: PanelId; label: string; icon: string; key?: string }[] = [
  { id: 'bag', label: 'Bag', icon: 'bag', key: 'i' },
  { id: 'hero', label: 'Hero', icon: 'hero', key: '%' },
  { id: 'skills', label: 'Skills', icon: 'skills', key: 'm' },
  { id: 'powers', label: 'Powers', icon: 'powers', key: 'I' },
  { id: 'map', label: 'Map', icon: 'map', key: 'F9' },
  { id: 'feats', label: 'Feats', icon: 'feats', key: 'F10' },
  { id: 'comms', label: 'Comms', icon: 'comms', key: '^P' },
  { id: 'ground', label: 'Here', icon: 'ground' },
  { id: 'more', label: 'More', icon: 'more' },
];

/** A visible creature, as the client host reads its map (host.js map_context_reader). */
export interface SeenMonster {
  x: number;
  y: number;
  name: string;
  att: number;
  threat: number;
  d: number;
}

export interface PanelView {
  context: DcssContext | null;
  ui: UiData;
  items: InvItem[];
  player: Partial<PlayerState>;
  map: MapContext & { monsters?: SeenMonster[] };
  feed: readonly FeedEntry[];
  motion: 'full' | 'reduced' | 'off';
}

export interface PanelHost {
  send(msg: string, data: Record<string, unknown>): void;
  keys(keys: readonly string[]): void;
  menuThen(first: string, tag: string, then: readonly string[], prompt?: boolean): Promise<boolean>;
  tile(tiles: readonly number[], tex: number): string;
  /** The item's engine description (cached; asked for when missing). */
  itemDescription(request: { slot: number } | { floor: number }, name: string): ItemDescription | null;
  portrait(): string;
  minimap(): HTMLCanvasElement | null;
  /** Choose a quick slot for this thing (spell/ability/item key). */
  pin(key: string, label: string): void;
  /** Shell commands (palette, keyboard, fullscreen, leave). */
  shell(command: string): void;
  setMotion(motion: 'full' | 'reduced' | 'off'): void;
  /** A panel action that hands control back to the game (the panel closes). */
  close(): void;
}

/** Verbs that are an item's main use, in priority order. */
const PRIMARY_VERBS = ['quaff', 'read', 'evoke', 'wear', 'wield', 'put on', 'take off', 'remove', 'unwield', 'pick up'];

function primaryAction(actions: readonly ItemAction[]): ItemAction | null {
  for (const verb of PRIMARY_VERBS) {
    const found = actions.find((action) => action[1] === verb);
    if (found) return found;
  }
  return null;
}

const TRAIN_LABEL: Record<Training, string> = { 0: 'Off', 1: 'Train', 2: 'Focus' };

const EQUIP_GRID: { slot: number; label: string; nth?: number }[] = [
  { slot: EquipSlot.WEAPON, label: 'Weapon' },
  { slot: EquipSlot.OFFHAND, label: 'Off-hand' },
  { slot: EquipSlot.BODY, label: 'Body' },
  { slot: EquipSlot.HELMET, label: 'Head' },
  { slot: EquipSlot.CLOAK, label: 'Cloak' },
  { slot: EquipSlot.GLOVES, label: 'Hands' },
  { slot: EquipSlot.BOOTS, label: 'Feet' },
  { slot: EquipSlot.AMULET, label: 'Amulet' },
  { slot: EquipSlot.RING, label: 'Ring', nth: 0 },
  { slot: EquipSlot.RING, label: 'Ring', nth: 1 },
  { slot: EquipSlot.GIZMO, label: 'Gizmo' },
];

/** Stats where less is better (comparisons). */
const LOWER_IS_BETTER = /delay|penalty/i;

/** The quick slot key for an item (by kind, so a restocked potion keeps its slot). */
export const itemKey = (item: InvItem) => `item:${item.base_type}:${item.sub_type}`;

const mpColour = 'var(--mana)';

export class Panels {
  readonly element: HTMLDivElement;
  #host: PanelHost;
  #view: PanelView | null = null;
  #open: PanelId | null = null;
  #bagCategory = 'all';
  #bagSelected: number | null = null;
  #groundSelected: number | null = null;
  #powersTab: 'spells' | 'abilities' = 'spells';
  #powersSelected: string | null = null;
  #skillsAll = false;
  #skillTarget: { id: number; value: number } | null = null;
  #commsFilter: 'all' | 'sys' | 'talk' = 'all';

  constructor(host: PanelHost) {
    this.#host = host;
    this.element = h('div', {
      class: 'wt-panel',
      role: 'dialog',
      'aria-modal': 'false',
      hidden: true,
      'data-testid': 'wt-panel',
    });
  }

  get open(): PanelId | null {
    return this.#open;
  }

  show(id: PanelId, select?: { item?: number; power?: string; tab?: 'spells' | 'abilities' }): void {
    this.#open = id;
    this.#bagSelected = select?.item ?? null;
    if (select?.item !== undefined) this.#bagCategory = 'all';
    this.#groundSelected = null;
    this.#powersSelected = select?.power ?? null;
    if (select?.tab) this.#powersTab = select.tab;
    this.#skillTarget = null;
    this.element.hidden = false;
    this.element.dataset.panel = id;
    this.render(true);
  }

  hide(): void {
    this.#open = null;
    this.element.hidden = true;
    this.element.replaceChildren();
  }

  update(view: PanelView): void {
    this.#view = view;
    if (this.#open) this.render();
  }

  /** Re-renders the open panel, keeping its scroll position. */
  render(top = false): void {
    const view = this.#view;
    const id = this.#open;
    if (!view || !id) return;
    const scroller = this.element.querySelector('.wt-panel__body');
    const scroll = top ? 0 : (scroller?.scrollTop ?? 0);
    const body = h('div', { class: 'wt-panel__body' });
    let title = PANELS.find((panel) => panel.id === id)?.label ?? '';
    let sub = '';
    switch (id) {
      case 'bag':
        sub = `${view.items.length}/52 carried`;
        this.#bag(body, view);
        break;
      case 'ground':
        title = 'Underfoot';
        sub = `${view.ui.floor.length} item${view.ui.floor.length === 1 ? '' : 's'}`;
        this.#ground(body, view);
        break;
      case 'hero':
        title = view.player.name || 'Hero';
        sub = 'Character sheet';
        this.#hero(body, view);
        break;
      case 'skills':
        this.#skills(body, view);
        break;
      case 'powers':
        sub = view.player.mp_max ? `MP ${view.player.mp ?? 0}/${view.player.mp_max}` : '';
        this.#powers(body, view);
        break;
      case 'map':
        title = 'District map';
        sub = view.ui.world.floor ? `Floor ${view.ui.world.floor}` : '';
        this.#map(body, view);
        break;
      case 'feats':
        title = 'Achievements';
        sub = `${view.ui.achievements.length} earned`;
        this.#feats(body, view);
        break;
      case 'comms':
        title = 'Comms';
        sub = 'System, guide and conversations';
        this.#comms(body, view);
        break;
      case 'more':
        this.#more(body, view);
        break;
    }
    this.element.setAttribute('aria-label', title);
    this.element.replaceChildren(
      h('div', { class: 'wt-panel__head' }, [
        h('h2', { class: 'wt-panel__title', text: title }),
        sub ? h('span', { class: 'wt-panel__sub', text: sub }) : null,
        h('span', { style: 'margin-left:auto' }),
        h(
          'button',
          {
            type: 'button',
            class: 'wt-icon-btn',
            'aria-label': 'Close',
            'data-testid': 'wt-panel-close',
            onClick: () => this.#host.close(),
          },
          [icon('close', 18)],
        ),
      ]),
      body,
      h('div', {
        class: 'wt-panel__foot',
        text: 'Browsing takes no game time. Esc closes.',
      }),
    );
    body.scrollTop = scroll;
  }

  /** Runs a game action: the panel closes so the game's answer is seen. */
  #act(run: () => void): void {
    this.#host.close();
    run();
  }

  #button(
    label: string,
    onClick: () => void,
    extra: Record<string, unknown> = {},
  ): HTMLButtonElement {
    return h('button', { type: 'button', class: 'wt-btn', text: label, onClick, ...extra });
  }

  #section(label: string, note?: string): HTMLElement {
    return h('div', { class: 'wt-sec' }, [label, note ? h('small', { text: note }) : null]);
  }

  #itemActions(
    actions: readonly ItemAction[],
    run: (key: string) => void,
    pin: (() => void) | null,
  ): HTMLElement {
    const primary = primaryAction(actions);
    const ordered = [...actions].sort((a, b) => (a === primary ? -1 : b === primary ? 1 : 0));
    return h('div', { class: 'wt-actions-row' }, [
      ...ordered.map((action) =>
        this.#button(capitalise(action[1]), () => this.#act(() => run(action[0])), {
          'data-primary': action === primary ? 'true' : undefined,
          'data-danger': action[1] === 'drop' ? 'true' : undefined,
          'data-action': action[1],
        }),
      ),
      pin ? this.#button('Pin to quick slot', pin, { 'data-action': 'pin' }) : null,
    ]);
  }

  /** The engine's description of an item, with numbers compared to what is worn. */
  #inspection(
    request: { slot: number } | { floor: number },
    name: string,
    tile: number[],
    meta: string,
    actions: HTMLElement,
  ): HTMLElement {
    const desc = this.#host.itemDescription(request, name);
    const rarity = rarityOf(desc?.r);
    const card = h('div', { class: `wt-inspect wt-r-${rarity.tone}`, 'data-testid': 'item-card' }, [
      h('div', { class: 'wt-inspect__head' }, [
        h('img', { src: this.#host.tile(tile, Texture.MAIN), alt: '' }),
        h('div', {}, [
          h('div', { class: 'wt-inspect__name', text: capitalise(stripArticle(name)) }),
          h('div', { class: 'wt-row__meta' }, [
            h('span', { class: 'wt-tag', text: rarity.label }),
            ' ',
            meta,
          ]),
        ]),
      ]),
    ]);
    if (!desc) {
      card.append(h('p', { class: 'wt-note', text: 'Reading the System’s file on this…' }), actions);
      return card;
    }
    if (desc.stats.length) {
      const worn = new Map(desc.vs_stats ?? []);
      const grid = h('div', { class: 'wt-stats', 'data-testid': 'item-stats' });
      for (const [label, value] of desc.stats) {
        let delta: HTMLElement | null = null;
        if (desc.vs_stats && worn.has(label)) {
          const diff = value - (worn.get(label) ?? 0);
          if (diff !== 0) {
            const better = LOWER_IS_BETTER.test(label) ? diff < 0 : diff > 0;
            delta = h('b', {
              class: better ? 'wt-up' : 'wt-down',
              text: `${diff > 0 ? '+' : ''}${diff}`,
            });
          }
        }
        grid.append(
          h('span', { text: capitalise(label) }),
          h('b', { class: 'wt-num', text: String(value) }),
          delta ?? h('span', { text: desc.vs_stats ? '=' : '' }),
        );
      }
      card.append(
        this.#section('Numbers', desc.vs ? `vs ${stripArticle(desc.vs)} (worn)` : undefined),
        grid,
      );
    }
    for (const line of desc.restrict) card.append(h('p', { class: 'wt-restrict', text: `⚠ ${line}` }));
    if (desc.extra) card.append(this.#section('System notes'), h('div', { class: 'wt-desc', text: desc.extra }));
    card.append(this.#section('Description'), h('div', { class: 'wt-desc', text: desc.desc.trim() }));
    card.append(actions);
    return card;
  }

  // ------------------------------------------------------------------ bag

  #bag(body: HTMLElement, view: PanelView): void {
    const host = this.#host;
    const extra = view.ui.inv_extra;
    const bySlot = new Map(view.items.map((item) => [item.slot, item]));
    // Equipment slots.
    const worn = view.items.filter((item) => (extra[item.slot]?.on ?? 0) > 0);
    const grid = h('div', { class: 'wt-equip', 'data-testid': 'wt-equip' });
    const used = new Set<number>();
    for (const cell of EQUIP_GRID) {
      const matches = worn.filter((item) => extra[item.slot]?.on === cell.slot && !used.has(item.slot));
      const item = matches[0];
      if (item) used.add(item.slot);
      if (!item && (cell.slot === EquipSlot.GIZMO || (cell.slot === EquipSlot.RING && cell.nth === 1)))
        continue;
      const rarity = rarityOf(item ? extra[item.slot]?.r : undefined);
      grid.append(
        h(
          'button',
          {
            type: 'button',
            class: `wt-eslot${item ? ` wt-r-${rarity.tone}` : ''}`,
            'data-empty': item ? undefined : 'true',
            'aria-label': item ? `${cell.label}: ${item.name}` : `${cell.label}: empty`,
            onClick: () => {
              if (!item) return;
              this.#bagSelected = item.slot;
              this.#bagCategory = 'all';
              this.render();
            },
          },
          [
            h('span', { text: cell.label }),
            item ? h('img', { src: host.tile(item.tile, Texture.MAIN), alt: '' }) : h('i', { style: 'height:36px' }),
            h('em', { text: item ? stripArticle(item.name) : '—' }),
          ],
        ),
      );
    }
    body.append(this.#section('Equipped'), grid);

    // Categories.
    const counts = new Map<string, number>();
    for (const item of view.items) counts.set(categoryOf(item.base_type), (counts.get(categoryOf(item.base_type)) ?? 0) + 1);
    if (this.#bagCategory !== 'all' && !counts.get(this.#bagCategory)) this.#bagCategory = 'all';
    body.append(
      this.#section('Pack', `${view.items.length}/52 · ${view.player.gold ?? 0} gold`),
      h(
        'div',
        { class: 'wt-chips', role: 'tablist' },
        BAG_CATEGORIES.filter((category) => category.id === 'all' || counts.get(category.id)).map((category) =>
          h('button', {
            type: 'button',
            class: 'wt-chip',
            'aria-pressed': String(this.#bagCategory === category.id),
            'data-category': category.id,
            text: `${category.label}${category.id === 'all' ? ` ${view.items.length}` : ` ${counts.get(category.id)}`}`,
            onClick: () => {
              this.#bagCategory = category.id;
              this.#bagSelected = null;
              this.render();
            },
          }),
        ),
      ),
    );
    const shown = view.items.filter(
      (item) => this.#bagCategory === 'all' || categoryOf(item.base_type) === this.#bagCategory,
    );
    if (!shown.length) body.append(h('p', { class: 'wt-empty', text: 'Nothing here. Travel light, die light.' }));
    const list = h('ul', { class: 'wt-list', 'data-testid': 'wt-bag-list' });
    const selected = this.#bagSelected !== null ? bySlot.get(this.#bagSelected) : undefined;
    for (const item of shown) {
      const x = extra[item.slot];
      const rarity = rarityOf(x?.r);
      const meta: string[] = [];
      if ((x?.on ?? 0) > 0) meta.push('Equipped');
      if (x?.grade !== undefined) meta.push(x.opened ? 'Opened box: items waiting' : 'Open in a safe room');
      if (item.inscription) meta.push(`{${item.inscription}}`);
      if (item.useless) meta.push('Of no use to you');
      const row = h(
        'button',
        {
          type: 'button',
          class: `wt-row wt-r-${rarity.tone}`,
          'aria-selected': String(this.#bagSelected === item.slot),
          'data-off': item.useless ? 'true' : undefined,
          'data-item': item.letter,
          onClick: () => {
            this.#bagSelected = this.#bagSelected === item.slot ? null : item.slot;
            this.render();
          },
        },
        [
          h('span', { class: 'wt-letter', text: item.letter }),
          h('img', { src: host.tile(item.tile, Texture.MAIN), alt: '' }),
          h('span', { class: 'wt-row__main' }, [
            h('span', { class: 'wt-row__name', style: 'color:var(--text)', text: capitalise(stripArticle(item.name)) }),
            h('span', { class: 'wt-row__meta', text: meta.join(' · ') || categoryLabel(item.base_type) }),
          ]),
          h('span', { class: 'wt-tag', text: rarity.label }),
          item.quantity > 1 ? h('span', { class: 'wt-qty', text: `×${item.quantity}` }) : null,
        ],
      );
      list.append(h('li', {}, [row]));
      // Phones: the inspection opens right under its row.
      if (selected && selected.slot === item.slot) list.append(h('li', {}, [this.#bagCard(selected, view)]));
    }
    body.append(list);
  }

  #bagCard(item: InvItem, view: PanelView): HTMLElement {
    const actions = view.ui.item_actions[item.slot] ?? [];
    const usable =
      !item.useless &&
      (item.action_panel_order >= 0 || actions.some((action) => action[1] === 'evoke'));
    const x = view.ui.inv_extra[item.slot];
    return this.#inspection(
      { slot: item.slot },
      item.name,
      item.tile,
      `${(x?.on ?? 0) > 0 ? 'Equipped · ' : ''}${categoryLabel(item.base_type)} · slot ${item.letter}${item.quantity > 1 ? ` · ×${item.quantity}` : ''}`,
      this.#itemActions(
        actions,
        (key) => this.#host.send('ra_item', { slot: item.slot, key }),
        usable ? () => this.#host.pin(itemKey(item), stripArticle(item.name)) : null,
      ),
    );
  }

  // --------------------------------------------------------------- ground

  #ground(body: HTMLElement, view: PanelView): void {
    const floor = view.ui.floor;
    if (!floor.length) {
      body.append(h('p', { class: 'wt-empty', text: 'Nothing on the floor here.' }));
      return;
    }
    if (floor.length > 1) {
      body.append(
        h('div', { class: 'wt-toolbar' }, [
          this.#button('Pick up all', () => this.#act(() => void this.#host.menuThen('g', 'pickup', [',', 'Enter'])), {
            'data-primary': 'true',
            'data-action': 'pickup-all',
          }),
          h('span', { class: 'wt-note', text: 'Picking up takes a turn.' }),
        ]),
      );
    }
    const list = h('ul', { class: 'wt-list' });
    floor.forEach((item, index) => {
      list.append(
        h('li', {}, [
          h(
            'button',
            {
              type: 'button',
              class: 'wt-row',
              'aria-selected': String(this.#groundSelected === index),
              'data-off': item.useless ? 'true' : undefined,
              'data-floor': String(index),
              onClick: () => {
                this.#groundSelected = this.#groundSelected === index ? null : index;
                this.render();
              },
            },
            [
              h('img', { src: this.#host.tile(item.tile, Texture.MAIN), alt: '' }),
              h('span', { class: 'wt-row__main' }, [
                h('span', { class: 'wt-row__name', text: capitalise(stripArticle(item.name)) }),
                h('span', { class: 'wt-row__meta', text: item.useless ? 'Of no use to you' : categoryLabel(item.base_type) }),
              ]),
            ],
          ),
        ]),
      );
      if (this.#groundSelected === index) {
        list.append(
          h('li', {}, [
            this.#inspection(
              { floor: index },
              item.name,
              item.tile,
              'On the floor',
              this.#itemActions(item.actions, (key) => this.#host.send('ra_item', { floor: index, key }), null),
            ),
          ]),
        );
      }
    });
    body.append(list);
  }

  // ----------------------------------------------------------------- hero

  #hero(body: HTMLElement, view: PanelView): void {
    const p = view.player;
    const c = view.ui.crawler;
    const num = (value: unknown) => (typeof value === 'number' ? value : 0);
    const portrait = this.#host.portrait();
    const floor = c?.floor ?? view.ui.world.floor ?? 0;
    // Floor 1: the guilds have not opened; nobody has a class yet.
    const cls = c?.cls || 'Unassigned';
    const identity = h('div', { class: 'wt-card' }, [
      h('div', { class: 'wt-ident' }, [
        h('div', { class: 'wt-portrait' }, [portrait ? h('img', { src: portrait, alt: '' }) : icon('hero', 48)]),
        h('div', {}, [
          h('div', { class: 'wt-name', text: p.name ?? '' }),
          h('div', { class: 'wt-sub', text: p.title ?? '' }),
          h('div', { class: 'wt-sub', text: `Crawler level ${num(p.xl)} · ${num(p.progress)}% to next` }),
        ]),
      ]),
      h('dl', { class: 'wt-kv', style: 'margin-top:10px' }, [
        h('dt', { text: 'Before' }),
        h('dd', { text: c?.occupation || 'Unknown', 'data-testid': 'wt-occupation' }),
        h('dt', { text: 'Race' }),
        h('dd', { text: c?.race || p.species || '' }),
        h('dt', { text: 'Class' }),
        h('dd', { text: cls, 'data-testid': 'wt-class' }),
        h('dt', { text: 'Location' }),
        h('dd', { text: [floor ? `Floor ${floor}` : '', c?.district].filter(Boolean).join(' · ') || (p.place ?? '') }),
        p.god ? h('dt', { text: 'Patron' }) : null,
        p.god ? h('dd', { text: p.god }) : null,
      ]),
    ]);
    const vitals = h('div', { class: 'wt-grid-stats' }, [
      gs('Health', `${num(p.hp)}/${num(p.hp_max)}`),
      gs('Magic', `${num(p.mp)}/${num(p.mp_max)}`),
      gs('Armour', String(num(p.ac))),
      gs('Evasion', String(num(p.ev))),
      gs('Shield', String(num(p.sh))),
      gs('Gold', String(num(p.gold))),
      gs('Turns', String(num(p.turn))),
    ]);
    const attrs = h('div', { class: 'wt-grid-stats', 'data-testid': 'wt-sheet-attrs' });
    ATTRIBUTES.forEach((attr, i) => {
      const value = c?.attrs[i] ?? [p.str, p.dex, undefined, p.int, undefined][i];
      attrs.append(gs(attr.name, value === undefined ? '—' : String(value)));
    });
    const allocate = view.ui.abilities.find((ability) => /allocat/i.test(ability.name));
    const left = h('div', {}, [identity, this.#section('Vitals'), vitals, this.#section('Attributes'), attrs]);
    if (c && c.points > 0) {
      left.append(
        h('div', { class: 'wt-points' }, [
          h('span', {}, [h('b', { text: String(c.points) }), ` unspent attribute point${c.points === 1 ? '' : 's'}`]),
          allocate && allocate.key && c.alloc
            ? this.#button('Allocate', () => this.#act(() => void this.#host.menuThen('a', 'ability', [allocate.key])), {
                'data-gold': 'true',
              })
            : h('span', { class: 'wt-note', text: c.alloc ? '' : 'Spend them in a safe room.' }),
        ]),
      );
    }

    // Permanent skills.
    const learnt = [
      ...view.ui.skills.filter((skill) => skill.level > 0).map((skill) => `${skill.name} ${tenths(skill.effective)}`),
      ...(c?.pskills ?? [])
        .filter((skill) => skill.l >= 10)
        .map((skill) => `${skill.name} ${Math.floor(skill.l / 10)}${skill.b ? ` (+${skill.b} worn)` : ''}`),
    ];
    const skills = h('div', {}, [
      this.#section('Permanent skills', `${learnt.length} learnt`),
      learnt.length
        ? h(
            'div',
            { class: 'wt-attrs-list' },
            learnt.map((text) => h('span', { text })),
          )
        : h('p', { class: 'wt-empty', text: 'No skills yet. Hit things; it helps.' }),
      this.#button(view.ui.crawler?.use_based ? 'All skills' : 'Manage training', () => this.show('skills'), {
        style: 'margin-top:6px',
      }),
    ]);

    // Equipment and its bonuses.
    const worn = view.items.filter((item) => (view.ui.inv_extra[item.slot]?.on ?? 0) > 0);
    const equipment = h('div', {}, [
      this.#section('Equipment'),
      worn.length
        ? h(
            'ul',
            { class: 'wt-list' },
            worn.map((item) =>
              h('li', {}, [
                h(
                  'button',
                  {
                    type: 'button',
                    class: `wt-row wt-r-${rarityOf(view.ui.inv_extra[item.slot]?.r).tone}`,
                    onClick: () => this.show('bag', { item: item.slot }),
                  },
                  [
                    h('img', { src: this.#host.tile(item.tile, Texture.MAIN), alt: '' }),
                    h('span', { class: 'wt-row__main' }, [h('span', { class: 'wt-row__name', text: stripArticle(item.name) })]),
                  ],
                ),
              ]),
            ),
          )
        : h('p', { class: 'wt-empty', text: 'Nothing equipped.' }),
      this.#section('Equipment bonuses'),
      c?.skill_bonus.length
        ? h(
            'div',
            { class: 'wt-attrs-list' },
            c.skill_bonus.map(([skill, levels]) => h('span', { class: 'wt-up', text: `${skill} +${levels}` })),
          )
        : h('p', { class: 'wt-empty', text: 'No skill bonuses from equipment. Armour, evasion and shield above include your gear.' }),
    ]);

    // Spells and abilities.
    const powers = h('div', {}, [
      this.#section('Spells & abilities'),
      view.ui.spells.length || view.ui.abilities.length
        ? h('div', { class: 'wt-attrs-list' }, [
            ...view.ui.spells.map((spell) => h('span', { style: `border-left:2px solid ${mpColour}`, text: spell.name })),
            ...view.ui.abilities.map((ability) => h('span', { text: ability.name })),
          ])
        : h('p', { class: 'wt-empty', text: 'None yet.' }),
      this.#button('Open powers', () => this.show('powers'), { style: 'margin-top:6px' }),
    ]);

    // Statuses.
    const statuses = (p.status ?? []).filter((status) => status.light || status.text);
    const status = h('div', {}, [
      this.#section('Status effects'),
      statuses.length
        ? h(
            'div',
            {},
            statuses.map((s) =>
              h('div', { class: 'wt-comm' }, [
                h('b', {
                  style: s.col !== undefined ? `color:${PALETTE[s.col] ?? 'inherit'}` : undefined,
                  text: s.light || s.text,
                }),
                s.desc || (s.text && s.text !== s.light) ? h('div', { class: 'wt-row__meta', text: s.desc || s.text }) : null,
              ]),
            ),
          )
        : h('p', { class: 'wt-empty', text: 'Nothing unusual. Enjoy it while it lasts.' }),
    ]);

    // Companions.
    const companions = h('div', {}, [
      this.#section('Companions'),
      view.ui.companions.length
        ? h(
            'div',
            {},
            view.ui.companions.map((comp) =>
              h('div', { class: 'wt-comm' }, [
                h('b', { text: comp.name }),
                h('div', {
                  class: 'wt-row__meta',
                  text: `${comp.kind}${comp.seen ? ` · ${comp.health ?? ''}` : ' · not in view'}`,
                }),
              ]),
            ),
          )
        : h('p', { class: 'wt-empty', text: 'No companions. Bonding treats win over calm animals.' }),
    ]);

    // Achievements.
    const recent = [...view.ui.achievements].reverse().slice(0, 4);
    const feats = h('div', {}, [
      this.#section('Achievements', `${view.ui.achievements.length}`),
      ...(recent.length
        ? recent.map((ach) => h('div', { class: 'wt-ach' }, [h('b', { text: ach.title }), h('span', { text: ach.text })]))
        : [h('p', { class: 'wt-empty', text: 'None yet. The System is watching.' })]),
      this.#button('All achievements', () => this.show('feats'), { style: 'margin-top:6px' }),
    ]);

    const more = h('div', {}, [
      this.#section('Game records'),
      h('div', { class: 'wt-actions-row' }, [
        this.#button('Full character file', () => this.#act(() => this.#host.keys(['%']))),
        this.#button('Traits & mutations', () => this.#act(() => this.#host.keys(['A']))),
      ]),
    ]);

    body.append(
      h('div', { class: 'wt-cols', 'data-testid': 'wt-sheet' }, [
        left,
        h('div', {}, [skills, equipment, powers]),
        h('div', {}, [status, companions, feats, more]),
      ]),
    );
  }

  // --------------------------------------------------------------- skills

  #skills(body: HTMLElement, view: PanelView): void {
    if (view.ui.crawler?.use_based) {
      this.#survivorSkills(body, view);
      return;
    }
    const host = this.#host;
    const auto = view.ui.auto_training;
    const fixed = view.ui.fixed_training;
    if (fixed) {
      body.append(
        h('p', {
          class: 'wt-note',
          text: 'Every skill trains at once: experience is shared out evenly and cannot be steered.',
        }),
      );
    } else {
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
      body.append(
        h('div', { class: 'wt-toolbar' }, [
          h('div', { class: 'wt-seg', role: 'group', 'aria-label': 'Training mode' }, [
            mode(true, 'Automatic'),
            mode(false, 'Manual'),
          ]),
          h('button', {
            type: 'button',
            class: 'wt-chip',
            'aria-pressed': String(this.#skillsAll),
            text: 'Show all',
            onClick: () => {
              this.#skillsAll = !this.#skillsAll;
              this.render();
            },
          }),
        ]),
        h('p', {
          class: 'wt-note',
          text: auto
            ? 'Automatic: skills you use train themselves. Train / Focus / Off steers them. Changes take no time.'
            : 'Manual: only skills set to Train or Focus improve; Focus trains twice as fast. Changes take no time.',
        }),
      );
    }
    const trainable = (skill: SkillInfo): boolean => skill.can || fixed;
    const skills = view.ui.skills.filter(
      (skill) => this.#skillsAll || skill.level > 0 || (trainable(skill) && (skill.shown || skill.percent > 0)),
    );
    const list = h('ul', { class: 'wt-list' });
    for (const skill of skills) {
      list.append(h('li', {}, [this.#skillRow(skill, fixed)]));
      if (this.#skillTarget?.id === skill.id) list.append(h('li', {}, [this.#targetStepper(skill)]));
    }
    body.append(list);
  }

  /**
   * Survivors learn by doing: every skill grows from use, so there is
   * nothing to steer. Combat and magic skills the crawler has met, then the
   * practical and social roster; a skill is discovered once it has a level.
   */
  #survivorSkills(body: HTMLElement, view: PanelView): void {
    body.append(
      h('p', {
        class: 'wt-note',
        text: 'You learn by doing. Every skill below improves when you use it; nothing here needs managing.',
      }),
    );
    const native = view.ui.skills.filter((skill) => skill.level > 0 || skill.shown);
    // Ranks are whole numbers for survivors.
    const level = (tenthsValue: number) => (tenthsValue > 0 ? String(Math.floor(tenthsValue / 10)) : '—');
    const row = (
      name: string,
      value: number,
      meta: string,
      progress: number | null,
      image: string | null,
      found = value > 0,
    ) =>
      h(
        'div',
        { class: 'wt-row', 'data-off': found ? undefined : 'true', 'data-skill': name, style: 'cursor:default' },
        [
          image ? h('img', { src: image, alt: '' }) : h('span', { class: 'wt-box-glyph', text: name.charAt(0) }),
          h('span', { class: 'wt-row__main' }, [
            h('span', { class: 'wt-row__name' }, [name, ' ', h('b', { class: 'wt-num', text: level(value) })]),
            h('span', { class: 'wt-row__meta', text: found ? meta : `Undiscovered · ${meta}` }),
            progress !== null ? h('span', { class: 'wt-progress', style: `--v:${progress / 100}` }, [h('i')]) : null,
          ]),
        ],
      );
    // Whole permanent ranks and practice from the engine (cskills); the
    // native list only supplies the skill's icon.
    const combat = view.ui.crawler?.cskills ?? [];
    body.append(this.#section('Combat & magic', `${combat.length} discovered`));
    const list = h('ul', { class: 'wt-list', 'data-testid': 'wt-skills-native' });
    for (const skill of combat) {
      const icon = native.find((n) => n.name === skill.name) ?? view.ui.skills.find((n) => n.name === skill.name);
      const meta = [
        `Rank ${skill.r}${skill.prog && skill.prog !== 'max' ? ` · ${skill.prog} practice` : skill.prog === 'max' ? ' · at cap' : ''}`,
        skill.b ? `+${skill.b} from equipment` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      list.append(
        h('li', {}, [
          row(skill.name, Math.max(skill.r, 0) * 10, meta, skill.pct, icon ? this.#host.tile([icon.tile], icon.tex) : null, true),
        ]),
      );
    }
    if (!combat.length) list.append(h('li', { class: 'wt-empty', text: 'Nothing yet. Fight something.' }));
    body.append(list);
    const practical = view.ui.crawler?.pskills ?? [];
    if (practical.length) {
      body.append(
        this.#section('Practical & social', `${practical.filter((skill) => skill.d || skill.l > 0).length} discovered`),
      );
      const plist = h('ul', { class: 'wt-list', 'data-testid': 'wt-skills-practical' });
      // Ranks are whole numbers; practice toward the next rank is the bar.
      for (const skill of practical) {
        const found = Boolean(skill.d) || skill.l > 0;
        const rank = Math.floor(skill.l / 10);
        const meta = [
          found ? `Rank ${rank}${skill.prog ? ` · ${skill.prog} practice` : ''}` : '',
          skill.b ? `+${skill.b} from equipment` : '',
          skill.use ?? '',
        ]
          .filter(Boolean)
          .join(' · ');
        plist.append(h('li', {}, [row(skill.name, rank * 10, meta, found ? (skill.l % 10) * 10 : null, null, found)]));
      }
      body.append(plist);
    }
  }

  #skillRow(skill: SkillInfo, fixed: boolean): HTMLElement {
    const host = this.#host;
    const next = ((skill.train + 1) % 3) as Training;
    const level =
      skill.effective !== skill.level ? `${tenths(skill.effective)} (${tenths(skill.level)})` : tenths(skill.level);
    return h(
      'div',
      { class: 'wt-row', 'data-off': skill.can ? undefined : 'true', 'data-skill': skill.name, style: 'cursor:default' },
      [
        h('img', { src: host.tile([skill.tile], skill.tex), alt: '' }),
        h('span', { class: 'wt-row__main' }, [
          h('span', { class: 'wt-row__name' }, [skill.name, ' ', h('b', { class: 'wt-num', text: level })]),
          h('span', {
            class: 'wt-row__meta',
            text: `Aptitude ${aptitude(skill.apt)}${skill.percent ? ` · ${skill.percent}% of XP` : ''}${skill.target ? ` · target ${tenths(skill.target)}` : ''}${skill.manual ? ' · manual' : ''}`,
          }),
          h('span', { class: 'wt-progress', style: `--v:${skill.progress / 100}` }, [h('i')]),
        ]),
        fixed
          ? null
          : h('button', {
              type: 'button',
              class: 'wt-train',
              style: 'min-width:54px',
              'aria-label': `Training target for ${skill.name}`,
              text: skill.target ? `▸${Math.round(skill.target / 10)}` : 'Target',
              onClick: () => {
                this.#skillTarget =
                  this.#skillTarget?.id === skill.id
                    ? null
                    : { id: skill.id, value: skill.target || Math.min(270, (Math.floor(skill.level / 10) + 1) * 10) };
                this.render();
              },
            }),
        fixed
          ? null
          : h('button', {
              type: 'button',
              class: 'wt-train',
              'data-train': String(skill.train),
              disabled: !skill.can,
              'aria-label': `${skill.name}: ${TRAIN_LABEL[skill.train]}. Tap for ${TRAIN_LABEL[next]}`,
              text: TRAIN_LABEL[skill.train],
              onClick: () => host.send('ra_skill', { skill: skill.id, train: next }),
            }),
      ],
    );
  }

  #targetStepper(skill: SkillInfo): HTMLElement {
    const host = this.#host;
    const state = this.#skillTarget!;
    const step = (delta: number) => {
      state.value = Math.max(10, Math.min(270, state.value + delta));
      this.render();
    };
    return h('div', { class: 'wt-stepper' }, [
      this.#button('−', () => step(-10), { 'aria-label': 'Lower target' }),
      h('output', { text: tenths(state.value) }),
      this.#button('+', () => step(10), { 'aria-label': 'Raise target' }),
      this.#button(
        'Set',
        () => {
          host.send('ra_skill', { skill: skill.id, target: state.value });
          this.#skillTarget = null;
        },
        { 'data-primary': 'true' },
      ),
      skill.target
        ? this.#button('Clear', () => {
            host.send('ra_skill', { skill: skill.id, target: 0 });
            this.#skillTarget = null;
          })
        : null,
    ]);
  }

  // --------------------------------------------------------------- powers

  #powers(body: HTMLElement, view: PanelView): void {
    const host = this.#host;
    const tab = (id: 'spells' | 'abilities', label: string) =>
      h('button', {
        type: 'button',
        class: 'wt-chip',
        'aria-pressed': String(this.#powersTab === id),
        'data-tab': id,
        text: label,
        onClick: () => {
          this.#powersTab = id;
          this.#powersSelected = null;
          this.render();
        },
      });
    body.append(
      h('div', { class: 'wt-chips' }, [
        tab('spells', `Spells ${view.ui.spells.length}`),
        tab('abilities', `Abilities ${view.ui.abilities.length}`),
      ]),
    );
    if (this.#powersTab === 'spells') {
      body.append(
        h('div', { class: 'wt-toolbar' }, [
          this.#button('Learn spells', () => this.#act(() => host.keys(['M'])), { 'data-action': 'memorise' }),
        ]),
      );
      if (!view.ui.spells.length)
        body.append(h('p', { class: 'wt-empty', text: 'No spells known. Spellbooks can teach you some.' }));
      const list = h('ul', { class: 'wt-list' });
      for (const spell of view.ui.spells) {
        list.append(h('li', {}, [this.#spellRow(spell)]));
        if (this.#powersSelected === spell.name) list.append(h('li', {}, [this.#spellCard(spell)]));
      }
      body.append(list);
      return;
    }
    if (!view.ui.abilities.length) body.append(h('p', { class: 'wt-empty', text: 'No abilities yet.' }));
    const groups: [string, AbilityInfo[]][] = [
      ['Your abilities', view.ui.abilities.filter((ability) => !ability.god)],
      ['Invocations', view.ui.abilities.filter((ability) => ability.god)],
    ];
    for (const [label, abilities] of groups) {
      if (!abilities.length) continue;
      body.append(this.#section(label));
      const list = h('ul', { class: 'wt-list' });
      for (const ability of abilities) {
        list.append(h('li', {}, [this.#abilityRow(ability)]));
        if (this.#powersSelected === ability.name) list.append(h('li', {}, [this.#abilityCard(ability)]));
      }
      body.append(list);
    }
  }

  #spellRow(spell: SpellInfo): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'wt-row',
        style: `--tone:${mpColour}`,
        'aria-selected': String(this.#powersSelected === spell.name),
        'data-off': spell.usable ? undefined : 'true',
        'data-spell': spell.key,
        onClick: () => {
          this.#powersSelected = this.#powersSelected === spell.name ? null : spell.name;
          this.render();
        },
      },
      [
        h('span', { class: 'wt-letter', text: spell.key }),
        h('img', { src: this.#host.tile([spell.tile], spell.tex), alt: '' }),
        h('span', { class: 'wt-row__main' }, [
          h('span', { class: 'wt-row__name', text: spell.name }),
          h('span', { class: 'wt-row__meta', text: `${spell.schools} · level ${spell.level} · ${spell.mp} MP` }),
        ]),
        h('span', { class: 'wt-tag', text: `${spell.fail}% fail` }),
      ],
    );
  }

  #spellCard(spell: SpellInfo): HTMLElement {
    const host = this.#host;
    return h('div', { class: 'wt-inspect', style: `--tone:${mpColour}`, 'data-testid': 'spell-card' }, [
      h('dl', { class: 'wt-kv' }, [
        h('dt', { text: 'Schools' }),
        h('dd', { text: spell.schools }),
        h('dt', { text: 'Cost' }),
        h('dd', { text: `${spell.mp} MP · level ${spell.level}` }),
        h('dt', { text: 'Failure' }),
        h('dd', { text: `${spell.fail}%` }),
        h('dt', { text: 'Power' }),
        h('dd', { text: `${spell.power}%` }),
        spell.range > 0 ? h('dt', { text: 'Range' }) : null,
        spell.range > 0 ? h('dd', { text: String(spell.range) }) : null,
      ]),
      spell.usable ? null : h('p', { class: 'wt-restrict', text: 'Not useful right now (no target in reach, or not enough magic).' }),
      h('div', { class: 'wt-actions-row' }, [
        this.#button(
          spell.usable ? 'Cast' : 'Cast anyway',
          () => this.#act(() => void host.menuThen(spell.usable ? 'z' : 'Z', 'spell', [spell.key], true)),
          { 'data-primary': 'true', 'data-action': 'cast' },
        ),
        this.#button('Full description', () => this.#act(() => void host.menuThen('I', 'spell', [spell.key]))),
        this.#button('Pin to quick slot', () => host.pin(`spell:${spell.name}`, spell.name)),
      ]),
    ]);
  }

  #abilityRow(ability: AbilityInfo): HTMLElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'wt-row',
        style: `--tone:${ability.god ? 'var(--gold)' : 'var(--sys)'}`,
        'aria-selected': String(this.#powersSelected === ability.name),
        'data-off': ability.usable ? undefined : 'true',
        'data-ability': ability.key,
        onClick: () => {
          this.#powersSelected = this.#powersSelected === ability.name ? null : ability.name;
          this.render();
        },
      },
      [
        h('span', { class: 'wt-letter', text: ability.key }),
        h('img', { src: this.#host.tile([ability.tile], ability.tex), alt: '' }),
        h('span', { class: 'wt-row__main' }, [
          h('span', { class: 'wt-row__name', text: ability.name }),
          h('span', { class: 'wt-row__meta', text: ability.cost }),
        ]),
        ability.fail ? h('span', { class: 'wt-tag', text: `${ability.fail}% fail` }) : null,
      ],
    );
  }

  #abilityCard(ability: AbilityInfo): HTMLElement {
    const host = this.#host;
    return h('div', { class: 'wt-inspect', 'data-testid': 'ability-card' }, [
      h('dl', { class: 'wt-kv' }, [
        h('dt', { text: 'Cost' }),
        h('dd', { text: ability.cost || 'None' }),
        h('dt', { text: 'Failure' }),
        h('dd', { text: `${ability.fail}%` }),
      ]),
      ability.usable ? null : h('p', { class: 'wt-restrict', text: 'Not usable right now.' }),
      h('div', { class: 'wt-actions-row' }, [
        this.#button('Use', () => this.#act(() => void host.menuThen('a', 'ability', [ability.key])), {
          'data-primary': 'true',
          'data-action': 'use',
          disabled: !ability.usable || !ability.key,
        }),
        this.#button('Full description', () => this.#act(() => void host.menuThen('a', 'ability', ['!', ability.key])), {
          disabled: !ability.key,
        }),
        this.#button('Pin to quick slot', () => host.pin(`ability:${ability.name}`, ability.name)),
      ]),
    ]);
  }

  // ------------------------------------------------------------------ map

  #map(body: HTMLElement, view: PanelView): void {
    const world = view.ui.world;
    const here = world.maps.find((map) => map.i === world.here);
    const info = h('div', {});
    const left = h('div', {}, [
      this.#section('Districts', 'only what you have seen'),
      world.maps.length
        ? districtMap(world, (map) => {
            const links = world.links.filter((link) => link.a === map.i || link.b === map.i);
            info.replaceChildren(
              h('div', { class: 'wt-inspect' }, [
                h('div', { class: 'wt-inspect__name', text: map.d }),
                h('p', {
                  class: 'wt-note',
                  text: map.v
                    ? [map.entry ? 'Landing' : '', map.safe ? 'Safe room seen' : '', map.clr ? 'Boss defeated' : '', map.guild ? 'Guild hall' : '', map.side ? 'Side location' : '']
                        .filter(Boolean)
                        .join(' · ') || 'Visited'
                    : 'An entrance you know of. Not explored.',
                }),
                links.length
                  ? h(
                      'div',
                      { class: 'wt-attrs-list' },
                      links.map((link) =>
                        h('span', {
                          text:
                            link.b < 0
                              ? `Descent to floor ${link.to ?? '?'}`
                              : `${linkKindName(link.k)} to ${world.maps.find((m) => m.i === (link.a === map.i ? link.b : link.a))?.d ?? '?'}`,
                        }),
                      ),
                    )
                  : null,
              ]),
            );
          })
        : h('p', { class: 'wt-empty', text: 'No district data yet.' }),
      districtLegend(),
      info,
    ]);
    const objectives = h('div', {}, [this.#section('Where you are')]);
    if (here) objectives.append(h('p', { class: 'wt-note', text: `${here.d}${here.safe ? ' · safe room seen' : ''}` }));
    for (const line of view.ui.district)
      objectives.append(h('div', { class: 'wt-obj' }, [h('i'), h('span', {}, [h('b', { text: `${line.title}: ` }), line.text])]));
    if (view.ui.contracts.length) {
      objectives.append(this.#section('Contracts'));
      for (const line of view.ui.contracts)
        objectives.append(
          h('div', { class: 'wt-obj', 'data-tone': 'gold' }, [h('i'), h('span', {}, [h('b', { text: `${line.title}: ` }), line.text])]),
        );
    }
    const tactical = h('div', {}, [
      this.#section('Tactical map', 'this level, as the game draws it'),
    ]);
    const source = this.#host.minimap();
    if (source && source.width > 0 && source.height > 0) {
      const canvas = h('canvas', { class: 'wt-mini', 'data-testid': 'wt-minimap' });
      canvas.width = source.width;
      canvas.height = source.height;
      canvas.getContext('2d')?.drawImage(source, 0, 0);
      tactical.append(canvas);
    }
    tactical.append(
      h('div', { class: 'wt-actions-row' }, [
        this.#button('Open level map', () => this.#act(() => this.#host.keys(['X'])), { 'data-primary': 'true' }),
        this.#button('Dungeon overview', () => this.#act(() => this.#host.keys(['Ctrl+o']))),
      ]),
    );
    body.append(h('div', { class: 'wt-cols' }, [left, h('div', {}, [objectives, tactical])]));
  }

  // ---------------------------------------------------------------- feats

  #feats(body: HTMLElement, view: PanelView): void {
    if (view.ui.unopened_boxes > 0)
      body.append(
        h('div', { class: 'wt-points' }, [
          h('span', {}, [
            h('b', { text: String(view.ui.unopened_boxes) }),
            ` reward box${view.ui.unopened_boxes === 1 ? '' : 'es'} waiting. They open only in a safe room.`,
          ]),
        ]),
      );
    const list = [...view.ui.achievements].reverse();
    if (!list.length) body.append(h('p', { class: 'wt-empty', text: 'None yet. The System is watching.' }));
    body.append(
      h(
        'div',
        { class: 'wt-cols' },
        [h('div', {}, list.map((ach) => h('div', { class: 'wt-ach' }, [h('b', { text: ach.title }), h('span', { text: ach.text })])))],
      ),
    );
    if (view.ui.crafting.length) {
      body.append(this.#section('Crafting'));
      for (const line of view.ui.crafting)
        body.append(h('div', { class: 'wt-comm' }, [h('b', { text: line.title }), h('div', { class: 'wt-row__meta', text: line.text })]));
    }
  }

  // ---------------------------------------------------------------- comms

  #comms(body: HTMLElement, view: PanelView): void {
    const chip = (id: 'all' | 'sys' | 'talk', label: string) =>
      h('button', {
        type: 'button',
        class: 'wt-chip',
        'aria-pressed': String(this.#commsFilter === id),
        text: label,
        onClick: () => {
          this.#commsFilter = id;
          this.render(true);
        },
      });
    body.append(h('div', { class: 'wt-chips' }, [chip('all', 'All'), chip('sys', 'System'), chip('talk', 'Voices')]));
    const entries = view.feed.filter((entry) =>
      this.#commsFilter === 'all' ? entry.tone === 'sys' || entry.tone === 'talk' : entry.tone === this.#commsFilter,
    );
    if (!entries.length) body.append(h('p', { class: 'wt-empty', text: 'Nobody has said anything yet.' }));
    const list = h('div', { 'data-testid': 'wt-comms' });
    for (const entry of [...entries].reverse().slice(0, 150))
      list.append(
        h('div', { class: 'wt-comm', 'data-ch': entry.tone }, [
          entry.turn !== undefined ? h('small', { text: `turn ${entry.turn}` }) : null,
          entry.text,
        ]),
      );
    body.append(list);
  }

  // ----------------------------------------------------------------- more

  #more(body: HTMLElement, view: PanelView): void {
    const host = this.#host;
    const go = (id: PanelId) => () => this.show(id);
    const tile = (label: string, iconName: string, onClick: () => void, extra: Record<string, unknown> = {}) =>
      h('button', { type: 'button', class: 'wt-row', onClick, ...extra }, [
        h('span', { style: 'color:var(--sys)' }, [icon(iconName, 22)]),
        h('span', { class: 'wt-row__main' }, [h('span', { class: 'wt-row__name', text: label })]),
      ]);
    const motion = (value: 'full' | 'reduced' | 'off', label: string) =>
      h('button', {
        type: 'button',
        'aria-pressed': String(view.motion === value),
        text: label,
        onClick: () => {
          host.setMotion(value);
          this.render();
        },
      });
    body.append(
      h('div', { class: 'wt-cols' }, [
        h('div', {}, [
          this.#section('Crawler'),
          h('ul', { class: 'wt-list' }, [
            h('li', {}, [tile('Skills', 'skills', go('skills'), { 'data-panel': 'skills' })]),
            h('li', {}, [tile('Achievements', 'feats', go('feats'), { 'data-badge': view.ui.unopened_boxes || undefined, 'data-panel': 'feats' })]),
            h('li', {}, [tile('Comms', 'comms', go('comms'), { 'data-panel': 'comms' })]),
            view.ui.floor.length ? h('li', {}, [tile(`Underfoot (${view.ui.floor.length})`, 'ground', go('ground'), { 'data-panel': 'ground' })]) : null,
            h('li', {}, [tile('Full character file', 'hero', () => this.#act(() => host.keys(['%'])))]),
            h('li', {}, [tile('Traits & mutations', 'hero', () => this.#act(() => host.keys(['A'])))]),
            h('li', {}, [tile('Religion', 'powers', () => this.#act(() => host.keys(['^'])))]),
          ]),
        ]),
        h('div', {}, [
          this.#section('Interface'),
          h('div', { class: 'wt-toolbar' }, [
            h('span', { class: 'wt-label', text: 'Animations' }),
            h('div', { class: 'wt-seg', role: 'group', 'aria-label': 'Animations' }, [
              motion('full', 'Full'),
              motion('reduced', 'Reduced'),
              motion('off', 'Off'),
            ]),
          ]),
          h('ul', { class: 'wt-list' }, [
            h('li', {}, [tile('All commands & settings', 'menu', () => this.#act(() => host.shell('shell:palette')))]),
            h('li', {}, [tile('Keyboard', 'keyboard', () => this.#act(() => host.shell('shell:keyboard')))]),
            h('li', {}, [tile('Message log', 'log', () => this.#act(() => host.shell('shell:log')))]),
            h('li', {}, [tile('Full screen', 'full', () => this.#act(() => host.shell('shell:fullscreen')))]),
            h('li', {}, [tile('Help', 'more', () => this.#act(() => host.keys(['?'])))]),
            h('li', {}, [tile('Leave game', 'leave', () => this.#act(() => host.shell('shell:leave')), { 'data-danger': 'true' })]),
          ]),
        ]),
      ]),
    );
  }
}

function gs(label: string, value: string): HTMLElement {
  return h('div', { class: 'wt-gs' }, [h('b', { text: value }), h('span', { text: label })]);
}

function categoryLabel(baseType: number): string {
  switch (baseType) {
    case ObjectClass.WEAPONS:
      return 'Weapon';
    case ObjectClass.ARMOUR:
      return 'Armour';
    case ObjectClass.MISSILES:
      return 'Ammunition';
    case ObjectClass.WANDS:
      return 'Wand';
    case ObjectClass.SCROLLS:
      return 'Scroll';
    case ObjectClass.JEWELLERY:
      return 'Jewellery';
    case ObjectClass.POTIONS:
      return 'Potion';
    case ObjectClass.BOOKS:
      return 'Book';
    case ObjectClass.STAVES:
      return 'Staff';
    case ObjectClass.MISCELLANY:
      return 'Tool';
    case ObjectClass.TALISMANS:
      return 'Talisman';
    case ObjectClass.GOLD:
      return 'Gold';
    default:
      return 'Item';
  }
}
