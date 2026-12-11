# STATE

_Last updated: 2026-12-11 (standing direction rules; crash screen shows the game's reason; main build and
production publication re-verified)_

## Implementation
- Unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs only in the player's browser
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
- Cloudflare truncates a branch alias to 28 characters (e.g. `site-gameplay-archaeologist-discovery` is served at
  `site-gameplay-archaeologist.…`); the deployment list in the Cloudflare API shows the real alias.
- Crash screen (D14): a game abort shows the game's own `ERROR in '<file>' at line N` text after "Aborted()"
  (`web/games/dcss/adapter/crash.ts`, unit test `crash.test.ts`). Diagnostic only.
- Owner's Android crash report ("Aborted()" at Dungeon:1, HP 6/15, repeated "too injured to fight recklessly"):
  not reproduced, cause unknown, not fixed. Investigated on the Archaeologist preview: ~60 phone-emulation games
  with the game's stderr captured, hundreds of Fight/Throw/Quaff taps while too injured, 800 Fight presses in the
  same situation on desktop: no abort, no ERROR line. The low-health auto-fight guard is unchanged. The only
  reproducible abort is inherited and not player-reachable (a native wizard-mode save loaded in the browser build:
  `tags.cc` ASSERT, ability 10000). If it recurs, the crash screen now names the cause.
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
| Death → start screen "Your character has died" | PASS (2026-12-11: production, Fighter and Hunter) | PASS |
| New game after death | PASS (same runs) | PASS |
| Page errors | none | none |

Save isolation (one persistent phone browser profile): a save made on the preview's stable address is listed
there after the browser is closed and reopened; the same build's one-off hash address lists nothing.

## Not verified / limitations
- Real Android phones; iPhone/Safari (no evidence either way); Firefox; offline mode after first load.
- Combat/stairs were tested by scripted auto-explore, auto-fight and travel, not by hand-steered play.
- Previews whose branch names produce the same slug share one address and its saves.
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
