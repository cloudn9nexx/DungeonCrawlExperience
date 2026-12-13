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

/** The crawler (dce-crawler.cc): prior life, five attributes, banked points. */
export interface CrawlerInfo {
  active: boolean;
  occupation: string;
  race: string;
  /** The guild class, '' until one is chosen. */
  cls: string;
  /** Strength, Dexterity, Constitution, Intelligence, Charisma. */
  attrs: number[];
  points: number;
  /** Banked points can be spent (Allocate Attributes ability). */
  alloc: boolean;
  floor: number;
  district: string;
  /** Standing in a safe room now. */
  safe: boolean;
  /** Permanent skill bonuses from equipment: [skill, levels]. */
  skill_bonus: [string, number][];
  /** Skills grow only from use (survivors): no experience allocation or training toggles. */
  use_based: boolean;
  /** Practical and social skills (dce-skills.cc), the whole roster. */
  pskills: PracticalSkill[];
  /** Survivors' combat and magic skills: whole ranks and practice (no aptitudes). */
  cskills: CombatSkill[];
}

export interface CombatSkill {
  name: string;
  /** Permanent rank. */
  r: number;
  /** Bonus from worn equipment. */
  b: number;
  /** Practice toward the next rank, "have/need" or "max". */
  prog: string;
  /** Practice toward the next rank, percent. */
  pct: number;
}

export interface PracticalSkill {
  id: string;
  name: string;
  /** Permanent rank in tenths: rank * 10 + progress toward the next rank (0-9). */
  l: number;
  /** Bonus from worn equipment (temporary; not part of the permanent rank). */
  b?: number;
  /** Discovered (rank 0 counts once used). */
  d?: boolean;
  /** Practice toward the next rank, "have/need". */
  prog?: string;
  /** What it is used for. */
  use?: string;
}

/** A map of the current floor the crawler has visited or knows an entrance to. */
export interface WorldMap {
  i: number;
  /** District display name. */
  d: string;
  /** District instance key ("1:goblins"): maps of one district share it. */
  k: string;
  /** Regional grid cell (3x3), -1 when unknown. */
  cx: number;
  cy: number;
  /** Visited (false: only an entrance to it is known). */
  v: boolean;
  side?: boolean;
  entry?: boolean;
  pit?: boolean;
  guild?: boolean;
  /** The district's boss is defeated. */
  clr?: boolean;
  /** A safe room has been seen there (this session). */
  safe?: boolean;
}

/** world_link_kind (dsystem.h). */
export const LinkKind = { TUNNEL: 0, ROAD: 1, WATERWAY: 2, CRAWLWAY: 3, STREET: 4, DESCENT: 5 } as const;

export interface WorldLink {
  a: number;
  /** -1 for a descent (its far end is on the next floor). */
  b: number;
  k: number;
  /** A descent's floor. */
  to?: number;
}

export interface WorldInfo {
  floor?: number;
  here?: number;
  /** Identifies the game (its birth time), for what the interface remembers. */
  game?: number;
  maps: WorldMap[];
  links: WorldLink[];
}

export interface CompanionInfo {
  name: string;
  kind: string;
  seen: boolean;
  health?: string;
  /** mon_dam_level_type: 0 healthy … 5 almost dead. */
  dam?: number;
  x?: number;
  y?: number;
  desc: string;
}

/** Interface extras for an inventory slot (dce-ui.cc). */
export interface ItemExtra {
  /** -1 unidentified, 0 common, 1 uncommon, 2 rare, 3 artefact, 4 unique. */
  r: number;
  /** The equipment slot it goes in (equipment_slot), 0 for none. */
  slot: number;
  /** The slot it is equipped in, 0 when not equipped. */
  on: number;
  /** Came out of a reward box. */
  box?: boolean;
  /** Reward boxes: grade and whether it has been opened. */
  grade?: number;
  opened?: boolean;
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
  crawler: CrawlerInfo | null;
  world: WorldInfo;
  companions: CompanionInfo[];
  /** Courier contracts and similar standing jobs. */
  contracts: AchievementInfo[];
  inv_extra: Record<string, ItemExtra>;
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
  crawler: null,
  world: { maps: [], links: [] },
  companions: [],
  contracts: [],
  inv_extra: {},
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
    crawler: parseCrawler(ui.crawler),
    world: {
      ...(ui.world && typeof ui.world === 'object' ? ui.world : {}),
      maps: Array.isArray(ui.world?.maps) ? ui.world.maps : [],
      links: Array.isArray(ui.world?.links) ? ui.world.links : [],
    },
    companions: Array.isArray(ui.companions) ? ui.companions : [],
    contracts: Array.isArray(ui.contracts) ? ui.contracts : [],
    inv_extra: ui.inv_extra && typeof ui.inv_extra === 'object' ? ui.inv_extra : {},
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

function parseCrawler(value: unknown): CrawlerInfo | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as Partial<CrawlerInfo>;
  return {
    active: !!c.active,
    occupation: typeof c.occupation === 'string' ? c.occupation : '',
    race: typeof c.race === 'string' ? c.race : '',
    cls: typeof c.cls === 'string' ? c.cls : '',
    attrs: Array.isArray(c.attrs) ? c.attrs.map(Number) : [],
    points: Number(c.points) || 0,
    alloc: !!c.alloc,
    floor: Number(c.floor) || 0,
    district: typeof c.district === 'string' ? c.district : '',
    safe: !!c.safe,
    skill_bonus: Array.isArray(c.skill_bonus) ? c.skill_bonus : [],
    use_based: c.use_based === true,
    pskills: Array.isArray(c.pskills) ? c.pskills : [],
    cskills: Array.isArray(c.cskills) ? c.cskills : [],
  };
}

