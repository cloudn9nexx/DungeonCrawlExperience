import { describe, expect, it } from 'vitest';
import { Feed, toneOf, Channel } from '../adapter/iface/feed.ts';
import { disposition } from '../adapter/iface/inspect.ts';
import { parseUi, rarityOf } from '../adapter/ui-data.ts';

describe('crawler interface data', () => {
  it('tones feed entries by channel and System prefix', () => {
    expect(toneOf(Channel.GOD, '*** ACHIEVEMENT: First Blood ***')).toBe('sys');
    expect(toneOf(Channel.PLAIN, 'System: Hello, new arrival.')).toBe('sys');
    expect(toneOf(Channel.TALK, 'The guide says: "Welcome."')).toBe('talk');
    expect(toneOf(Channel.DANGER, 'You die...')).toBe('danger');
    expect(toneOf(Channel.PLAIN, 'You hit the rat.')).toBe('plain');
  });

  it('keeps the feed in step with rollbacks and reports only new lines', () => {
    const feed = new Feed();
    expect(feed.apply({ messages: [{ text: 'You hit the rat.', turn: 3 }] }).map((e) => e.text)).toEqual([
      'You hit the rat.',
    ]);
    // The game rewrites its last line as a repeat: not news.
    const added = feed.apply({ rollback: 1, messages: [{ text: 'You hit the rat.', turn: 3, repeats: 2 }] });
    expect(added).toEqual([]);
    expect(feed.entries.map((e) => [e.text, e.repeats])).toEqual([['You hit the rat.', 2]]);
  });

  it('labels rarity in words, unidentified by default', () => {
    expect(rarityOf(0).label).toBe('Common');
    expect(rarityOf(2).label).toBe('Rare');
    expect(rarityOf(4).label).toBe('Unique');
    expect(rarityOf(undefined).label).toBe('Unidentified');
    expect(rarityOf(-1).tone).toBe('unknown');
  });

  it('reads the crawler block: five attributes, unassigned class, practical skills', () => {
    const ui = parseUi({
      crawler: {
        active: true,
        occupation: 'Electrician',
        race: 'Human',
        cls: '',
        attrs: [9, 11, 9, 12, 9],
        points: 0,
        floor: 1,
        district: 'Scrapyard',
        safe: false,
        use_based: true,
        pskills: [{ id: 'electronics', name: 'Electronics', l: 30, use: 'Machines, power and circuitry.' }],
      },
    });
    expect(ui?.crawler?.occupation).toBe('Electrician');
    expect(ui?.crawler?.cls).toBe('');
    expect(ui?.crawler?.attrs).toHaveLength(5);
    expect(ui?.crawler?.use_based).toBe(true);
    expect(ui?.crawler?.pskills[0]).toMatchObject({ id: 'electronics', l: 30 });
    // Missing blocks stay empty rather than invented.
    expect(parseUi({})?.crawler).toBeNull();
    expect(parseUi({})?.world.maps).toEqual([]);
  });

  it('tells hostile, wary, neutral, friendly and allied creatures apart', () => {
    const base = { attrs: [], candidate: false, companion: false };
    expect(disposition({ ...base, att: 0 })).toBe('hostile');
    expect(disposition({ ...base, att: 0, candidate: true })).toBe('wary');
    expect(disposition({ ...base, att: 1 })).toBe('neutral');
    expect(disposition({ ...base, att: 3 })).toBe('friendly');
    expect(disposition({ ...base, att: 4 })).toBe('allied');
    expect(disposition({ ...base, att: 1, companion: true })).toBe('allied');
  });
});
