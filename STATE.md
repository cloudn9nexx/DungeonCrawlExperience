# STATE

_Last updated: 2026-12-09 (Milestone 01 — playable baseline)_

## Implementation
- Unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs only in the player's browser
  (game's own WebTiles client + phone touch shell adapted from Rogue Archive). No servers, databases,
  accounts. Saves live in the browser per address, with export/import. Player-visible name: "Working Title".
- Repo: https://github.com/cloudn9nexx/DungeonCrawlExperience. Baseline branch `setup/web-build` (current
  GitHub default). `Main` (capital M, created by mistake) points at an older commit; canonical `main` not yet
  created (see Blocked).
- Build: GitHub Actions "Web build" on every push → deploy branch `site-<slug>` (`main` → `site-main`). Runs
  48172057875 and 48174950488: success (~7 min each; game compile, unit tests, type check, provenance check).
- Hosting: Cloudflare Pages free, project `dungeoncrawlexperience`, Git-connected, no build step.
  - Production: https://dungeoncrawlexperience.pages.dev ← `site-main` (empty until `main` exists).
  - Preview (stable per branch): https://site-setup-web-build.dungeoncrawlexperience.pages.dev
  - One-off per-build addresses (`<hash>.dungeoncrawlexperience.pages.dev`) start with empty saves; not for
    playtesting.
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
| Death → start screen "Your character has died" | not reached in 22 min (character kept winning) | PASS |
| New game after death | not reached | PASS |
| Page errors | none | none |

Save isolation (one persistent phone browser profile): a save made on the preview's stable address is listed
there after the browser is closed and reopened; the same build's one-off hash address lists nothing.

## Not verified / limitations
- Real Android phones; iPhone/Safari (no evidence either way); Firefox; offline mode after first load.
- Production address: no deployment yet (needs `main`).
- Combat/stairs were tested by scripted auto-explore, auto-fight and travel, not by hand-steered play.
- Previews whose branch names produce the same slug share one address and its saves.
- Deleting a branch from a Claude session is refused by GitHub's proxy; stale test branches `actions-check`,
  `docs/align-directives`, `site-docs-align-directives` remain until deleted on GitHub.

## Blocked (owner, GitHub settings this session cannot change)
1. Create lowercase `main` from `setup/web-build`, make it the default branch, delete `Main`.
2. Branch protection for `main` (require a pull request; block force-push and deletion).

## Open questions for the owner
- Game name (replaces "Working Title").
