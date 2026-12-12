import { describe, expect, it } from 'vitest';
import { crashMessage, isGameError } from '../adapter/crash.ts';

describe('crash screen reason', () => {
  it('recognises the line DCSS prints before an ASSERT/die abort', () => {
    expect(
      isGameError(
        "ERROR in 'tags.cc' at line 3333: ASSERT(abil < NUM_ABILITIES) in 'tags.cc' at line 3333 failed. (10000)",
      ),
    ).toBe(true);
    expect(
      isGameError("ASSERT(queue.size() == (unsigned)EXERCISE_QUEUE_SIZE) in 'skills.cc' at line 469 failed."),
    ).toBe(true);
    expect(isGameError('Some other warning')).toBe(false);
    expect(isGameError("  ERROR in 'x.cc'")).toBe(false);
  });

  it("appends the game's reason to the abort message, and leaves it alone when there is none", () => {
    const abort = 'DCSS stopped unexpectedly: Aborted(). Build with -sASSERTIONS for more info.';
    expect(crashMessage(abort, "ERROR in 'tags.cc' at line 3333: failed")).toBe(
      `${abort} (ERROR in 'tags.cc' at line 3333: failed)`,
    );
    expect(crashMessage(abort, '')).toBe(abort);
  });
});
