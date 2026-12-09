// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The sponsor's ledger (Milestones 04–05, experiment): the player is a
 * sponsor of crawlers who are already in the dungeon. Kept in this browser's
 * localStorage, per site address, like saves.
 *
 * Milestone 05 model (grounded in the reference's sponsorship: an auction for
 * a crawler's sponsor slot, popularity-driven prices, expensive boxes, notes
 * that may only hint, rival sponsors with their own agendas):
 * - The roster lists Earth-origin crawlers with their views, record and
 *   circumstances. A rival sponsor may be bidding for one.
 * - The player bids for the slot (below/standard/above the fee; a higher bid
 *   makes later boxes cheaper), may add an opening gift and a vague note. Out-
 *   bid, the crawler signs with the rival. Winning, a rival still co-sponsors.
 * - In the dungeon the player controls the crawler. Deeds raise views; views
 *   earn box tokens (dce.lua); the player spends credits on boxes.
 * - The run settles from what the crawler actually did (the engine's report),
 *   not from what the sponsor asked: commission on views gained, the note
 *   honoured or not, rivals pleased or not, factions' regard, who died.
 *   Leaving the Kettleworks settles its chapter; the end of the game (death,
 *   quitting, leaving the dungeon) settles the rest.
 */

export type Background = 'electrician' | 'plumber' | 'nurse';
export type Rival = 'board' | 'lamp' | 'quay';
export type Bid = 'below' | 'standard' | 'above';
export type Note = '' | 'spectacle' | 'lift' | 'cold' | 'cells';
export type Gift = 'none' | 'schematics' | 'beacon' | 'escort' | 'warrant';
export type Fate = 'dead' | 'alive' | 'quit' | 'out';
export type CrawlerStatus = 'available' | 'rival' | 'yours' | 'dead' | 'out';

export interface RunEvent {
  id: string;
  text: string;
  from: string;
}

/** dce.lua's "run" object. */
export interface RunSnapshot {
  patron?: string;
  recruit?: string;
  aid?: string;
  core?: string;
  power?: boolean;
  gallery?: string;
  cells?: string;
  archive?: string;
  captive?: boolean;
  promise?: string;
  rig?: string;
  manual?: string;
  log?: boolean;
  crew?: string;
  left?: boolean;
  mapped?: boolean;
  here?: boolean;
  objective?: string;
  // Milestone 05
  crawler?: string;
  bg?: string;
  /** The crawler's Earth trade as the game shows it. */
  title?: string;
  rival?: string;
  note?: string;
  views?: number;
  views0?: number;
  tokens?: number;
  boxes_sent?: number;
  exceptional?: string;
  ask?: string;
  nell?: string;
  nell_blame?: string;
  crew_dead?: number;
  crew_killed?: number;
  cells_by?: string;
  escort?: string;
  archive_how?: string;
  sedated?: boolean;
  kills?: number;
  conduct_kills?: number;
  best_chain?: number;
  big?: number;
  hazard?: string;
  ach?: string[];
}

export interface Station {
  id: string;
  x: number;
  y: number;
  title: string;
  text: string;
  opts: { k: string; label: string; note: string; off: boolean }[];
}

export interface BoxOffer {
  id: string;
  label: string;
  note: string;
  cost: number;
  asked: boolean;
  special: boolean;
}

export interface DceData {
  run?: RunSnapshot;
  events: RunEvent[];
  stations: Station[];
  boxes: BoxOffer[];
}

export interface Outcome {
  lines: string[];
  credits: number;
  board: number;
  lamp: number;
  quay: number;
  views: number;
}

export interface Crawler {
  id: string;
  name: string;
  surname: string;
  bg: Background;
  circ: string[];
  views: number;
  record: string[];
  status: CrawlerStatus;
  /** A rival sponsor bidding for (or holding) this crawler's slot. */
  rival?: { who: Rival; bid: number };
}

export interface RunRecord {
  id: number;
  /** Character name (the crawler's first name, made unique). */
  name: string;
  crawler: string;
  bg: Background;
  bid: Bid;
  paid: number;
  gift: Gift;
  note: Note;
  rival?: Rival;
  started: number;
  spent: number;
  /**
   * Boxes charged to the ledger, by the game's purchase number (its count of
   * boxes sent). A game resumed from an earlier save no longer has the later
   * ones: those are refunded (reconcileBoxes).
   */
  charges?: { seq: number; price: number }[];
  snapshot?: RunSnapshot;
  events?: RunEvent[];
  /** Settled when the crawler left the Kettleworks (the run goes on). */
  chapter?: Outcome;
  fate?: Fate;
  outcome?: Outcome;
}

export interface SponsorState {
  version: 2;
  runs: number;
  credits: number;
  /** How the Works' factions regard the player's crawlers, −3..3. */
  standing: { board: number; lamp: number; quay: number };
  /** A crawler who died in the Works: their cache waits for the next one. */
  memorial?: string;
  roster: Crawler[];
  /** Crawlers in play, by character name. */
  active: Record<string, RunRecord>;
  /** Settled runs, newest last (at most 12). */
  history: RunRecord[];
  /** What happened to the other crawlers since the last visit. */
  news: string[];
  seq: number;
}

export const STORAGE_KEY = 'dce.sponsor.v1';

export const BACKGROUNDS: Record<Background, { title: string; brings: string }> = {
  electrician: {
    title: 'Electrician',
    brings: 'Reads live wiring and knows current runs through water. Can bypass locks and hot-wire machines.',
  },
  plumber: {
    title: 'Plumber',
    brings: 'Knows valves, pumps and pressure. Works the pumps by hand, floods drains, opens valves quietly.',
  },
  nurse: {
    title: 'ER Nurse',
    brings: 'Knows every potion on sight. Can stabilise the injured and sedate a caged beast.',
  },
};

export const CIRCUMSTANCES: Record<string, string> = {
  rod: 'Carries a lightning rod taken from a dead crawler.',
  phial: 'Pocketed a phial of floods upstairs.',
  shears: 'Kept a spare potion of heal wounds from the first floor.',
  crew_debt: 'Owes the Lamplighter crew. They will not be friendly.',
  crew_friend: 'Set a Lamplighter’s broken arm. The crew will hold fire.',
  permit: 'Has an Assay Board work permit: it opens the sealed archive.',
};

export const RIVALS: Record<Rival, { name: string; wants: string }> = {
  board: { name: 'Assay Board', wants: 'the Heartstone sent up the freight lift to them' },
  lamp: { name: 'Lamplighters’ fund', wants: 'their crew safe and the Heartstone at their drop' },
  quay: { name: 'Quay Mutual', wants: 'the reactor vented before it poisons the river' },
};

export const GIFTS: Record<Gift, { label: string; cost: number; text: string }> = {
  none: { label: 'No opening gift', cost: 0, text: '' },
  schematics: { label: 'Schematics', cost: 20, text: 'Full map of the Works; every control labelled.' },
  beacon: { label: 'Supply beacon', cost: 25, text: 'A crate on call at the arrival pad. Loud.' },
  escort: { label: 'Escort', cost: 25, text: 'Tobin Reeve, a Quay warden, walks in beside them.' },
  warrant: { label: 'Board warrant', cost: 30, text: 'A code that opens the sealed archive quietly.' },
};

/** Notes are vague by rule: the crawler may read them however they like. */
export const NOTES: Record<Note, string> = {
  '': 'No note',
  spectacle: '“Make them remember you.”',
  lift: '“Up is good.”',
  cold: '“Quiet the heart.”',
  cells: '“Someone is waiting below.”',
};

export const BIDS: Record<Bid, { label: string; factor: number; boxes: number }> = {
  below: { label: 'Below the fee', factor: 0.75, boxes: 1.25 },
  standard: { label: 'The fee', factor: 1, boxes: 1 },
  above: { label: 'Above the fee', factor: 1.5, boxes: 0.75 },
};

const NAME_POOL: Record<Background, [string, string][]> = {
  electrician: [
    ['Rosa', 'Delgado'],
    ['Imre', 'Kovač'],
    ['Lena', 'Brandt'],
    ['Joel', 'Mensah'],
  ],
  plumber: [
    ['Tom', 'Hale'],
    ['Dara', 'Quinn'],
    ['Vik', 'Patel'],
    ['Nico', 'Ferro'],
  ],
  nurse: [
    ['Amara', 'Osei'],
    ['Wen', 'Li'],
    ['Pia', 'Lund'],
    ['Sam', 'Okafor'],
  ],
};

const DEFAULT_CIRC: Record<Background, string[][]> = {
  electrician: [['rod'], ['rod', 'permit'], ['rod', 'crew_debt']],
  plumber: [['phial', 'crew_debt'], ['phial'], ['phial', 'crew_friend']],
  nurse: [['shears', 'crew_friend'], ['shears'], ['shears', 'permit']],
};

const ORIGINS: Record<Background, string[]> = {
  electrician: [
    'Was rewiring a parking garage when the floor opened.',
    'Fell through a substation floor on a night call.',
  ],
  plumber: [
    'Was under a sink in a basement flat when the ground went.',
    'Came down with a flooded boiler room.',
  ],
  nurse: [
    'Was halfway through a night shift in A&E.',
    'Was carrying a patient’s chart when the lights went out.',
  ],
};

/** Small deterministic hash for roster drift and rival choice. */
function mix(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100000;
}

export function fee(crawler: Pick<Crawler, 'views'>): number {
  return 40 + Math.floor(Math.max(0, crawler.views) / 10);
}

export function bidAmount(crawler: Pick<Crawler, 'views'>, bid: Bid): number {
  return Math.round(fee(crawler) * BIDS[bid].factor);
}

export function boxPrice(run: Pick<RunRecord, 'bid'> | undefined, base: number): number {
  return Math.round(base * (run ? BIDS[run.bid].boxes : 1));
}

const clamp = (n: number) => Math.max(-3, Math.min(3, n));

/** A rival's bid for a crawler, shaped by how that rival regards the player. */
function rivalFor(state: Pick<SponsorState, 'standing' | 'runs'>, c: Crawler): Crawler['rival'] {
  const roll = mix(c.id, state.runs, c.views);
  if (roll % 4 === 0) return undefined;
  const order: Rival[] = ['board', 'lamp', 'quay'];
  const who = order[roll % 3] as Rival;
  const regard = state.standing[who];
  // A rival who likes the player's crawlers lets them have this one.
  if (regard >= 2) return undefined;
  let factor = 0.9 + (roll % 6) * 0.1;
  // A rival the player's crawlers crossed bids harder.
  if (regard < 0) factor += 0.2 * -regard;
  return { who, bid: Math.round(fee(c) * factor) };
}

function newCrawler(bg: Background, index: number, seq: number): Crawler {
  const pool = NAME_POOL[bg];
  const [name, surname] = pool[index % pool.length] as [string, string];
  const circ = DEFAULT_CIRC[bg][index % 3] as string[];
  const origin = ORIGINS[bg][index % ORIGINS[bg].length] as string;
  return {
    id: `${bg}-${seq}`,
    name,
    surname,
    bg,
    circ: [...circ],
    views: 40 + ((index * 37 + seq * 11) % 90),
    record: [origin],
    status: 'available',
  };
}

export function initialRoster(): Crawler[] {
  const roster = [newCrawler('electrician', 0, 1), newCrawler('plumber', 0, 2), newCrawler('nurse', 0, 3)];
  roster[0]!.views = 120;
  roster[0]!.record.push('Took a dead crawler’s lightning rod on the stairs.');
  roster[1]!.views = 60;
  roster[1]!.record.push('Owes the Lamplighters for a rope out of a flooded pit.');
  roster[2]!.views = 90;
  roster[2]!.record.push('Set a Lamplighter’s broken arm on the way down.');
  return roster;
}

export function freshState(): SponsorState {
  const state: SponsorState = {
    version: 2,
    runs: 0,
    credits: 200,
    standing: { board: 0, lamp: 0, quay: 0 },
    roster: initialRoster(),
    active: {},
    history: [],
    news: [],
    seq: 3,
  };
  state.roster = state.roster.map((c) => ({ ...c, rival: rivalFor(state, c) }));
  return state;
}

export function loadState(storage: Pick<Storage, 'getItem'> | undefined): SponsorState {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return freshState();
    const parsed = JSON.parse(raw) as Partial<SponsorState> & { version?: number };
    if (parsed?.version === 2) {
      const base = freshState();
      return {
        ...base,
        ...parsed,
        version: 2,
        standing: { ...base.standing, ...parsed.standing },
        roster: Array.isArray(parsed.roster) && parsed.roster.length ? parsed.roster : base.roster,
        active: parsed.active ?? {},
        history: parsed.history ?? [],
        news: parsed.news ?? [],
      };
    }
    if (parsed?.version === 1) {
      // Milestone 04 ledger: keep the money, regard and memorial.
      const base = freshState();
      const old = parsed as unknown as {
        credits?: number;
        standing?: SponsorState['standing'];
        memorial?: string;
      };
      return {
        ...base,
        credits: Math.max(base.credits, old.credits ?? 0),
        standing: { ...base.standing, ...old.standing },
        memorial: old.memorial,
      };
    }
    return freshState();
  } catch {
    return freshState();
  }
}

