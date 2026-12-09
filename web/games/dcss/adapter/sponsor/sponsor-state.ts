// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The sponsor's ledger (Milestone 04 experiment): what the player outside the
 * dungeon owns and owes, how the patrons regard them, and the crawlers they
 * backed. Kept in this browser's localStorage, per site address, like saves.
 *
 * A run's outcome is settled once: when the crawler leaves the Kettleworks
 * (down the Downshaft) or ends there (death, abandoned). The game reports the
 * run's state in the "dce" member of its interface data (dce.lua dce_ui).
 */

export type Patron = 'board' | 'lamp' | 'quay' | 'none';
export type Recruit = 'marrow' | 'ysolde' | 'pell';
export type Aid = 'schematics' | 'beacon' | 'escort' | 'warrant';
export type Fate = 'dead' | 'alive' | 'quit';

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
}

export interface Station {
  id: string;
  x: number;
  y: number;
  title: string;
  text: string;
  opts: { k: string; label: string; note: string; off: boolean }[];
}

export interface DceData {
  run?: RunSnapshot;
  events: RunEvent[];
  stations: Station[];
}

export interface Outcome {
  lines: string[];
  debt: number;
  credits: number;
  board: number;
  lamp: number;
  quay: number;
}

export interface RunRecord {
  id: number;
  name: string;
  patron: Patron;
  recruit: Recruit;
  aid: Aid;
  started: number;
  snapshot?: RunSnapshot;
  events?: RunEvent[];
  fate?: Fate;
  outcome?: Outcome;
}

export interface SponsorState {
  version: 1;
  runs: number;
  debt: number;
  credits: number;
  standing: { board: number; lamp: number; quay: number };
  /** A crawler who died in the Works: their cache waits for the next one. */
  memorial?: string;
  /** Crawlers in play, by character name. */
  active: Record<string, RunRecord>;
  /** Settled runs, newest last (at most 12). */
  history: RunRecord[];
}

export const RECRUITS: Record<
  Recruit,
  { name: string; species: string; background: string; weapon?: string }
> = {
  marrow: { name: 'Marrow', species: 'Mountain Dwarf', background: 'Fighter', weapon: 'war axe' },
  ysolde: { name: 'Ysolde', species: 'Human', background: 'Air Elementalist' },
  pell: { name: 'Pell', species: 'Kobold', background: 'Brigand' },
};

export const STORAGE_KEY = 'dce.sponsor.v1';

export function freshState(): SponsorState {
  return {
    version: 1,
    runs: 0,
    debt: 300,
    credits: 60,
    standing: { board: 0, lamp: 0, quay: 0 },
    active: {},
    history: [],
  };
}

export function loadState(storage: Pick<Storage, 'getItem'> | undefined): SponsorState {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return freshState();
    const parsed = JSON.parse(raw) as SponsorState;
    if (parsed?.version !== 1) return freshState();
    return { ...freshState(), ...parsed, standing: { ...freshState().standing, ...parsed.standing } };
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

const clamp = (n: number) => Math.max(-3, Math.min(3, n));

/** How the Lamplighters will greet the next crawler. */
export function lampFlag(state: SponsorState): 'hostile' | 'friendly' | '' {
  if (state.standing.lamp <= -2) return 'hostile';
  if (state.standing.lamp >= 2) return 'friendly';
  return '';
}

/** The ink story's input variables. */
export function storyVariables(state: SponsorState): Record<string, string | number | boolean> {
  const last = state.history[state.history.length - 1];
  return {
    runs: state.runs,
    debt: state.debt,
    credits: state.credits,
    board: state.standing.board,
    lamp: state.standing.lamp,
    quay: state.standing.quay,
    last: last?.snapshot?.core ?? (last ? 'none' : ''),
    last_name: last?.name ?? '',
    last_fate: last?.fate ?? '',
    crew_last: last?.snapshot?.crew ?? '',
    warrant: state.standing.board >= 2,
  };
}

/** The game's DCE_SPONSOR text for a new crawler. */
export function sponsorEnv(state: SponsorState, run: Pick<RunRecord, 'patron' | 'recruit' | 'aid'>): string {
  const parts = [`patron=${run.patron}`, `recruit=${run.recruit}`, `aid=${run.aid}`, `run=${state.runs + 1}`];
  const lamp = lampFlag(state);
  if (lamp) parts.push(`lamp=${lamp}`);
  if (state.memorial) parts.push(`memorial=${state.memorial.replace(/[;=]/g, '')}`);
  return parts.join(';');
}

/** A character name for the recruit that no saved character uses. */
export function crawlerName(recruit: Recruit, taken: readonly string[]): string {
  const base = RECRUITS[recruit].name;
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; i < 100; i++) if (!used.has(`${base}${i}`.toLowerCase())) return `${base}${i}`;
  return `${base}${Date.now() % 1000}`;
}

/** Starts a run: the crawler is staked. Returns the new state (input unchanged). */
export function beginRun(
  state: SponsorState,
  name: string,
  choice: Pick<RunRecord, 'patron' | 'recruit' | 'aid'>,
  now = Date.now(),
): SponsorState {
  const run: RunRecord = { id: state.runs + 1, name, started: now, ...choice };
  // The cache is offered to this crawler; it does not wait for another.
  return { ...state, runs: state.runs + 1, memorial: undefined, active: { ...state.active, [name]: run } };
}

