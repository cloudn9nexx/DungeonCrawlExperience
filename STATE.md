# STATE

_Last updated: 2026-12-11 (Archaeologist experiment on `gameplay/archaeologist-discovery`; main build and
production publication re-verified)_

## Implementation
- `main`: unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs only in the player's browser
  (game's own WebTiles client + phone touch shell adapted from Rogue Archive). No servers, databases,
  accounts. Saves live in the browser per address, with export/import. Player-visible name: "Working Title".
- Repo: https://github.com/cloudn9nexx/DungeonCrawlExperience (public). Default branch `main`; `Main` no longer
  exists. `main` branch protection (verified 2026-12-11): pull request with 1 approval, no force-push, no
  deletion; not enforced for admins; no required status checks (a failing "Web build" does not block merge).
- Build: GitHub Actions "Web build" on every push → deploy branch `site-<slug>` (`main` → `site-main`). Integrated
  `main` ba1a92f (PRs #1, #2 merged): run 48713154509 success (2026-12-11 04:25–04:32Z) → `site-main` 957f453
  "Publish ba1a92f294 from main" (run 48712200224 for 124a3ee was cancelled by the next push).
- Hosting: Cloudflare Pages free, project `dungeoncrawlexperience`, Git-connected, no build step.
  - Production: https://dungeoncrawlexperience.pages.dev ← `site-main` (HTTP 200 on 2026-12-11; its
    runtime manifest names commit ba1a92f2942a…, tag 0.34.1-16-gba1a92f294).
  - Preview (stable per branch): https://site-setup-web-build.dungeoncrawlexperience.pages.dev
  - One-off per-build addresses (`<hash>.dungeoncrawlexperience.pages.dev`) start with empty saves; not for
    playtesting.
- Cloudflare truncates a branch alias to 28 characters: branch `site-gameplay-archaeologist-discovery` is served
  at `site-gameplay-archaeologist.…` (the deployment list in the Cloudflare API shows the real alias).
- Sessions reach the site through personal cloud environment `dungeoncrawlexperience` (exact-host allowlist;
  add each new preview host before testing it).

## Verified on the live preview (Playwright Chromium; "phone" = Pixel 7 emulation with touch, "desktop" = 1366×850)
| Check | Phone | Desktop |
|---|---|---|
| Start screen loads (cold) | 3–6 s | 6 s |
| Character creation | PASS (taps) | PASS (clicks) |
| Movement, turns pass | PASS | PASS |
| Inventory opens, lists kit | PASS | PASS |
| Equipment: unwield + re-wield weapon | PASS | PASS |
| Save (Shift+S), page reload, resume at same turn/HP/depth | PASS | PASS |
| Auto-explore | PASS | PASS |
| Combat (auto-fight and direct attacks; kills logged) | PASS | PASS |
| Stairs: Dungeon:1 → Dungeon:2 | PASS | PASS |
| Death → start screen "Your character has died" | PASS (2026-12-11: production, Fighter and Hunter; preview, many deaths) | PASS |
| New game after death | PASS (same runs) | PASS |
| Page errors | none | none |

Save isolation (one persistent phone browser profile): a save made on the preview's stable address is listed
there after the browser is closed and reopened; the same build's one-off hash address lists nothing.

## Experiment: Archaeologist (branch `gameplay/archaeologist-discovery`; not merged, not an approved feature)
- **Stopped by the owner (2026-12-11): the Archaeologist is dropped; not to be merged.** Kept on this branch for
  reference only. Last test state: desktop descent by direct play PASS (browser-ac run on the 36bce3a preview);
  the XL6 "no second reward" check was added but never completed a passing run.
- Preview (stable, own saves): https://site-gameplay-archaeologist.dungeoncrawlexperience.pages.dev ← `site-
  gameplay-archaeologist-discovery` (Cloudflare truncates the alias). Production is untouched.
- Implemented: background adapted from bcrawl d9800d2 through DCSS's content path (D14; SOURCES.md): whip, 6
  curare darts (replacing the donor's blowgun), +1 robe/hat/boots, scroll of revelation, dusty tome; Stealth 3,
  Dodging 3, Fighting 1, Maces & Flails 1; background icon, doll (explorer hat), tome tile (existing cloth-book
  image). At XL5 the tome becomes a native scroll of acquirement once (if the tome is not carried then, on its
  next pickup). Background and tome text rewritten for the setting (crawlers were forced in); the undeciphered
  tome is not offered as a quiver action. Background letters after `l` shift by one (Archaeologist `m`).
- Saves: appended `JOB_ARCHAEOLOGIST`, `MISC_DUSTY_TOME`, minor `TAG_MINOR_ARCHAEOLOGIST`; tile appended at the
  end of the main sheet. Saves of the unmodified build load in this build (native: Hunter, Delver, Fighter;
  browser: a save made by the unmodified build imports into the preview and continues); this build's saves are refused by older builds with
  "incompatible version" (graceful).
- Crash screen (D15): a game abort now shows the game's own `ERROR in '<file>' at line N` text, not only
  "Aborted()" (`tools/archaeologist-tests/crash-report.cjs`: PASS on the preview, FAIL on production).

### Verified (2026-12-11)
| Check | Result |
|---|---|
| Native console build (WIZARD): menu, kit, skills, title, tome description | PASS |
| Native scenarios A/B/C (`tools/archaeologist-tests`): unlock at XL5 once; cancel keeps scroll and choices; same choices after save/reload; drop before XL5 → "remember" message, converts once on pickup; drop/recover before XL5 stays a tome; no second reward to XL8 | PASS |
| Save compatibility both ways (native) | PASS |
| WASM build + `pnpm typecheck`, `pnpm test` (57 tests), lint, `check-sources.py --staged --fetch` | PASS |
| "Web build" CI runs 48792099038 (64fcf60), 48821196929 (e494d7a) | success |
| Preview, phone emulation, `browser-ac.cjs` (32 checks: creation by taps, description, kit, explore/fight, descend, save + page reload, play to XL5, unlock, acquirement menu, cancel, same choices after cancel and reload, acquire, inspect, wear, play on, no second reward, no page errors) | 32/32 PASS |
| Preview, desktop, same script (e494d7a) | 30/31 PASS; "descended a level" FAIL in both e494d7a runs: the script's combat stalled ("too injured to fight recklessly" at ~half HP with a monster adjacent) or Dungeon:1 continued only through a transporter. Descending on desktop PASSED in two runs on 64fcf60 (same stairs code) |

### Owner's Android crash report ("Aborted()" at Dungeon:1, HP 6/15, "too injured to fight recklessly")
- Not reproduced. Phone emulation with the game's stderr captured, preview build: ~60 Archaeologist games
  (~45 deaths), 290 curare dart throws, 50+ rapid Fight/Throw/Quaff tap bursts while too injured, ~2,300 map
  taps and long-presses, every command of the dock's More sheet, every quick-item icon; production baseline:
  Hunter/Fighter games. No crash, no ERROR line. Native: no crash in the same situations. Memory: no growth across
  save/continue cycles (~400–450 MB renderer RSS while playing, emulation).
- Known cause of an identical-looking abort, inherited and not player-reachable: saves made after entering wizard
  mode in a native WIZARD build (`tags.cc` ASSERT: ability 10000).
- Status: not reproduced; the original cause is unknown and not fixed. "Aborted()" means a DCSS ASSERT/die (or a
  failed allocation) whose text the old crash screen hid. D15 is a separately verified diagnostic, not a fix: if
  the abort recurs, the screen shows its cause. Coverage: `phone-soak.cjs` (soak, no abort), `crash-report.cjs`
  (diagnostic text shown). The low-health autofight guard ("too injured to fight recklessly") is unchanged.

## Not verified / limitations
- Real Android phones; iPhone/Safari (no evidence either way); Firefox; offline mode after first load.
- Combat/stairs were tested by scripted auto-explore, auto-fight and travel, not by hand-steered play.
- Previews whose branch names produce the same slug share one address and its saves.
- Archaeologist: the converted scroll does not stack with another scroll of acquirement (separate slot); the tome
  is listed under "Evocable Items" and in the quick-item bar (tapping it says it cannot be deciphered yet); a tome
  dropped into lava or deep water is lost; acquirement offers are the native ones (e.g. plate armour to a stealth
  character). Balance against other backgrounds is not established (scripted play only; owner playtest pending).
- Pre-existing: the play page header and launcher show "Dungeon Crawl Stone Soup", not "Working Title".
- Deleting a branch from a Claude session is refused by GitHub's proxy; stale test branches `actions-check`,
  `docs/align-directives`, `site-docs-align-directives` remain until deleted on GitHub.

## Provenance check (`tools/check-sources.py`)
- Compares files with donor trees at the commit pinned in SOURCES.md (Git tree data, not a donor checkout);
  `--staged` reads SOURCES.md and files from the index; checks the whole snapshot, so staged renames are
  covered. Without `--fetch`, a donor whose pinned commit is not available locally is reported INCOMPLETE
  (exit 0, never "passed"); `--fetch` and CI fetch it (trees only, cached in `.git/check-sources-donors.git`)
  and fail if they cannot. Modified or partial copies are not detected (reviewer's job).
- Tests: `python3 tools/test_check_sources.py` (offline; also run by "Web build").

## Owner-only settings (not blockers)
- Optional: make the "Web build" check required for merging into `main` (GitHub branch protection).

## Open questions for the owner
- Game name (replaces "Working Title").
