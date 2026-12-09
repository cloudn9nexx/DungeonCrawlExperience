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

## D8 — Hosting: Cloudflare Pages free plan (creative director; supersedes D3's Render part)
Evaluated on merits: the game is static files, so any free static host works and switching later is cheap.
GitHub Pages gives one address per repo, so previews would share production's saves (browsers keep saves per
address). Render needs a new account, and its previews would share one address. Cloudflare Pages gives every
branch its own stable address, has no build step to run (GitHub Actions builds), and the owner already had an
account. Limits that matter (free plan, from Cloudflare's docs): 20,000 files and 25 MiB per file; the site is
~94 files, largest ~6 MB. Deploy branches: `site-main` → production, `site-<branch-slug>` → stable preview.

## D9 — No server-side play (creative director)
Multiplayer, persistent shared worlds and economies are not approved. The official WebTiles server setup
(always-on server, saved games on its disk) is therefore not used; the game runs only in the player's browser.

## D10 — Release tag recreated in CI (engineering)
Claude's sessions cannot push tags, and the game's build names its version with `git describe`, which needs
tag `0.34.1`. The workflow recreates that annotated tag on the fork-base commit before building.

## D11 — Roles and proportional process (owner, via game director)
Owner = creative director and final authority; ChatGPT = game director (design, priorities); Claude Code =
lead engineer (implementation, infrastructure, verification); Codex = independent reviewer. Completion
criteria scale with task type (investigation, docs, fix, implementation, experiment, deployment); builds,
deploys and owner playtests only where the task warrants them. Experiments are reversible and are not design
approvals. Save compatibility is preserved by default.

## D12 — Deploy addresses and branch names (engineering)
Cloudflare project `dungeoncrawlexperience`: production = deploy branch `site-main` at
https://dungeoncrawlexperience.pages.dev; preview = `site-<branch-slug>` at
`https://site-<branch-slug>.dungeoncrawlexperience.pages.dev` (stable per branch; keeps its saves across
builds; Cloudflare cuts the alias label to 28 characters, e.g. `site-claude-modern-rpg-inter`). Each build also gets a one-off `<hash>.dungeoncrawlexperience.pages.dev` address with its own empty
saves: not for playtesting. Only the branch named exactly `main` publishes production; a branch whose slug is
`main` (e.g. `Main`) fails the build. Every push builds (no path filters), so creating a branch builds it.
Sessions reach these hosts through the personal cloud environment `dungeoncrawlexperience`, whose allowlist
names exact hosts; a new preview address must be added there before a session can test it.

## D13 — `main` protection (engineering, owner-applied)
`main` is the default branch with a classic protection rule: pull request required (1 approval), no
force-push, no deletion, admins not enforced. The owner is the only account and cannot approve their own pull
request, so they merge with GitHub's "bypass rules" tick box after playing the preview. Claude-side hooks also
refuse pushes to `main`.

## D14 — Experiment E01 built from one DCSS vault, forced onto D:3 (engineering, experiment only)
Milestone 02 asks whether earlier access to a powerful situational tool makes better decisions. Built with
DCSS's own vault language only (`dat/des/experiments/e01_opportunity.des`), no engine code: one optional side
area (guarded hall → back room; narrow passage past a lone guard → dead-end alcove). The tool is one of DCSS's
experience-recharging evokers, so it stays useful after the encounter; the pool honours DCSS's per-game item
sets. Variant A puts it in the back room, B in the alcove; the other spot gets one consumable, so layout,
monsters, trap and loot are the same in both. `PLACE: D:3` forces it onto every D:3 so every playtest meets it
(normal DCSS would place it rarely). Variant is a seeded coin flip, overridable by a character name ending
`-a`/`-b` so the owner and tests can pick it. Lives only on the experiment branch and its preview address;
not a design approval; remove the file to revert.

## D15 — Milestone 03 interface: keep engine, client and saves; add an RPG layer fed by engine data (engineering, experiment branch)
Compared selective reuse, substantial client adaptation and client replacement (donors pinned in SOURCES.md).
Super Dungeon Crawl's mobile overlay targets DCSS trunk and a native app, is tied to its own HUD/renderer, and
reads skills and the character screen from text; Polished Crawl and PocketZot are AGPL (reference only;
copying would force a licence change) and replace the client wholesale, which would discard the working
WebTiles map, menus, save/restore and conformance tests. Chosen: keep the engine, saves and upstream WebTiles
client as the map and fallback for every screen; add presentation-only structured data in `tileweb.cc` (a `ui`
object in the `player` message, sent only on change) and two command-mode control messages (`ra_item`,
`ra_skill`) that run the engine's own item actions and training calls; build a native DOM layer in the adapter
(`rpg.ts`: action bar with Bag / Here / Magic / Skills / Hero and quick slots; panels for inventory by
category with item cards, ground items with selective pickup, spells and abilities, skills and training, hero
summary). Targeting on touch: first tap previews (upstream `target_cursor`), a second tap on the same cell
confirms (`click_cell`); Cancel/Escape backs out. Nothing new is written to saves (no `tag-version.h` change).
Every panel offers the full DCSS screen as a fallback. Lives on branch `claude/modern-rpg-interface-h3fkaq` and
its preview only; not merged.