export function saveState(storage: Pick<Storage, 'setItem'> | undefined, state: SponsorState): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the ledger is a convenience, the game goes on.
  }
}

/** How the Lamplighters will greet the next crawler (their regard). */
export function lampFlag(state: SponsorState): 'hostile' | 'friendly' | '' {
  if (state.standing.lamp <= -2) return 'hostile';
  if (state.standing.lamp >= 2) return 'friendly';
  return '';
}

export interface Offer {
  bid: Bid;
  gift: Gift;
  note: Note;
}

/** Gifts the player may send with this crawler (some need a faction's regard). */
export function giftAvailable(state: SponsorState, gift: Gift): boolean {
  if (gift === 'warrant') return state.standing.board >= 2;
  if (gift === 'escort') return state.standing.quay >= 0;
  return true;
}

export function offerCost(crawler: Crawler, offer: Offer): number {
  return bidAmount(crawler, offer.bid) + GIFTS[offer.gift].cost;
}

export type AuctionResult =
  | { won: true; state: SponsorState; run: RunRecord; text: string }
  | { won: false; state: SponsorState; text: string };

/** A character name for the crawler that no saved character uses. */
export function crawlerName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) if (!used.has(`${base}${i}`.toLowerCase())) return `${base}${i}`;
  return `${base}${Date.now() % 1000}`;
}

