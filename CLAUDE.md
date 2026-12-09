# CLAUDE.md

Original single-player roguelike on Dungeon Crawl Stone Soup 0.34.1, played in phone and PC browsers as
WebAssembly. Dungeon Crawler Carl is inspiration, not specification: no names, characters, plot or text from
it. Read STATE.md first.

## Roles
- Owner: creative director, final authority, playtester. Non-programmer, Android phone only. Supplies
  decisions, authorizations, handoffs, meaningful playtests. Never hand the owner work an AI can do.
- ChatGPT: game director; owns experience, design, research, priorities, sequencing. Writes tasks.
- Claude Code (you): lead engineer; owns implementation, architecture, investigation, repo, infra,
  deployment, verification. Challenge inefficient requests; propose better routes; decide within scope.
- Codex: independent reviewer when valuable (AGENTS.md).

## Approved scope
Single player; browser only (static files, no servers, databases, accounts, multiplayer, shared worlds or
economies); free hosting (Cloudflare Pages); no gameplay systems beyond unmodified DCSS unless a task approves
them. An approved experiment is not a design approval.

## How to work
- Before custom code, check what DCSS already does (options, modes, Lua, `dat/` data, upstream commits, forks)
  and reuse it.
- Task types and what "done" requires:
  - Investigation: findings with evidence; no build or deploy.
  - Docs: accurate files; no build.
  - Bug fix / implementation: build + task-relevant tests; preview deploy if it changes play.
  - Experiment: own branch, reversible, labelled as experiment; preview deploy.
  - Deployment: live address opened and checked.
  Owner playtest only when the change affects play. Report tested vs not tested, limits, blockers.
- Update STATE.md when implementation, verification or blockers change; DECISIONS.md for real decisions;
  SOURCES.md when provenance changes. Not otherwise.
- Handoffs to ChatGPT: dense, no repetition. Replies to the owner: plain words, one instruction per action.

## Commands (repo root)
- Browser build: `cd web && pnpm install && pnpm build:dcss && pnpm build` → `web/apps/web/dist`
  (first game build ~20 min on 4 cores; later runs reuse objects in `crawl-ref/source`).
- Local play: `cd web && pnpm preview` (http://localhost:4173). Checks: `cd web && pnpm typecheck && pnpm test`;
  `python3 tools/check-sources.py`. Phone emulation: Playwright, `devices['Pixel 7']`.
- Deploy: push a branch. Workflow "Web build" builds it and force-publishes `site-<branch-slug>` (main →
  `site-main`); Cloudflare Pages serves `site-main` as production and each `site-*` branch at a stable
  address `site-<slug>.<project>.pages.dev`. Test on that stable address, not a per-deployment hash address:
  browsers keep saves per address. Only the branch named exactly `main` publishes production; other branches
  whose slug is `main` (e.g. `Main`) fail the build. Distinct branches with the same slug share a preview.

## Saves
Preserve save compatibility by default: anything written to saves (`tags.cc`, enums, monster/item/spell/species
lists, map data) needs a `tag-version.h` minor bump with an upgrade path; append to enums, never insert. A
task-approved disposable experiment may break save compatibility only on its own branch address, stated in
the PR and STATE.md. Never silently invalidate existing saves.

## Licenses
Game is GPL-2.0-or-later. Before reusing code, data or art: clone the donor outside the repo
(`/home/user/donors/`), check the license of the specific files, log repo + commit, license and paths in
SOURCES.md in the same commit. Copy only GPL-2.0(+)/LGPL/MIT/BSD/zlib/ISC/CC0/public domain/OFL fonts. CC BY-SA
3.0: reimplement only. CC BY-SA 4.0, GPL-3.0-only, Apache-2.0: ask first (needs GPLv3). Unknown license: don't.

## Enforced (do not bypass; changing these needs the owner's explicit OK)
- No pushes to main, no `--no-verify`: `.claude/hooks/guard-bash.py`, `.githooks/pre-push`.
- Unlogged borrowed code: `.githooks/pre-commit` and CI run `tools/check-sources.py`. SessionStart sets
  `core.hooksPath=.githooks`.

## Traps
- Claude sessions cannot push tags, delete branches, call GitHub's Actions/settings APIs, or set branch
  protection (owner does these on github.com, Desktop site view); the
  workflow recreates tag `0.34.1` (needed by `git describe`; the `webserver` target fails without it).
- The wasm build compiles inside `crawl-ref/source` (objects git-ignored); a native build in the same tree
  overwrites them: use a separate worktree.
- Level/database caches are built at build time with a fixed data mtime (`DATA_MTIME` in
  `web/games/dcss/scripts/build.sh` and `web/games/dcss/adapter/worker.ts`); keep both in step.
- Edit sources, not generated files: `art-data.txt`, `dat/{mons,species,jobs}/*.yaml`, `rltiles/dc-*.txt`.
- Internal identifiers `dcss`, `@rogue-archive/*`, `ROGUE_ARCHIVE_*` come from the borrowed shell; not shown
  to players. Player-visible name: placeholder "Working Title".
- `.github/workflows/ci.yml` is upstream's; manual-only on purpose (it pings upstream's IRC).