/** The five attributes, in the order the engine sends them. */
export const ATTRIBUTES = [
  { key: 'STR', name: 'Strength' },
  { key: 'DEX', name: 'Dexterity' },
  { key: 'CON', name: 'Constitution' },
  { key: 'INT', name: 'Intelligence' },
  { key: 'CHA', name: 'Charisma' },
] as const;

/** Interface rarity: written label and colour token, by ItemExtra.r. */
export function rarityOf(r: number | undefined): { label: string; tone: string } {
  switch (r) {
    case 0:
      return { label: 'Common', tone: 'common' };
    case 1:
      return { label: 'Uncommon', tone: 'uncommon' };
    case 2:
      return { label: 'Rare', tone: 'rare' };
    case 3:
      return { label: 'Artefact', tone: 'artefact' };
    case 4:
      return { label: 'Unique', tone: 'unique' };
    default:
      return { label: 'Unidentified', tone: 'unknown' };
  }
}

/** equipment_slot (equipment-slot.h) names for the equipment grid. */
export const EquipSlot = {
  WEAPON: 1,
  OFFHAND: 2,
  BODY: 3,
  HELMET: 4,
  GLOVES: 5,
  BOOTS: 6,
  BARDING: 7,
  CLOAK: 8,
  RING: 9,
  AMULET: 10,
  GIZMO: 11,
} as const;

/** An engine event the interface animates (dce-ui.cc dce_ui_write_events). */
export type EngineEvent =
  | { t: 'dmg' | 'heal'; n: number; x: number; y: number; hostile: number }
  | { t: 'die'; x: number; y: number; name: string }
  | { t: 'feat'; k: 'trap' | 'door' | 'breach' | 'terrain'; x: number; y: number; name: string }
  | { t: 'boss'; mid: number; name: string; rank: string; x: number; y: number; threat: number }
  /** Cells creatures in view are winding up to strike (the whole current set). */
  | { t: 'warn'; cells: [number, number][] }
  | {
      t: 'box';
      grade: number;
      gname: string;
      cat: string;
      reason: string;
      tile: number[];
      items: { k: string; name: string; tile?: number[]; r?: number; got: boolean }[];
    };

/** A description the interface asked for (dce-ui.cc "ra_desc"). */
export interface ItemDescription {
  kind: 'item';
  slot?: number;
  floor?: number;
  name: string;
  tile: number[];
  r: number;
  eq: number;
  desc: string;
  extra: string;
  stats: [string, number][];
  vs?: string;
  vs_stats?: [string, number][];
  restrict: string[];
}

export interface MonsterDescription {
  name: string;
  /** mon_attitude_type: 0 hostile, 1 neutral, 2 strict neutral, 3 good neutral, 4 friendly. */
  att: number;
  hd: number;
  /** mon_threat_level_type: 0 trivial, 1 easy, 2 tough, 3 nasty, 4 undefined. */
  threat: number;
  dam: number;
  health: string;
  maxhp: string;
  speed: string;
  attrs: string[];
  companion?: boolean;
  candidate?: boolean;
  boss?: string;
  /** Survivor social stance (dce_att): 0 hostile, 1 wary, 2 neutral, 3 friendly, 4 allied, 5 surrendered. */
  stance?: number;
  /** What the crawler has learnt about it: [label, value]. */
  known?: [string, string][];
  /** Whether Talk has anything to offer now, and the options (label, skill/likelihood/cost). */
  talk?: boolean;
  talkopts?: [string, string][];
  desc: string;
}

export interface CellDescription {
  kind: 'cell';
  /** The cell asked about (map coordinates, as the client has them). */
  x: number;
  y: number;
  unknown?: boolean;
  feat?: string;
  visible?: boolean;
  dist?: number;
  mon?: MonsterDescription;
  items?: { name: string; tile: number[] }[];
}

export type Description = ItemDescription | CellDescription;