/**
 * The auction for a crawler's sponsor slot. Outbid (or a tie), the crawler
 * signs with the rival and the player pays nothing. Otherwise the player pays
 * the bid and the gift; a rival who bid keeps the second slot (co-sponsor).
 */
export function auction(
  state: SponsorState,
  crawlerId: string,
  offer: Offer,
  taken: readonly string[],
  now = Date.now(),
): AuctionResult {
  const crawler = state.roster.find((c) => c.id === crawlerId);
  if (!crawler || crawler.status !== 'available') {
    return { won: false, state, text: 'That slot is not open.' };
  }
  const bid = bidAmount(crawler, offer.bid);
  const cost = offerCost(crawler, offer);
  if (cost > state.credits) return { won: false, state, text: 'You cannot cover that offer.' };
  if (!giftAvailable(state, offer.gift))
    return { won: false, state, text: 'That gift is not available to you.' };
  const rival = crawler.rival;
  if (rival && bid <= rival.bid) {
    const roster = state.roster.map((c) => (c.id === crawlerId ? { ...c, status: 'rival' as const } : c));
    return {
      won: false,
      state: { ...state, roster },
      text: `${RIVALS[rival.who].name} bid ${rival.bid} cr. ${crawler.name} signs with them.`,
    };
  }
  const name = crawlerName(crawler.name, taken);
  const run: RunRecord = {
    id: state.runs + 1,
    name,
    crawler: crawler.id,
    bg: crawler.bg,
    bid: offer.bid,
    paid: cost,
    gift: offer.gift,
    note: offer.note,
    rival: rival?.who,
    started: now,
    spent: 0,
  };
  const roster = state.roster.map((c) => (c.id === crawlerId ? { ...c, status: 'yours' as const } : c));
  const next: SponsorState = {
    ...state,
    runs: state.runs + 1,
    credits: state.credits - cost,
    roster,
    // The cache is offered to this crawler; it does not wait for another.
    memorial: undefined,
    active: { ...state.active, [name]: run },
  };
  const text = rival
    ? `You won the slot at ${bid} cr. ${RIVALS[rival.who].name} takes the second slot.`
    : `You won the slot at ${bid} cr.`;
  return { won: true, state: next, run, text };
}

