import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Story } from 'inkjs';
import {
  BIDS,
  STORAGE_KEY,
  auction,
  bidAmount,
  boxPrice,
  chargeBox,
  crawlerName,
  drift,
  freshState,
  loadState,
  noteHonoured,
  parseDce,
  reconcileBoxes,
  recordSnapshot,
  saveState,
  settleRun,
  sponsorEnv,
  storyVariables,
  worksOutcome,
  type Crawler,
  type DceData,
  type Offer,
  type RunRecord,
  type SponsorState,
} from '../adapter/sponsor/sponsor-state.ts';
import { compileSponsorInk } from '../scripts/compile-ink.mjs';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
};

const report = (run: DceData['run']): DceData => ({ run, events: [], stations: [], boxes: [] });

/** A state where the given crawler has no rival bid (the slot is ours at any bid). */
function open(state: SponsorState, id: string, rival?: Crawler['rival']): SponsorState {
  return { ...state, roster: state.roster.map((c) => (c.id === id ? { ...c, rival } : c)) };
}

const OFFER: Offer = { bid: 'standard', gift: 'none', note: '' };

/** Wins a slot, reports a run state and (optionally) settles it. */
function play(
  state: SponsorState,
  id: string,
  run: DceData['run'],
  fate?: 'dead' | 'quit' | 'out',
  offer: Offer = OFFER,
) {
  const result = auction(open(state, id), id, offer, [], 1);
  if (!result.won) throw new Error(result.text);
  const name = result.run.name;
  let s = recordSnapshot(result.state, name, report(run));
  s = settleRun(s, name);
  if (fate) s = settleRun(s, name, fate);
  return { name, run: result.run, state: s };
}

const first = (s: SponsorState, bg: string) => s.roster.find((c) => c.bg === bg) as Crawler;

