// The game's own reason for a crash. A DCSS ASSERT/die prints "ERROR in 'file' at line N: ..." (or, for some
// ASSERTs, "ASSERT(...) in 'file' at line N failed.") to stderr and
// then aborts; the abort alone ("Aborted()") names no cause, so the crash screen carries the game's line too.

/** True for the stderr line in which DCSS states why it is stopping. */
export function isGameError(stderrLine: string): boolean {
  return /^ERROR in '/.test(stderrLine) || /^ASSERT\(.*\) in '[^']+' at line \d+ failed/.test(stderrLine);
}

/** The crash screen's message: the abort text, followed by the game's own reason when one was printed. */
export function crashMessage(abortMessage: string, gameError: string): string {
  return gameError ? `${abortMessage} (${gameError})` : abortMessage;
}