/** The game's DCE_SPONSOR text for a new crawler. */
export function sponsorEnv(state: SponsorState, run: RunRecord, memorial = state.memorial): string {
  const c = state.roster.find((x) => x.id === run.crawler);
  const parts = [
    `crawler=${run.crawler}`,
    `bg=${run.bg}`,
    `circ=${(c?.circ ?? []).join(',')}`,
    `views=${c?.views ?? 0}`,
    `aid=${run.gift === 'none' ? '' : run.gift}`,
    `note=${run.note}`,
    `rival=${run.rival ?? ''}`,
    `bid=${run.bid}`,
    `run=${run.id}`,
  ];
  const lamp = lampFlag(state);
  if (lamp) parts.push(`lamp=${lamp}`);
  if (memorial) parts.push(`memorial=${memorial.replace(/[;=]/g, '')}`);
  return parts.join(';');
}

/** Records the latest game report for a crawler in play. */
export function recordSnapshot(state: SponsorState, name: string, data: DceData): SponsorState {
  const run = state.active[name];
  if (!run || !data.run) return state;
  const next = { ...run, snapshot: data.run, events: data.events };
  return { ...state, active: { ...state.active, [name]: next } };
}

/**
 * The sponsor paid for a box the game delivered. `seq` is the game's purchase
 * number: the same purchase is never charged twice.
 */
