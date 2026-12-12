// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The game's structured interface data, as the engine sends it (read only):
 * the inventory (upstream's "inv" field of the player message, sent as
 * changes per slot) and this project's "ui" field (tileweb.cc _ra_send_ui):
 * spells, abilities, skills with their training, equipped slots, the items
 * underfoot and every item's description actions.
 */

/** object_class_type (object-class-type.h, TAG_MAJOR_VERSION 34). */
export const ObjectClass = {
  WEAPONS: 0,
  MISSILES: 1,
  ARMOUR: 2,
  WANDS: 3,
  FOOD: 4,
  SCROLLS: 5,
  JEWELLERY: 6,
  POTIONS: 7,
  BOOKS: 8,
  STAVES: 9,
  ORBS: 10,
  MISCELLANY: 11,
  CORPSES: 12,
  GOLD: 13,
  RODS: 14,
  RUNES: 15,
  TALISMANS: 16,
  GEMS: 17,
  GIZMOS: 18,
  BAUBLES: 19,
} as const;

/** TextureID (tiles.h): which tile sheet an index belongs to. */
export const Texture = { FLOOR: 0, WALL: 1, FEAT: 2, PLAYER: 3, MAIN: 4, GUI: 5, ICONS: 6 } as const;

/** A description action: the popup's key and its verb ("wear", "quaff"...). */
export type ItemAction = [key: string, verb: string];

export interface InvItem {
  slot: number;
  /** Inventory letter. */
  letter: string;
  name: string;
  base_type: number;
  sub_type: number;
  quantity: number;
  /** [base tile, tile] or [tile], main sheet. */
  tile: number[];
  useless: boolean;
  inscription: string;
  /** The quiver verb, when the item has a quiver action ("Throw", "Quaff"...). */
  action_verb?: string;
  /** Upstream action panel order, -1 when not shown there. */
  action_panel_order: number;
  /** Colour (macro colour index) the inventory menu would use. */
  col?: number;
}

export interface SpellInfo {
  key: string;
  name: string;
  schools: string;
  level: number;
  mp: number;
  fail: number;
  power: number;
  range: number;
  usable: boolean;
  tile: number;
  tex: number;
}

export interface AbilityInfo {
  key: string;
  name: string;
  cost: string;
  fail: number;
  usable: boolean;
  god: boolean;
  tile: number;
  tex: number;
}

/** training_status: 0 disabled, 1 enabled, 2 focused. */
export type Training = 0 | 1 | 2;

export interface SkillInfo {
  id: number;
  name: string;
  /** Base level, tenths. */
  level: number;
  /** With modifiers (drained, crosstraining...), tenths. */
  effective: number;
  /** Progress to the next level, percent. */
  progress: number;
  apt: number;
  train: Training;
  /** Share of experience going to this skill, percent. */
  percent: number;
  /** Training target, tenths; 0 for none. */
  target: number;
  can: boolean;
  useless: boolean;
  shown: boolean;
  manual: number;
  tile: number;
  tex: number;
}

export interface FloorItem {
  name: string;
  quantity: number;
  base_type: number;
  useless: boolean;
  tile: number[];
  actions: ItemAction[];
}

/** A System achievement the player has claimed (dsystem.cc). */
export interface AchievementInfo {
  title: string;
  text: string;
}

export interface UiData {
  spells: SpellInfo[];
  abilities: AbilityInfo[];
  auto_training: boolean;
  /** Every skill trains at once and nothing can be changed (Gnolls). */
  fixed_training: boolean;
  skills: SkillInfo[];
  item_actions: Record<string, ItemAction[]>;
  equipped: number[];
  floor: FloorItem[];
  achievements: AchievementInfo[];
  /** This district: floor, neighbouring districts, boss and cleared state. */
  district: AchievementInfo[];
  /** Known recipes and gathered materials. */
  crafting: AchievementInfo[];
  /** Reward boxes waiting to be opened in a safe room. */
  unopened_boxes: number;
}

export const EMPTY_UI: UiData = {
  spells: [],
  abilities: [],
  auto_training: true,
  fixed_training: false,
  skills: [],
  item_actions: {},
  equipped: [],
  floor: [],
  achievements: [],
  district: [],
  crafting: [],
  unopened_boxes: 0,
};

