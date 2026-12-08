# STATE

_Last updated: 2026-12-08 (Milestone 01 — playable baseline, in progress)_

## What exists
- **Game:** unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs entirely in the
  player's browser with the game's own WebTiles client and a phone touch shell (adapted from Rogue Archive).
  No servers, databases or accounts. Player-visible name: placeholder "Working Title".
- **Repository:** https://github.com/cloudn9nexx/DungeonCrawlExperience — branch `setup/web-build` holds
  everything (full upstream history + our commits). It is the repo's default branch for now because it was
  pushed first. `main` does not exist on GitHub yet (see Blocked).
- **Build/deploy design:** GitHub Actions "Web build" builds every branch → publishes to deploy branch
  `site-main` (from main) or `site-<branch-slug>`; Cloudflare Pages (free) serves `site-main` as production and
  each `site-*` branch at its own stable address `site-<slug>.<project>.pages.dev`. Use those branch
  addresses for testing: each individual deployment also gets a one-off hash address, and saves made there
  are lost to the next build because a browser keeps saves per address.

## Verified (local build in this session's Linux container, Chromium via Playwright)
- Emulated Pixel 7: start screen opens in ~2 s; character created by tapping; 3 turns played; save and quit;
  page reload; character still listed. No page errors. Same results served from a sub-path.
- Unit tests 57/57; type check clean; borrowed-code check passes and blocks an unlogged copied file.
- Publish script tested against a local stand-in for GitHub.

## Not verified
- GitHub Actions build (it has never run, see Blocked); any hosted deployment; production/preview save
  isolation on real hosting; combat, inventory/equipment, stairs, death and new game; desktop
  keyboard/mouse play beyond waiting a turn; real Android phones; iPhone/Safari (no evidence either way).

## Blocked (needs the creative director)
1. GitHub Actions does not start on this repository: two pushes produced check suites from other apps but
   none from GitHub Actions. This session cannot read the repo's Actions settings.
2. The Cloudflare connection lacks the "Pages Write" permission, so the Pages project cannot be created.
3. Creating `main`: the one-time push was blocked by this session's safety check (it would skip the
   no-push-to-main hook). Plan: rename `setup/web-build` to `main` on GitHub, or approve the push.
4. Branch protection for `main` waits on 3.

## Links
- Repository: https://github.com/cloudn9nexx/DungeonCrawlExperience
- Game (production): not deployed yet
- Previews: not deployed yet

## Open questions for the creative director
- Game name (replaces "Working Title").
