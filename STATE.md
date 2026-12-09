# STATE

_Last updated: 2026-12-09 (Milestone 01 — playable baseline delivered)_

## Implementation
- Unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs only in the player's browser
  (game's own WebTiles client + phone touch shell adapted from Rogue Archive). No servers, databases,
  accounts. Saves live in the browser per address, with export/import. Player-visible name: "Working Title".
- Repo: https://github.com/cloudn9nexx/DungeonCrawlExperience. Default branch `main` (protected: pull request
  required, 1 approval, no force-push, no deletion; admins not enforced). `main` = `setup/web-build` = 6d7af98.
- Build: GitHub Actions "Web build" on every push → deploy branch `site-<slug>` (`main` → `site-main`).
  Successful runs: 48172057875, 48174950488, 48200502115 (setup/web-build), 48207026134 (`main`, ~7 min:
  game compile, unit tests, type check, provenance check, publish).
- Hosting: Cloudflare Pages free, project `dungeoncrawlexperience`, Git-connected, no build step.
  - Production: https://dungeoncrawlexperience.pages.dev ← `site-main` 2211488 (built from `main` 6d7af98),
    Cloudflare deployment 3c5d3e92.
  - Preview (stable per branch): `https://site-<slug>.dungeoncrawlexperience.pages.dev`, e.g.
    https://site-setup-web-build.dungeoncrawlexperience.pages.dev
  - One-off per-build addresses (`<hash>.dungeoncrawlexperience.pages.dev`) start with empty saves; not for
    playtesting.
- Sessions reach the site through personal cloud environment `dungeoncrawlexperience` (exact-host allowlist;
  add each new preview host before testing it).

## Verified on production (Playwright Chromium; "phone" = Pixel 7 emulation with touch, "desktop" = 1366×850)
| Check | Phone | Desktop |
|---|---|---|
| Start screen loads (cold) | 4 s | 4 s |
| Character creation | PASS (taps) | PASS (clicks) |
| Movement, turns pass | PASS | PASS |
| Inventory opens, lists kit | PASS | PASS |
| Equipment: unwield + re-wield weapon | PASS | PASS |
| Save (Shift+S), page reload, resume at same turn/HP/depth | PASS | PASS |
| Auto-explore | PASS | PASS |
| Combat (auto-fight and direct attacks) | PASS | PASS |
| Stairs: Dungeon:1 → Dungeon:2 | PASS | PASS |
| Game over (abandon character, Ctrl+Q) → start screen → new game | PASS | PASS |
| Page errors | none | none |

Start screen on production reports version 0.34.1-8-g6d7af98af2 (= `main` 6d7af98).
Death in combat → start screen → new game: PASS on desktop on an earlier preview build (same game code). On
production, scripted characters survived every 22-minute run (Dungeon:3 at most); death by combat there is
not yet observed. Game over by abandoning the character uses the same end-of-game screens and passes.

Save isolation (one persistent browser profile): a save on production is listed there and not on the preview
address; a save on the preview address is listed there and not on production; a preview save stays listed
after the browser is closed and reopened and after a new build is published to that address; a build's
one-off hash address lists none of them.

## Not verified / limitations
- Real Android phones; iPhone/Safari (no evidence either way); Firefox; offline mode after first load.
- Combat/stairs were tested by scripted auto-explore, auto-fight and travel, not by hand-steered play.
- Previews whose branch names produce the same slug share one address and its saves.
- Merging: the owner is the only GitHub account and cannot approve their own pull request, so merges use
  GitHub's "bypass rules" tick box (allowed because admins are not enforced).
- Cloudflare lists an idle "queued" entry when a source branch changes; it never builds. Harmless; cleared
  by Claude when seen.
- Claude sessions cannot delete branches, push tags or change GitHub settings (proxy refuses).

## Blocked
- None.

## Open questions for the owner
- Game name (replaces "Working Title").
