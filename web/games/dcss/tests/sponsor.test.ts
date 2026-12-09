import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Story } from 'inkjs';
import {
  beginRun,
  crawlerName,
  freshState,
  lampFlag,
  loadState,
  outcomeOf,
  parseDce,
  recordSnapshot,
  saveState,
  settleRun,
  sponsorEnv,
  storyVariables,
  STORAGE_KEY,
  type DceData,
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

const report = (run: DceData['run']): DceData => ({ run, events: [], stations: [] });

/** Stakes a crawler, reports a run state and settles it. */
function play(
  state: SponsorState,
  choice: Pick<RunRecord, 'patron' | 'recruit' | 'aid'>,
  run: DceData['run'],
  fate?: 'dead' | 'quit',
) {
  const name = crawlerName(choice.recruit, Object.keys(state.active));
  let s = beginRun(state, name, choice, 1);
  s = recordSnapshot(s, name, report(run));
  return { name, state: settleRun(s, name, fate) };
}

describe('sponsor ledger', () => {
  it('saves and loads, and survives corrupt storage', () => {
    const storage = memory();
    const s = beginRun(freshState(), 'Marrow', { patron: 'board', recruit: 'marrow', aid: 'schematics' }, 1);
    saveState(storage, s);
    expect(loadState(storage).active.Marrow?.patron).toBe('board');
    storage.setItem(STORAGE_KEY, '{nope');
    expect(loadState(storage)).toEqual(freshState());
    expect(loadState(undefined)).toEqual(freshState());
  });

  it('passes the sponsor choices, the Lamplighter grudge and the memorial to the game', () => {
    let s = freshState();
    expect(sponsorEnv(s, { patron: 'quay', recruit: 'pell', aid: 'escort' })).toBe(
      'patron=quay;recruit=pell;aid=escort;run=1',
    );
    s = { ...s, standing: { ...s.standing, lamp: -2 }, memorial: 'Ys;olde' };
    expect(sponsorEnv(s, { patron: 'board', recruit: 'marrow', aid: 'schematics' })).toBe(
      'patron=board;recruit=marrow;aid=schematics;run=1;lamp=hostile;memorial=Ysolde',
    );
    expect(lampFlag({ ...s, standing: { ...s.standing, lamp: 2 } })).toBe('friendly');
  });

  it('names crawlers apart from saved characters', () => {
    expect(crawlerName('pell', [])).toBe('Pell');
    expect(crawlerName('pell', ['pell', 'Pell2'])).toBe('Pell3');
  });

  it('settles contrasting endings differently', () => {
    const board = play(
      freshState(),
      { patron: 'board', recruit: 'marrow', aid: 'schematics' },
      {
        core: 'sent_board',
        left: true,
      },
    ).state;
    expect(board.debt).toBe(50);
    expect(board.standing.board).toBe(2);

    const betrayal = play(
      freshState(),
      { patron: 'board', recruit: 'marrow', aid: 'schematics' },
      {
        core: 'sent_board',
        promise: 'lamp',
        left: true,
      },
    ).state;
    expect(betrayal.standing.lamp).toBe(-3);
    expect(lampFlag(betrayal)).toBe('hostile');

    const lamp = play(
      freshState(),
      { patron: 'lamp', recruit: 'ysolde', aid: 'beacon' },
      {
        core: 'sent_lamp',
        captive: true,
        left: true,
      },
    ).state;
    expect(lamp.credits).toBe(260);
    expect(lamp.standing.lamp).toBe(3);
    expect(lamp.standing.board).toBe(-1);

    const quay = play(
      freshState(),
      { patron: 'quay', recruit: 'pell', aid: 'escort' },
      {
        core: 'vented',
        crew: 'gone',
        left: true,
      },
    ).state;
    expect(quay.debt).toBe(150);
    expect(quay.standing.quay).toBe(2);
    expect(quay.standing.lamp).toBe(-2);
    expect(quay.history[0]?.fate).toBe('alive');
  });

  it('only settles a living crawler once they leave the Works', () => {
    const name = 'Marrow';
    let s = beginRun(freshState(), name, { patron: 'board', recruit: 'marrow', aid: 'schematics' }, 1);
    s = recordSnapshot(s, name, report({ core: 'primed' }));
    expect(settleRun(s, name)).toBe(s);
    s = recordSnapshot(s, name, report({ core: 'primed', left: true }));
    s = settleRun(s, name);
    expect(s.active[name]).toBeUndefined();
    expect(settleRun(s, name)).toBe(s);
    // Dying later on D:2 only updates the record; no second settlement.
    const later = settleRun(s, name, 'dead');
    expect(later.history[0]?.fate).toBe('dead');
    expect(later.credits).toBe(s.credits);
    expect(later.memorial).toBeUndefined();
  });

  it('a death in the Works costs a levy and leaves a memorial for the next crawler', () => {
    const { name, state } = play(
      freshState(),
      { patron: 'lamp', recruit: 'pell', aid: 'beacon' },
      { core: 'sealed' },
      'dead',
    );
    expect(state.credits).toBe(40);
    expect(state.memorial).toBe(name);
    expect(state.history[0]?.outcome?.lines.join(' ')).toContain('burial levy');
    expect(sponsorEnv(state, { patron: 'quay', recruit: 'marrow', aid: 'escort' })).toContain(
      `memorial=${name}`,
    );
    // The next stake offers the cache once.
    expect(
      beginRun(state, 'Marrow', { patron: 'quay', recruit: 'marrow', aid: 'escort' }).memorial,
    ).toBeUndefined();
  });

  it('gives the office story what it needs to report the last run', () => {
    const { state } = play(
      freshState(),
      { patron: 'quay', recruit: 'pell', aid: 'escort' },
      {
        core: 'vented',
        crew: 'peaceful',
        left: true,
      },
    );
    expect(storyVariables(state)).toMatchObject({
      runs: 1,
      last: 'vented',
      last_name: 'Pell',
      last_fate: 'alive',
    });
  });

  it('keeps the outcome lines honest for an abandoned writ', () => {
    const run: RunRecord = {
      id: 1,
      name: 'Pell',
      patron: 'none',
      recruit: 'pell',
      aid: 'escort',
      started: 0,
    };
    expect(outcomeOf(run, 'quit').lines).toContain('Pell gave up the writ.');
  });

  it('parses the game report and ignores junk', () => {
    expect(parseDce('')).toBeNull();
    expect(parseDce('{bad')).toBeNull();
    const d = parseDce(JSON.stringify({ run: { core: 'sealed' }, events: [], stations: [{ id: 'pump' }] }));
    expect(d?.run?.core).toBe('sealed');
    expect(d?.stations[0]?.id).toBe('pump');
  });
});

describe('sponsor office story', () => {
  const json = readFileSync(
    fileURLToPath(new URL('../adapter/sponsor/sponsor.ink.json', import.meta.url)),
    'utf8',
  );

  it('the compiled story is up to date with sponsor.ink', () => {
    expect(JSON.parse(compileSponsorInk())).toEqual(JSON.parse(json));
  });

  it('runs from the office to a stake, recording the choices', () => {
    const story = new Story(json);
    const pick = (match: RegExp) => {
      while (story.canContinue) story.Continue();
      const choice = story.currentChoices.find((c) => match.test(c.text));
      if (!choice)
        throw new Error(`no choice ${match} in ${story.currentChoices.map((c) => c.text).join(' | ')}`);
      story.ChooseChoiceIndex(choice.index);
    };
    pick(/Lamplighter/i);
    pick(/Pell/i);
    pick(/beacon/i);
    while (story.canContinue) story.Continue();
    expect(story.variablesState.$('patron')).toBe('lamp');
    expect(story.variablesState.$('recruit')).toBe('pell');
    expect(story.variablesState.$('aid')).toBe('beacon');
  });
});
