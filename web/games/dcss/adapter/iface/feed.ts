// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The event feed: the game's messages with their channels (msg-channel-type.h),
 * kept in step with the game's rollbacks the way messages.ts MessageLog is.
 */
import { formattedToRuns, plainText, type Run } from '../messages.ts';

/** msg_channel_type values the interface treats specially. */
export const Channel = {
  PLAIN: 0,
  PROMPT: 2,
  GOD: 3,
  DURATION: 4,
  DANGER: 5,
  WARN: 6,
  RECOVERY: 7,
  TALK: 9,
  TALK_VISUAL: 10,
  INTRINSIC_GAIN: 11,
  MUTATION: 12,
} as const;

export type FeedTone = 'sys' | 'talk' | 'danger' | 'gain' | 'plain';

export interface FeedEntry {
  id: number;
  runs: Run[];
  text: string;
  channel: number;
  turn?: number;
  repeats: number;
  tone: FeedTone;
}

export function toneOf(channel: number, text: string): FeedTone {
  if (channel === Channel.GOD || /^\[SYSTEM\]|^System:/.test(text)) return 'sys';
  if (channel === Channel.TALK || channel === Channel.TALK_VISUAL) return 'talk';
  if (channel === Channel.DANGER || channel === Channel.WARN) return 'danger';
  if (channel === Channel.INTRINSIC_GAIN || channel === Channel.RECOVERY || channel === Channel.MUTATION)
    return 'gain';
  return 'plain';
}

interface RawMessage {
  text?: string;
  turn?: number;
  channel?: number;
  repeats?: number;
}

export class Feed {
  #nextId = 1;
  entries: FeedEntry[] = [];

  reset(): void {
    this.entries = [];
  }

  /** Applies a "msgs" message; returns the entries that are new (not rewritten repeats). */
  apply(message: { messages?: RawMessage[]; rollback?: number; old_msgs?: number }): FeedEntry[] {
    const removed = (message.rollback ?? 0) + (message.old_msgs ?? 0);
    const before = new Set<string>();
    if (removed > 0) {
      for (const entry of this.entries.splice(Math.max(0, this.entries.length - removed), removed))
        before.add(entry.text);
    }
    const added: FeedEntry[] = [];
    for (const item of message.messages ?? []) {
      if (!item.text) continue;
      const runs = formattedToRuns(item.text);
      const text = plainText(item.text).trim();
      if (!text) continue;
      const channel = item.channel ?? 0;
      const entry: FeedEntry = {
        id: this.#nextId++,
        runs,
        text,
        channel,
        ...(item.turn !== undefined ? { turn: item.turn } : {}),
        repeats: item.repeats ?? 1,
        tone: toneOf(channel, text),
      };
      this.entries.push(entry);
      // A rolled-back message coming back (e.g. folded into "x2") is not news.
      if (!before.has(text)) added.push(entry);
    }
    if (this.entries.length > 400) this.entries.splice(0, this.entries.length - 400);
    return added;
  }
}