/** Inventory categories for the Bag, in the inventory menu's order. */
export const BAG_CATEGORIES: readonly { id: string; label: string; classes: number[] }[] = [
  { id: 'all', label: 'All', classes: [] },
  {
    id: 'gear',
    label: 'Gear',
    classes: [ObjectClass.WEAPONS, ObjectClass.STAVES, ObjectClass.ARMOUR, ObjectClass.ORBS],
  },
  { id: 'worn', label: 'Jewels', classes: [ObjectClass.JEWELLERY, ObjectClass.TALISMANS] },
  { id: 'potions', label: 'Potions', classes: [ObjectClass.POTIONS] },
  { id: 'scrolls', label: 'Scrolls', classes: [ObjectClass.SCROLLS] },
  {
    id: 'tools',
    label: 'Tools',
    classes: [
      ObjectClass.WANDS,
      ObjectClass.MISCELLANY,
      ObjectClass.RODS,
      ObjectClass.GIZMOS,
      ObjectClass.BAUBLES,
    ],
  },
  { id: 'ammo', label: 'Ammo', classes: [ObjectClass.MISSILES] },
  {
    id: 'other',
    label: 'Other',
    classes: [
      ObjectClass.BOOKS,
      ObjectClass.FOOD,
      ObjectClass.CORPSES,
      ObjectClass.GOLD,
      ObjectClass.RUNES,
      ObjectClass.GEMS,
    ],
  },
];

export function categoryOf(baseType: number): string {
  return BAG_CATEGORIES.find((category) => category.classes.includes(baseType))?.id ?? 'other';
}

/**
 * Follows the inventory the way upstream's player.js does: each "inv" entry
 * holds only what changed for that slot; an undefined item has quantity 0.
 */
export class Inventory {
  readonly slots = new Map<number, Partial<InvItem>>();

  apply(inv: unknown): void {
    if (!inv || typeof inv !== 'object') return;
    for (const [key, value] of Object.entries(inv as Record<string, unknown>)) {
      const slot = Number(key);
      if (!Number.isInteger(slot) || !value || typeof value !== 'object') continue;
      const current = this.slots.get(slot) ?? {};
      Object.assign(current, value, { slot });
      this.slots.set(slot, current);
    }
  }

  reset(): void {
    this.slots.clear();
  }

  /** The items carried, by inventory letter. */
  items(): InvItem[] {
    const out: InvItem[] = [];
    for (const [slot, item] of this.slots) {
      if (!item.quantity || item.name === undefined) continue;
      out.push({
        slot,
        letter:
          typeof item.letter === 'number' ? String.fromCharCode(item.letter) : String(item.letter ?? ''),
        name: item.name,
        base_type: item.base_type ?? -1,
        sub_type: item.sub_type ?? 0,
        quantity: item.quantity,
        tile: Array.isArray(item.tile) ? item.tile : [],
        useless: !!item.useless,
        inscription: item.inscription ?? '',
        action_verb: item.action_verb,
        action_panel_order: item.action_panel_order ?? -1,
        col: item.col,
      });
    }
    return out.sort((a, b) => a.slot - b.slot);
  }
}

export function parseUi(value: unknown): UiData | null {
  if (!value || typeof value !== 'object') return null;
  const ui = value as Partial<UiData>;
  return {
    spells: Array.isArray(ui.spells) ? ui.spells : [],
    abilities: Array.isArray(ui.abilities) ? ui.abilities : [],
    auto_training: ui.auto_training !== false,
    fixed_training: ui.fixed_training === true,
    skills: Array.isArray(ui.skills) ? ui.skills : [],
    item_actions: ui.item_actions && typeof ui.item_actions === 'object' ? ui.item_actions : {},
    equipped: Array.isArray(ui.equipped) ? ui.equipped : [],
    floor: Array.isArray(ui.floor) ? ui.floor : [],
    achievements: Array.isArray(ui.achievements) ? ui.achievements : [],
    district: Array.isArray(ui.district) ? ui.district : [],
    crafting: Array.isArray(ui.crafting) ? ui.crafting : [],
    unopened_boxes: typeof ui.unopened_boxes === 'number' ? ui.unopened_boxes : 0,
  };
}

/** "a +0 short sword" → "+0 short sword"; DESC_A names have an article. */
export function stripArticle(name: string): string {
  return name.replace(/^(?:an?|the)\s+/i, '');
}

/** Aptitude as DCSS shows it: "+2", "0", "-1". */
export function aptitude(apt: number): string {
  return apt > 0 ? `+${apt}` : String(apt);
}

/** Tenths as a level: 52 → "5.2", 50 → "5.0". */
export function tenths(value: number): string {
  return (value / 10).toFixed(1);
}