describe('sponsor ledger (Milestone 05)', () => {
  it('starts with a roster of Earth-origin crawlers, one of each background', () => {
    const s = freshState();
    expect(s.roster.map((c) => c.bg).sort()).toEqual(['electrician', 'nurse', 'plumber']);
    for (const c of s.roster) {
      expect(c.status).toBe('available');
      expect(c.record.length).toBeGreaterThan(0);
      expect(c.circ.length).toBeGreaterThan(0);
    }
  });

  it('saves and loads, survives corrupt storage, and migrates the M04 ledger', () => {
    const storage = memory();
    const s = play(freshState(), 'electrician-1', { views0: 120, views: 120 }).state;
    saveState(storage, s);
    expect(loadState(storage)).toEqual(s);
    storage.setItem(STORAGE_KEY, '{nope');
    expect(loadState(storage)).toEqual(freshState());
    expect(loadState(undefined)).toEqual(freshState());
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        credits: 340,
        standing: { board: 2, lamp: -1, quay: 0 },
        memorial: 'Pell',
      }),
    );
    const migrated = loadState(storage);
    expect(migrated.version).toBe(2);
    expect(migrated.credits).toBe(340);
    expect(migrated.standing).toEqual({ board: 2, lamp: -1, quay: 0 });
    expect(migrated.memorial).toBe('Pell');
  });

  it('a rival who bids at least as much takes the slot; outbidding wins it', () => {
    const base = open(freshState(), 'plumber-2', { who: 'board', bid: 60 });
    const plumber = first(base, 'plumber');
    expect(bidAmount(plumber, 'standard')).toBe(46);
    const lost = auction(base, 'plumber-2', OFFER, [], 1);
    expect(lost.won).toBe(false);
    expect(lost.state.roster.find((c) => c.id === 'plumber-2')?.status).toBe('rival');
    expect(lost.state.credits).toBe(base.credits);
    // A lost auction closes the slot until the next week.
    expect(auction(lost.state, 'plumber-2', { ...OFFER, bid: 'above' }, [], 1).won).toBe(false);
    const won = auction(base, 'plumber-2', { ...OFFER, bid: 'above' }, [], 1);
    expect(won.won).toBe(true);
    if (!won.won) return;
    expect(won.run.rival).toBe('board');
    expect(won.state.credits).toBe(base.credits - bidAmount(plumber, 'above'));
    expect(won.state.roster.find((c) => c.id === 'plumber-2')?.status).toBe('yours');
  });

  it('refuses offers the player cannot cover or gifts a faction will not allow', () => {
    const poor = { ...open(freshState(), 'nurse-3'), credits: 10 };
    expect(auction(poor, 'nurse-3', OFFER, []).won).toBe(false);
    const s = open(freshState(), 'nurse-3');
    expect(auction(s, 'nurse-3', { ...OFFER, gift: 'warrant' }, []).won).toBe(false);
    const liked = { ...s, standing: { ...s.standing, board: 2 } };
    expect(auction(liked, 'nurse-3', { ...OFFER, gift: 'warrant' }, []).won).toBe(true);
  });

  it('the bid shapes the price of every later box', () => {
    expect(BIDS.below.boxes).toBeGreaterThan(1);
    expect(BIDS.above.boxes).toBeLessThan(1);
    const { name, state } = play(freshState(), 'electrician-1', { views0: 120, views: 200 }, undefined, {
      ...OFFER,
      bid: 'above',
    });
    const run = state.active[name] as RunRecord;
    expect(boxPrice(run, 40)).toBe(30);
    const charged = chargeBox(state, name, 40);
    expect(charged.credits).toBe(state.credits - 30);
    expect(charged.active[name]?.spent).toBe(30);
  });

  it('charges each box once and refunds boxes a resumed older save never delivered', () => {
    const won = auction(freshState(), 'plumber-2', { bid: 'above', gift: 'none', note: '' }, [], 1);
    if (!won.won) throw new Error(won.text);
    const name = won.run.name;
    const c0 = won.state.credits;
    let s = chargeBox(won.state, name, 40, 1);
    const price = c0 - s.credits;
    expect(price).toBeGreaterThan(0);
    // The same purchase reported twice (a repeated event) is charged once.
    expect(chargeBox(s, name, 40, 1).credits).toBe(s.credits);
    s = chargeBox(s, name, 40, 2);
    expect(s.credits).toBe(c0 - 2 * price);
    // The game still has both boxes: nothing changes.
    expect(reconcileBoxes(s, name, 2).refunded).toBe(0);
    // The game resumed from a save made after the first box only.
    const back = reconcileBoxes(s, name, 1);
    expect(back.refunded).toBe(price);
    expect(back.state.credits).toBe(c0 - price);
    expect(back.state.active[name]?.charges).toEqual([{ seq: 1, price }]);
    // Bought again after the reload: the new purchase 2 is charged again.
    const again = chargeBox(back.state, name, 40, 2);
    expect(again.credits).toBe(c0 - 2 * price);
    // Survives saving and loading the ledger.
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    } as unknown as Storage;
    saveState(storage, again);
    expect(reconcileBoxes(loadState(storage), name, 2).refunded).toBe(0);
    expect(reconcileBoxes(loadState(storage), name, 0).refunded).toBe(2 * price);
  });

  it('passes the background, circumstances, note, rival and memorial to the game', () => {
    let s = open(freshState(), 'electrician-1', { who: 'quay', bid: 10 });
    s = { ...s, standing: { ...s.standing, lamp: -2 } };
    const result = auction(s, 'electrician-1', { bid: 'standard', gift: 'beacon', note: 'cold' }, [], 1);
    if (!result.won) throw new Error(result.text);
    const env = sponsorEnv(result.state, result.run, 'Pell;x');
    expect(env).toContain('crawler=electrician-1');
    expect(env).toContain('bg=electrician');
    expect(env).toContain('circ=rod');
    expect(env).toContain('aid=beacon');
    expect(env).toContain('note=cold');
    expect(env).toContain('rival=quay');
    expect(env).toContain('lamp=hostile');
    expect(env).toContain('memorial=Pellx');
  });

  it('names crawlers apart from saved characters', () => {
    expect(crawlerName('Rosa', [])).toBe('Rosa');
    expect(crawlerName('Rosa', ['rosa', 'Rosa2'])).toBe('Rosa3');
  });

  it('deeds drive the outcome: contrasting runs settle differently', () => {
    const quiet = play(freshState(), 'plumber-2', { views0: 60, views: 60, core: 'none', left: true }, 'out');
    const loud = play(
      freshState(),
      'plumber-2',
      { views0: 60, views: 260, core: 'vented', left: true, conduct_kills: 3, nell: 'free' },
      'out',
    );
    expect(loud.state.credits).toBeGreaterThan(quiet.state.credits);
    expect(loud.state.standing.quay).toBe(2);
    expect(loud.state.standing.lamp).toBe(1);
    expect(quiet.state.standing).toEqual({ board: 0, lamp: 0, quay: 0 });
    // The public record (kept while the crawler is still in play) tells the deeds.
    const chapter = play(freshState(), 'plumber-2', {
      views0: 60,
      views: 260,
      core: 'vented',
      left: true,
      conduct_kills: 3,
    });
    const record = chapter.state.roster.find((c) => c.id === 'plumber-2')?.record.join(' ');
    expect(record).toMatch(/through the water/);
    expect(record).toMatch(/vented the reactor/);
  });

  it('a crawler ignoring the sponsor note is their own choice; honouring it pays', () => {
    expect(noteHonoured('cold', { core: 'vented' })).toBe(true);
    expect(noteHonoured('cold', { core: 'sent_board' })).toBe(false);
    const base = {
      id: 1,
      name: 'X',
      crawler: 'x',
      bg: 'nurse',
      bid: 'standard',
      paid: 0,
      gift: 'none',
      started: 0,
      spent: 0,
    } as const;
    const kept = worksOutcome({ ...base, note: 'cells', snapshot: { nell: 'free' } });
    const ignored = worksOutcome({ ...base, note: 'cells', snapshot: { nell: 'caged' } });
    expect(kept.credits - ignored.credits).toBe(40);
    expect(ignored.lines.join(' ')).toMatch(/their own ideas/);
  });

  it('blames the crawler only for the deaths they caused', () => {
    const base = {
      id: 1,
      name: 'X',
      crawler: 'x',
      bg: 'nurse',
      bid: 'standard',
      paid: 0,
      gift: 'none',
      note: '',
      started: 0,
      spent: 0,
    } as const;
    const others = worksOutcome({
      ...base,
      snapshot: { crew_dead: 2, crew_killed: 0, nell: 'dead', nell_blame: 'monster' },
    });
    expect(others.lamp).toBe(0);
    const theirs = worksOutcome({
      ...base,
      snapshot: { crew_dead: 2, crew_killed: 1, nell: 'dead', nell_blame: 'crawler' },
    });
    expect(theirs.lamp).toBe(-3);
  });

  it('a rival co-sponsor is pleased only by the deed it wanted', () => {
    const base = {
      id: 1,
      name: 'X',
      crawler: 'x',
      bg: 'nurse',
      bid: 'standard',
      paid: 0,
      gift: 'none',
      note: '',
      started: 0,
      spent: 0,
      rival: 'board',
    } as const;
    expect(worksOutcome({ ...base, snapshot: { core: 'sent_board' } }).board).toBe(3);
    expect(worksOutcome({ ...base, snapshot: { core: 'vented' } }).board).toBe(-2);
  });

  it('leaving the Works settles the chapter once; the run stays in play', () => {
    const r = auction(open(freshState(), 'nurse-3'), 'nurse-3', OFFER, [], 1);
    if (!r.won) throw new Error(r.text);
    const name = r.run.name;
    let s = recordSnapshot(r.state, name, report({ views0: 90, views: 190, core: 'none' }));
    expect(settleRun(s, name)).toBe(s);
    s = recordSnapshot(s, name, report({ views0: 90, views: 190, core: 'none', left: true }));
    const chapter = settleRun(s, name);
    expect(chapter.active[name]?.chapter?.credits).toBe(25);
    expect(chapter.credits).toBe(s.credits + 25);
    expect(settleRun(chapter, name)).toBe(chapter);
    // Later deeds earn commission on the new views only.
    const later = recordSnapshot(chapter, name, report({ views0: 90, views: 230, core: 'none', left: true }));
    const done = settleRun(later, name, 'out');
    expect(done.credits).toBe(chapter.credits + 10);
    expect(done.active[name]).toBeUndefined();
    expect(done.history.at(-1)?.fate).toBe('out');
    // A settled run does not settle again.
    expect(settleRun(done, name, 'dead')).toBe(done);
  });

  it('escaping by the arrival stairs ends the run (the M04 bailed-out defect)', () => {
    const { state } = play(freshState(), 'electrician-1', { views0: 120, views: 140, left: false }, 'out');
    expect(Object.keys(state.active)).toEqual([]);
    expect(state.history.at(-1)?.fate).toBe('out');
    // The crawler is out of the show; the next week brings a new arrival.
    expect(state.roster.some((c) => c.id === 'electrician-1')).toBe(false);
  });

  it('a death in the Works closes the slot and leaves a memorial; a later death does not', () => {
    const inWorks = play(freshState(), 'plumber-2', { views0: 60, views: 70 }, 'dead').state;
    expect(inWorks.memorial).toBe('Tom');
    expect(inWorks.history.at(-1)?.outcome?.lines.join(' ')).toMatch(/died/);
    expect(inWorks.roster.some((c) => c.id === 'plumber-2')).toBe(false);
    const after = play(freshState(), 'plumber-2', { views0: 60, views: 70, left: true }, 'dead').state;
    expect(after.memorial).toBeUndefined();
    // Winning the next slot hands the memorial on and clears it.
    const next = auction(open(inWorks, 'electrician-1'), 'electrician-1', OFFER, [], 2);
    expect(next.won && next.state.memorial).toBeFalsy();
  });

  it('the week passes: other crawlers gain views and rivals bid again', () => {
    const s = freshState();
    const later = drift({ ...s, runs: 3 });
    for (const c of later.roster) {
      const before = s.roster.find((x) => x.id === c.id) as Crawler;
      expect(c.views).toBeGreaterThan(before.views);
    }
    // A faction that likes the player's crawlers lets them have slots.
    const liked = drift({ ...s, standing: { board: 3, lamp: 3, quay: 3 } });
    expect(liked.roster.every((c) => !c.rival)).toBe(true);
  });

  it('replaces the dead with a new arrival who never reuses a name', () => {
    let s = freshState();
    for (let round = 0; round < 6; round++) {
      const dead = s.roster.find((c) => c.bg === 'nurse') as Crawler;
      const next = drift({
        ...s,
        roster: s.roster.map((c) => (c.id === dead.id ? { ...c, status: 'dead' as const } : c)),
      });
      const arrival = next.roster.find((c) => c.bg === 'nurse') as Crawler;
      expect(arrival.id).not.toBe(dead.id);
      expect(arrival.name).not.toBe(dead.name);
      const names = next.roster.map((c) => c.name);
      expect(new Set(names).size).toBe(names.length);
      s = next;
    }
  });

  it('gives the office story what it needs to report the last run', () => {
    const { state, name } = play(
      freshState(),
      'nurse-3',
      { views0: 90, views: 150, core: 'sent_lamp', crew_killed: 1 },
      'dead',
    );
    expect(storyVariables(state)).toMatchObject({
      runs: 1,
      last: 'sent_lamp',
      last_name: name,
      last_fate: 'dead',
      gained: 60,
      crew_killed: 1,
    });
  });

  it('parses the game report and ignores junk', () => {
    expect(parseDce('')).toBeNull();
    expect(parseDce('{nope')).toBeNull();
    const d = parseDce(JSON.stringify({ run: { views: 3 }, boxes: [{ id: 'med', cost: 30 }], events: 'x' }));
    expect(d?.run?.views).toBe(3);
    expect(d?.boxes).toHaveLength(1);
    expect(d?.events).toEqual([]);
  });
});

describe('sponsor desk story', () => {
  const json = readFileSync(
    fileURLToPath(new URL('../adapter/sponsor/sponsor.ink.json', import.meta.url)),
    'utf8',
  );

  it('the compiled story is up to date with sponsor.ink', () => {
    expect(JSON.parse(compileSponsorInk())).toEqual(JSON.parse(json));
  });

  const tell = (vars: Record<string, string | number | boolean>) => {
    const story = new Story(json);
    for (const [k, v] of Object.entries(vars)) story.variablesState.$(k, v);
    let text = '';
    while (story.canContinue) text += story.Continue();
    expect(story.currentChoices).toHaveLength(0);
    return text;
  };

  it('introduces the licence on the first visit', () => {
    expect(tell(storyVariables(freshState()))).toMatch(/not their obedience/);
  });

  it('reports the last run from the ledger', () => {
    const { state } = play(
      freshState(),
      'plumber-2',
      { views0: 60, views: 160, core: 'vented', left: true },
      'out',
    );
    const text = tell(storyVariables(state));
    expect(text).toMatch(/vented the reactor/);
    expect(text).toMatch(/walked out/);
    expect(text).toMatch(/100 new views/);
  });
});