export function chargeBox(state: SponsorState, name: string, base: number, seq?: number): SponsorState {
  const run = state.active[name];
  if (run && seq !== undefined && run.charges?.some((c) => c.seq === seq)) return state;
  const price = boxPrice(run, base);
  const credits = Math.max(0, state.credits - price);
  if (!run) return { ...state, credits };
  const charges = seq !== undefined ? [...(run.charges ?? []), { seq, price }] : run.charges;
  return {
    ...state,
    credits,
    active: {
      ...state.active,
      [name]: { ...run, spent: run.spent + price, ...(charges ? { charges } : {}) },
    },
  };
}

/**
 * The game reports how many boxes it has delivered (`sent`). Purchases the
 * ledger charged beyond that were lost when the game resumed from an earlier
 * save (a closed tab, a crash): refund them, so the sponsor never pays for a
 * box the crawler does not have.
 */
export function reconcileBoxes(
  state: SponsorState,
  name: string,
  sent: number,
): { state: SponsorState; refunded: number } {
  const run = state.active[name];
  const lost = run?.charges?.filter((c) => c.seq > sent) ?? [];
  if (!run || lost.length === 0) return { state, refunded: 0 };
  const refunded = lost.reduce((sum, c) => sum + c.price, 0);
  const charges = run.charges!.filter((c) => c.seq <= sent);
  return {
    state: {
      ...state,
      credits: state.credits + refunded,
      active: { ...state.active, [name]: { ...run, spent: Math.max(0, run.spent - refunded), charges } },
    },
    refunded,
  };
}

