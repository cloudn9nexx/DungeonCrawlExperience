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
builds). Each build also gets a one-off `<hash>.dungeoncrawlexperience.pages.dev` address with its own empty
saves: not for playtesting. Only the branch named exactly `main` publishes production; a branch whose slug is
`main` (e.g. `Main`) fails the build. Every push builds (no path filters), so creating a branch builds it.
Sessions reach these hosts through the personal cloud environment `dungeoncrawlexperience`, whose allowlist
names exact hosts; a new preview address must be added there before a session can test it.

## D13 — Provenance check reads pinned donor trees; incomplete coverage is stated, not passed (engineering)
`tools/check-sources.py` compares against donor blob ids at the pinned commit (`git ls-tree`), reads the index
in `--staged` mode, and checks the whole snapshot. A pre-commit run without the pinned donor commit available
locally reports INCOMPLETE but does not block the commit (failing every offline commit would push sessions
toward skipping hooks); CI always fetches and fails if a pinned donor cannot be fetched.

## D14 — Archaeologist experiment: donor adaptation on DCSS's own content path (engineering)
Experiment on branch `gameplay/archaeologist-discovery` (task from the game director; not merged, not an approved
feature). bcrawl's Archaeologist (pinned d9800d2) is added the way DCSS adds content (job YAML + appended
`JOB_ARCHAEOLOGIST`; appended `MISC_DUSTY_TOME`; `TAG_MINOR_ARCHAEOLOGIST` save minor), following the
content-extension path verified in commit 58ec1e6. The reward reuses the native scroll of acquirement, as the donor
does: at experience level 5 the tome becomes that scroll, so the menu, its stored choices, cancelling and save/reload
are upstream code. Level 5 is the donor's value, kept as the experiment's parameter. The tome's tile is appended at
the end of the main tile sheet so no existing tile index moves. New background letters: Archaeologist takes `m` in
the Adventurer column, so every later background shifts by one letter (Alchemist becomes `A`).
Player-visible text follows the game's setting, not the donor's: crawlers were forced into the Dungeon, so the
background and tome descriptions are original (owner correction, 2026-12-11); the donor's mechanics and its
in-world artefact lore lines are kept. The undeciphered tome is not offered as a quiver action (it has none).

## D15 — Crash screen shows the game's own reason (engineering)
A DCSS ASSERT/die in the browser build ends in `abort()`, which the shell showed only as "Aborted(). Build with
-sASSERTIONS for more info." The worker now appends the game's last stderr line starting `ERROR in '` (file, line,
failed check) to the crash message. Nothing is suppressed or recovered differently; the point is that a crash a
player meets (e.g. the owner's Android report) can be diagnosed from its screenshot alone.
