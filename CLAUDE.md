# CLAUDE.md

Original roguelike forked from Dungeon Crawl Stone Soup 0.34.1, runs in the browser as WebAssembly. The
creative director (non-programmer, Android phone only) plays previews and merges. Tasks come from a ChatGPT
design director; content comes only from the creative director's decisions. Read STATE.md first.

## Commands (from the repo root)
- Browser build: `cd web && pnpm install && pnpm build:dcss && pnpm build` → site in `web/apps/web/dist`
  (first game build ~20 min on 4 cores; later runs reuse object files in `crawl-ref/source`).
- Play locally: `cd web && pnpm preview` (http://localhost:4173).
- Checks: `cd web && pnpm typecheck && pnpm test`; `python3 tools/check-sources.py`.
- Deploy: push a branch. The "Web build" Action builds it and force-publishes the files to deploy branch
  `site-<branch-slug>` (main → `site-main`). Cloudflare Pages (free plan, Git-connected, no build command)
  serves `site-main` as production and each `site-*` branch at its own stable address (links in STATE.md).
- Tags cannot be pushed from Claude sessions; the workflow recreates the `0.34.1` tag that `git describe`
  needs. Never rely on other tags existing on GitHub.

## Done means
Pushed on a branch (never main) with a pull request; "Web build" Action green; the branch's stable preview
address (`site-<slug>.<project>.pages.dev`, not a per-deployment hash address) opened in desktop and phone
emulation (Playwright, Pixel 7) and a new character started and moved; STATE.md, DECISIONS.md and SOURCES.md
updated; reply ends with the three-part handoff (what changed, preview link + 3 tests, PASTE THIS TO CHATGPT).

## License rules
Game is GPL-2.0-or-later. Before copying anything from another project: clone it outside this repo
(`/home/user/donors/`), check its license, add a row to SOURCES.md (repo + commit, license, paths here) in the
same commit. Copy only GPL-2.0(+)/LGPL/MIT/BSD/zlib/ISC/CC0/public domain/OFL fonts. CC BY-SA 3.0: reimplement
only. CC BY-SA 4.0, GPL-3.0-only, Apache-2.0: stop and ask (needs GPLv3). Nothing from the Dungeon Crawler Carl
books: no character names, places, plot or quotes; all names and text original.

## Enforced (do not work around)
- No pushes to main, no `--no-verify`: `.claude/hooks/guard-bash.py`, `.githooks/pre-push`. Changing the hooks
  or `.claude/settings.json` needs the creative director's explicit OK.
- Unlogged borrowed code: `.githooks/pre-commit` and CI run `tools/check-sources.py`. The SessionStart hook sets
  `core.hooksPath=.githooks`.

## Traps
- The wasm build compiles inside `crawl-ref/source` (objects are git-ignored). A native build in the same tree
  overwrites them: use a separate worktree for native builds.
- Save compatibility: anything written to saves (`tags.cc`, enums, monster/item/spell/species lists) needs a
  `tag-version.h` minor bump with an upgrade path; append to enums, never insert.
- Level/database caches are generated at build time with a fixed data mtime (`DATA_MTIME` in `build.sh` and
  `web/games/dcss/adapter/worker.ts`); keep both in step.
- `git describe` names the version, so CI checks out full history and recreates tag `0.34.1`; shallow
  clones or a missing tag break the build (`webserver` target runs `git describe`).
- Generated files: edit `art-data.txt`, `dat/{mons,species,jobs}/*.yaml`, `rltiles/dc-*.txt`, not their outputs.
- Internal identifiers still say `dcss`, `@rogue-archive/*`, `ROGUE_ARCHIVE_*` (from the borrowed shell); they
  are not shown to players. Player-visible name is the placeholder "Working Title" until the game is named.
- `.github/workflows/ci.yml` is upstream's; manual-only on purpose (it pings upstream's IRC).