/** Whether the crawler did what the sponsor's note hinted at. */
export function noteHonoured(note: Note, s: RunSnapshot): boolean {
  switch (note) {
    case 'spectacle':
      return (s.conduct_kills ?? 0) > 0 || (s.big ?? 0) > 0 || (s.ach?.length ?? 0) >= 4;
    case 'lift':
      return s.core === 'sent_board' || s.core === 'sent_lamp';
    case 'cold':
      return s.core === 'vented';
    case 'cells':
      return s.nell === 'free';
    default:
      return false;
  }
}

/** The Works chapter: what the crawler's deeds in the Kettleworks mean. */
export function worksOutcome(run: RunRecord): Outcome {
  const s = run.snapshot ?? {};
  const o: Outcome = { lines: [], credits: 0, board: 0, lamp: 0, quay: 0, views: 0 };
  const gained = Math.max(0, (s.views ?? 0) - (s.views0 ?? 0));
  o.views = gained;
  const commission = Math.floor(gained / 4);
  if (commission > 0) {
    o.credits += commission;
    o.lines.push(`${run.name} drew ${gained} new views. Your commission: ${commission} cr.`);
  } else {
    o.lines.push(`${run.name} drew no new audience.`);
  }
  switch (s.core) {
    case 'sent_board':
      o.board += 2;
      o.lines.push('The Assay Board got its Heartstone.');
      if (s.promise === 'lamp') {
        o.lamp -= 3;
        o.lines.push('The Lamplighters were promised that Heartstone. They will not forget.');
      }
      break;
    case 'sent_lamp':
      o.lamp += 2;
      o.board -= 1;
      o.lines.push('The Lamplighters got the Heartstone. The Board knows who sent it.');
      break;
    case 'vented':
      o.quay += 2;
      o.board -= 1;
      o.lines.push('The reactor went cold. The river runs clear; the Board lost its reactor.');
      break;
    case 'attuned':
      o.lines.push(`${run.name} kept the Heartstone's power for themselves.`);
      break;
    case 'primed':
      o.lines.push('The Heartstone was loose in the Works and never reached the lift.');
      break;
    default:
      o.lines.push('The Heartstone stayed in its cage.');
  }
  // Rival co-sponsor: pleased only by the deed it wanted.
  if (run.rival) {
    const pleased =
      (run.rival === 'board' && s.core === 'sent_board') ||
      (run.rival === 'quay' && s.core === 'vented') ||
      (run.rival === 'lamp' && s.core === 'sent_lamp' && (s.crew_killed ?? 0) === 0);
    o[run.rival] += pleased ? 1 : -1;
    o.lines.push(
      pleased
        ? `${RIVALS[run.rival].name} got what it wanted from your crawler.`
        : `${RIVALS[run.rival].name} did not get ${RIVALS[run.rival].wants}.`,
    );
  }
  // The crew: blamed only for deaths the crawler caused.
  if ((s.crew_killed ?? 0) > 0) {
    o.lamp -= 2;
    o.lines.push(`${run.name} killed Lamplighters (${s.crew_killed}). Their friends know.`);
  } else if ((s.crew_dead ?? 0) > 0) {
    o.lines.push('Lamplighters died in the Works, not by your crawler’s hand.');
  }
  if (s.nell === 'free') {
    o.lamp += 1;
    o.lines.push('Nell Cask walked free. The Lamplighters owe you for that.');
  } else if (s.nell === 'dead' && s.nell_blame === 'crawler') {
    o.lamp -= 1;
    o.lines.push('Nell Cask died because of your crawler.');
  }
  if (run.note) {
    if (noteHonoured(run.note, s)) {
      o.credits += 40;
      o.lines.push(`Your note ${NOTES[run.note]} was answered. The audience noticed: +40 cr.`);
    } else {
      o.lines.push(`Your note ${NOTES[run.note]} went unanswered. ${run.name} had their own ideas.`);
    }
  }
  return o;
}

