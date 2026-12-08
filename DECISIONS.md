# DECISIONS

Newest last. Each entry: what was decided, why, who decided.

## D1 — Fork base is DCSS 0.34.1 (engineering)
Our `main` starts at the 0.34.1 release tag (commit 1eebc1a), not upstream's moving master: a release is stable
and it is the version the browser reference port is verified against.

## D2 — Browser build: the game runs on the player's device (engineering)
The game is compiled to WebAssembly and runs inside the browser, using the method from Rogue Archive: the
game's own WebTiles client draws the screen, and the network socket is replaced by a Web Worker. No game server
is needed, so hosting is free static files, it works offline, and saves live in the browser (with
export/import). The same site works on phone and PC; a desktop app can wrap it later.

## D3 — Hosting: GitHub Actions builds, Render serves (engineering)
Building the game takes 5–20 minutes, too slow for Render's build minutes. A GitHub Actions workflow
(`.github/workflows/web-build.yml`) builds every pushed branch and publishes the finished files to deploy
branches: `site-main` (the playable game) and `site-previews` (one folder per branch). Two free Render static
sites serve those branches unchanged.

## D4 — Shell borrowed from Rogue Archive, trimmed to one game (engineering)
We copied Rogue Archive's web shell (touch controls, phone layout, saves, settings, offline) instead of writing
one, removed its other games, and made the home page open the game directly.

## D5 — Placeholder name "Working Title" (engineering, pending creative director)
The reference project's name and logo were removed from everything players see, so we do not pass ourselves
off as them. Until the creative director names the game, the site says "Working Title" with a plain "@" icon.

## D6 — Upstream's CI is manual-only (engineering)
DCSS's own CI workflow runs a dozen platform builds on every push and notifies upstream's IRC channel; it now
only runs when started by hand. Our checks are in `web-build.yml`.

## D7 — Rules enforced by hooks (engineering)
No pushes to main and no skipped git hooks: blocked by a Claude Code hook (`.claude/hooks/guard-bash.py`), a git
pre-push hook, and (once the repo exists) GitHub branch protection. Unlogged borrowed code: blocked by a git
pre-commit hook and CI (`tools/check-sources.py`).
