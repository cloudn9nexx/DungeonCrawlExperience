// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Quick slots: spells, abilities and usable items a tap away. The player pins
 * what goes in each slot (kept in this browser per character, as an interface
 * preference, never in the save); unpinned slots fill themselves with what is
 * usable now, in the game's own action-panel order.
 */

export interface SlotCandidate {
  /** "spell:<name>", "ability:<name>", "item:<class>:<subtype>". */
  key: string;
  label: string;
  image: string;
  tag?: string;
  qty?: string;
  enabled: boolean;
  use(): void;
  info(): void;
}

export interface ResolvedSlot {
  index: number;
  pinned: boolean;
  /** Null: an empty slot (or a pinned thing not carried now: `missing`). */
  candidate: SlotCandidate | null;
  missing?: string;
}

export const MAX_SLOTS = 8;

const storageKey = (character: string) => `wt.quickslots.${character || 'anon'}`;

export class QuickSlots {
  #pins: (string | null)[] = new Array<string | null>(MAX_SLOTS).fill(null);
  #labels = new Map<string, string>();
  #character = '';

  load(character: string): void {
    if (character === this.#character) return;
    this.#character = character;
    this.#pins = new Array<string | null>(MAX_SLOTS).fill(null);
    try {
      const raw = globalThis.localStorage?.getItem(storageKey(character));
      const parsed = raw ? (JSON.parse(raw) as { pins?: unknown; labels?: unknown }) : null;
      if (parsed && Array.isArray(parsed.pins)) {
        parsed.pins.slice(0, MAX_SLOTS).forEach((pin, i) => {
          this.#pins[i] = typeof pin === 'string' ? pin : null;
        });
      }
      if (parsed && parsed.labels && typeof parsed.labels === 'object')
        this.#labels = new Map(Object.entries(parsed.labels as Record<string, string>));
    } catch {
      // Storage unavailable: slots fill themselves.
    }
  }

  #save(): void {
    try {
      globalThis.localStorage?.setItem(
        storageKey(this.#character),
        JSON.stringify({ pins: this.#pins, labels: Object.fromEntries(this.#labels) }),
      );
    } catch {
      // Not persisted; still works for this visit.
    }
  }

  pin(index: number, candidate: SlotCandidate | null): void {
    if (index < 0 || index >= MAX_SLOTS) return;
    if (candidate) {
      // One thing in one slot.
      this.#pins = this.#pins.map((pin) => (pin === candidate.key ? null : pin));
      this.#labels.set(candidate.key, candidate.label);
    }
    this.#pins[index] = candidate ? candidate.key : null;
    this.#save();
  }

  /** The first slot that is not pinned (to pin something "anywhere"). */
  firstFree(count: number): number {
    const index = this.#pins.slice(0, count).findIndex((pin) => pin === null);
    return index < 0 ? count - 1 : index;
  }

  pinnedKeys(): string[] {
    return this.#pins.filter((pin): pin is string => pin !== null);
  }

  resolve(candidates: readonly SlotCandidate[], count: number): ResolvedSlot[] {
    const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]));
    const pinned = new Set(this.#pins.filter((pin): pin is string => pin !== null));
    const auto = candidates.filter((candidate) => !pinned.has(candidate.key));
    const out: ResolvedSlot[] = [];
    for (let i = 0; i < count; i++) {
      const pin = this.#pins[i] ?? null;
      if (pin) {
        const candidate = byKey.get(pin) ?? null;
        out.push({
          index: i,
          pinned: true,
          candidate,
          ...(candidate ? {} : { missing: this.#labels.get(pin) ?? pin.split(':').slice(1).join(' ') }),
        });
      } else {
        out.push({ index: i, pinned: false, candidate: auto.shift() ?? null });
      }
    }
    return out;
  }
}