const FATE_STATUS: Record<Fate, CrawlerStatus> = { dead: 'dead', alive: 'yours', quit: 'out', out: 'out' };

function applyOutcome(state: SponsorState, o: Outcome): SponsorState {
  return {
    ...state,
    credits: Math.max(0, state.credits + o.credits),
    standing: {
      board: clamp(state.standing.board + o.board),
      lamp: clamp(state.standing.lamp + o.lamp),
      quay: clamp(state.standing.quay + o.quay),
    },
  };
}

function updateCrawler(
  state: SponsorState,
  run: RunRecord,
  status: CrawlerStatus,
  line?: string,
): SponsorState {
  const views = run.snapshot?.views;
  const roster = state.roster.map((c) => {
    if (c.id !== run.crawler) return c;
    const record = line ? [...c.record, line].slice(-4) : c.record;
    return { ...c, status, views: typeof views === 'number' ? views : c.views, record };
  });
  return { ...state, roster };
}

/** One line for the crawler's public record. */
function recordLine(run: RunRecord, fate?: Fate): string {
  const s = run.snapshot ?? {};
  const bits: string[] = [];
  if ((s.conduct_kills ?? 0) > 0) bits.push(`killed ${s.conduct_kills} through the water`);
  if ((s.big ?? 0) > 0) bits.push('felled something far bigger');
  const core: Record<string, string> = {
    sent_board: 'sent the Heartstone to the Board',
    sent_lamp: 'sent the Heartstone to the Lamplighters',
    vented: 'vented the reactor',
    attuned: 'bonded with the Heartstone',
  };
  if (s.core && core[s.core]) bits.push(core[s.core] as string);
  if (s.nell === 'free') bits.push('freed Nell Cask');
  const tail =
    fate === 'dead' ? ' Died in the dungeon.' : fate === 'out' || fate === 'quit' ? ' Left the show.' : '';
  return `${bits.length ? `In the Kettleworks: ${bits.join(', ')}.` : 'Got through the Kettleworks.'}${tail}`;
}

/**
 * Settles a crawler's run. Without a fate: the crawler left the Kettleworks
 * (the Works chapter settles; the run stays active). With a fate (death,
 * quitting, leaving the dungeon): the run ends. Settling twice does nothing.
 */
export function settleRun(state: SponsorState, name: string, fate?: Exclude<Fate, 'alive'>): SponsorState {
  const run = state.active[name];
  if (!run) {
    // Old records: a later fate only updates the record.
    if (fate) {
      const index = state.history.findIndex((r) => r.name === name && r.fate === 'alive');
      if (index >= 0) {
        const history = state.history.slice();
        history[index] = { ...(history[index] as RunRecord), fate };
        return { ...state, history };
      }
    }
    return state;
  }
  if (!fate) {
    if (!run.snapshot?.left || run.chapter) return state;
    const chapter = worksOutcome(run);
    let next = applyOutcome(state, chapter);
    next = updateCrawler(next, run, 'yours', recordLine(run));
    return { ...next, active: { ...next.active, [name]: { ...run, chapter } } };
  }
  // The end of the run.
  let outcome: Outcome;
  if (run.chapter) {
    const s = run.snapshot ?? {};
    const already = run.chapter.views + (s.views0 ?? 0);
    const later = Math.max(0, (s.views ?? 0) - already);
    const commission = Math.floor(later / 4);
    outcome = { lines: [], credits: commission, board: 0, lamp: 0, quay: 0, views: later };
    if (later) outcome.lines.push(`${run.name} drew ${later} more views beyond the Works: ${commission} cr.`);
  } else {
    outcome = worksOutcome(run);
  }
  if (fate === 'dead') outcome.lines.push(`${run.name} died. Their slot closes.`);
  else if (fate === 'quit') outcome.lines.push(`${run.name} gave up.`);
  else outcome.lines.push(`${run.name} left the dungeon.`);
  let next = applyOutcome(state, outcome);
  const record: RunRecord = { ...run, fate, outcome };
  next = updateCrawler(next, run, FATE_STATUS[fate], run.chapter ? undefined : recordLine(run, fate));
  const rest = { ...next.active };
  delete rest[name];
  next = { ...next, active: rest, history: [...next.history, record].slice(-12) };
  if (fate === 'dead' && !run.snapshot?.left) next.memorial = run.name;
  return drift(next);
}