/** Records the latest game report for a crawler in play. */
export function recordSnapshot(state: SponsorState, name: string, data: DceData): SponsorState {
  const run = state.active[name];
  if (!run || !data.run) return state;
  const next = { ...run, snapshot: data.run, events: data.events };
  return { ...state, active: { ...state.active, [name]: next } };
}

/** What a run's report means for the sponsor. */
export function outcomeOf(run: RunRecord, fate: Fate | undefined): Outcome {
  const s = run.snapshot ?? {};
  const o: Outcome = { lines: [], debt: 0, credits: 0, board: 0, lamp: 0, quay: 0 };
  const patron = run.patron;
  switch (s.core) {
    case 'sent_board':
      o.board += 2;
      if (patron === 'board') {
        o.debt -= 250;
        o.lines.push('The Assay Board took the Heartstone and paid 250 crowns against your debt.');
      } else {
        o.credits += 150;
        o.lines.push('The Assay Board paid 150 crowns for a Heartstone it never contracted.');
      }
      if (s.promise === 'lamp') {
        o.lamp -= 3;
        o.lines.push('The Lamplighters were promised that Heartstone. They will not forget.');
      } else if (patron === 'lamp') {
        o.lamp -= 1;
        o.lines.push('Orrin Lisk heard where his Heartstone went.');
      }
      break;
    case 'sent_lamp':
      o.lamp += 2;
      o.board -= 1;
      o.credits += patron === 'lamp' ? 200 : 120;
      o.lines.push(`The Lamplighters paid ${patron === 'lamp' ? 200 : 120} crowns for the Heartstone.`);
      if (patron === 'board') {
        o.board -= 1;
        o.lines.push('The Board knows its contract was sold out from under it.');
      }
      break;
    case 'vented':
      o.quay += 2;
      o.board -= 1;
      if (patron === 'quay') {
        o.debt -= 150;
        o.lines.push('The Quay folk passed the hat: 150 crowns off your debt. The river runs clear.');
      } else {
        o.credits += 40;
        o.lines.push('The river runs clear. The Quay folk left 40 crowns on your step.');
      }
      o.lines.push('The Assay Board lost its reactor and blames you.');
      break;
    case 'attuned':
      if (patron !== 'none') o[patron] -= 1;
      o.lines.push('Your crawler kept the Heartstone for themselves. Nobody paid you.');
      break;
    case 'primed':
      if (patron !== 'none') o[patron] -= 1;
      o.lines.push('The Heartstone was loose in the Works and never reached the lift.');
      break;
    default:
      if (patron !== 'none') o[patron] -= 1;
      o.lines.push('The Heartstone stayed in its cage. Your patron is disappointed.');
  }
  if (s.crew === 'gone') {
    o.lamp -= 2;
    o.lines.push('The Lamplighter crew died in the Works. Their friends know whose crawler was there.');
  }
  if (s.captive) {
    o.lamp += 1;
    o.lines.push('Nell Cask came home. The Lamplighters owe you for that.');
  }
  if (fate === 'dead' && s.left !== true) {
    o.credits -= 20;
    o.lines.push(`${run.name} died in the Works. The burial levy is 20 crowns.`);
  } else if (fate === 'quit') {
    o.lines.push(`${run.name} gave up the writ.`);
  } else if (s.left) {
    o.lines.push(`${run.name} went on past the Downshaft.`);
  }
  return o;
}

/**
 * Settles a crawler's run: on leaving the Works (fate undefined), death or
 * abandonment. Settling twice does nothing; a later death of a crawler who
 * already left only updates their fate.
 */
export function settleRun(state: SponsorState, name: string, fate?: Fate): SponsorState {
  const active = state.active[name];
  if (active) {
    if (!fate && !active.snapshot?.left) return state;
    const outcome = outcomeOf(active, fate);
    const record: RunRecord = { ...active, fate: fate ?? 'alive', outcome };
    const rest = { ...state.active };
    delete rest[name];
    const next: SponsorState = {
      ...state,
      active: rest,
      history: [...state.history, record].slice(-12),
      debt: Math.max(0, state.debt + outcome.debt),
      credits: Math.max(0, state.credits + outcome.credits),
      standing: {
        board: clamp(state.standing.board + outcome.board),
        lamp: clamp(state.standing.lamp + outcome.lamp),
        quay: clamp(state.standing.quay + outcome.quay),
      },
    };
    if (fate === 'dead' && !active.snapshot?.left) next.memorial = name;
    return next;
  }
  // Already settled (left the Works): a later fate only updates the record.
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

/** Parses the "dce" member of the interface data (JSON text from dce.lua). */
export function parseDce(text: unknown): DceData | null {
  if (typeof text !== 'string' || !text) return null;
  try {
    const raw = JSON.parse(text) as Partial<DceData>;
    return {
      run: raw.run && typeof raw.run === 'object' ? raw.run : undefined,
      events: Array.isArray(raw.events) ? raw.events : [],
      stations: Array.isArray(raw.stations) ? raw.stations : [],
    };
  } catch {
    return null;
  }
}
