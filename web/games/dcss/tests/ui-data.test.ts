import { describe, expect, it } from 'vitest';
import { GameTracker, parseLines } from '../adapter/state.ts';
import { categoryOf, Inventory, ObjectClass, parseUi, stripArticle, tenths } from '../adapter/ui-data.ts';

const apply = (tracker: GameTracker, messages: object[]) => {
  for (const message of parseLines([JSON.stringify({ msg: 'multi', msgs: messages })]))
    tracker.apply(message);
};

describe('RPG layer data', () => {
  it('merges per-slot inventory changes and drops emptied slots', () => {
    const inv = new Inventory();
    inv.apply({
      0: { name: 'a +0 dagger', quantity: 1, base_type: ObjectClass.WEAPONS, letter: 97 },
      1: { name: '2 potions of curing', quantity: 2, base_type: ObjectClass.POTIONS, letter: 98 },
    });
    inv.apply({ 1: { quantity: 1, name: 'a potion of curing' } });
    expect(inv.items().map((i) => [i.letter, i.name, i.quantity])).toEqual([
      ['a', 'a +0 dagger', 1],
      ['b', 'a potion of curing', 1],
    ]);
    inv.apply({ 0: { quantity: 0 } });
    expect(inv.items().map((i) => i.letter)).toEqual(['b']);
  });

  it('sorts every object class into a bag category', () => {
    expect(categoryOf(ObjectClass.WEAPONS)).toBe('gear');
    expect(categoryOf(ObjectClass.POTIONS)).toBe('potions');
    expect(categoryOf(ObjectClass.SCROLLS)).toBe('scrolls');
    expect(categoryOf(ObjectClass.WANDS)).toBe('tools');
    expect(categoryOf(ObjectClass.MISSILES)).toBe('ammo');
    for (const value of Object.values(ObjectClass)) expect(categoryOf(value)).not.toBe('');
  });

  it('parses partial ui data with safe defaults', () => {
    expect(parseUi(null)).toBeNull();
    const ui = parseUi({ spells: [{ key: 'a', name: 'Magic Dart' }], fixed_training: true })!;
    expect(ui.spells).toHaveLength(1);
    expect(ui.skills).toEqual([]);
    expect(ui.auto_training).toBe(true);
    expect(ui.fixed_training).toBe(true);
    expect(stripArticle('an apple')).toBe('apple');
    expect(tenths(52)).toBe('5.2');
  });

  it('splits inventory and ui out of the player message', () => {
    const tracker = new GameTracker();
    apply(tracker, [
      {
        msg: 'player',
        hp: 10,
        inv: { 0: { name: 'a robe', quantity: 1, base_type: ObjectClass.ARMOUR, letter: 97 } },
        ui: { floor: [{ name: 'a scroll', quantity: 1, base_type: ObjectClass.SCROLLS }] },
      },
    ]);
    expect(tracker.player.hp).toBe(10);
    expect('ui' in tracker.player).toBe(false);
    expect(tracker.inventory.items()[0]!.name).toBe('a robe');
    expect(tracker.ui.floor).toHaveLength(1);
    // A later player message without "ui" keeps the last data.
    apply(tracker, [{ msg: 'player', hp: 9 }]);
    expect(tracker.ui.floor).toHaveLength(1);
  });

  it('keeps the aim prompt, not the key-help line after it', () => {
    const tracker = new GameTracker();
    apply(tracker, [
      {
        msg: 'msgs',
        messages: [
          { text: '<cyan>Aiming: </cyan>Magic Dart (safe; 3% risk of failure)' },
          { text: '<cyan>Press: ? - help, Shift-Dir - straight line</cyan>' },
        ],
      },
    ]);
    expect(tracker.aimPrompt).toBe('Aiming: Magic Dart (safe; 3% risk of failure)');
  });
});