/**
 * Between runs the other crawlers keep crawling: their views grow, rivals
 * bid again, and the dead or departed are replaced by new arrivals.
 */
/** 'an electrician', 'a plumber'. */
function article(title: string): string {
  const t = /^[A-Z]{2}/.test(title) ? title : title.toLowerCase();
  return `${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t}`;
}

export function drift(state: SponsorState): SponsorState {
  const news: string[] = [];
  let seq = state.seq;
  const roster = state.roster.map((c, index) => {
    if (c.status === 'yours') return c;
    if (c.status === 'dead' || c.status === 'out') {
      seq += 1;
      // A new arrival never reuses the departed crawler's name or a name
      // already on the roster.
      const used = new Set(state.roster.map((r) => r.name));
      const pool = NAME_POOL[c.bg].length;
      let pick = seq;
      for (let k = 0; k < pool; k++) {
        const [candidate] = NAME_POOL[c.bg][(seq + k) % pool] as [string, string];
        if (!used.has(candidate)) {
          pick = seq + k;
          break;
        }
      }
      const fresh = newCrawler(c.bg, pick, seq);
      news.push(`${fresh.name} ${fresh.surname}, ${article(BACKGROUNDS[c.bg].title)}, is new on the roster.`);
      return { ...fresh, rival: rivalFor(state, fresh) };
    }
    const roll = mix(c.id, state.runs, index);
    const gain = 15 + (roll % 45);
    const moved: Crawler = { ...c, views: c.views + gain, status: 'available' };
    if (gain > 45) {
      moved.record = [...c.record, 'Had a good week on the feeds.'].slice(-4);
      news.push(`${c.name} ${c.surname} had a good week: +${gain} views.`);
    }
    return { ...moved, rival: rivalFor(state, moved) };
  });
  return { ...state, roster, seq, news };
}

/** The ink story's input variables (the news of the last run). */
export function storyVariables(state: SponsorState): Record<string, string | number | boolean> {
  const last = state.history[state.history.length - 1];
  const s = last?.snapshot ?? {};
  return {
    runs: state.runs,
    credits: state.credits,
    last: s.core ?? (last ? 'none' : ''),
    last_name: last?.name ?? '',
    last_fate: last?.fate ?? '',
    gained: last?.outcome ? Math.max(0, (s.views ?? 0) - (s.views0 ?? 0)) : 0,
    crew_killed: s.crew_killed ?? 0,
  };
}

/** Parses the "dce" member of the interface data (JSON text from dce.lua). */
export function parseDce(text: unknown): DceData | null {
  if (typeof text !== 'string' || !text) return null;
  try {
    const raw = JSON.parse(text) as Partial<DceData>;
    return {
      run: raw.run && typeof raw.run === 'object' ? raw.run : undefined,
      events: Array.isArray(raw.events) ? raw.events : [],
      stations: Array.isArray(raw.stations) ? raw.stations : [],
      boxes: Array.isArray(raw.boxes) ? raw.boxes : [],
    };
  } catch {
    return null;
  }
}
