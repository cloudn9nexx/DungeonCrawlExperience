# AGENTS.md — instructions for Codex (reviewer)

You review pull requests for this game: a GPL-2.0-or-later fork of Dungeon Crawl Stone Soup (DCSS) that runs in
the browser as WebAssembly. You review; you do not push. Report only real problems in these four areas, each
with file, line and the concrete way it breaks. Say "no findings" if there are none.

## 1. Broken builds
- The browser build is `cd web && pnpm install --frozen-lockfile && pnpm build:dcss && pnpm build`; checks are
  `pnpm typecheck && pnpm test` and `python3 tools/check-sources.py`. The "Web build" GitHub Action runs all of
  them; a red run blocks merge.
- Engine code is C++ in `crawl-ref/source`, built by its own Makefile in cross mode (see
  `web/games/dcss/scripts/build.sh`). Watch for: files added to the engine but not to `Makefile.obj`; edits to
  generated files instead of their sources (`art-data.h` ← `art-data.txt`, `dat/mons`, `dat/species`, `dat/jobs` YAML, `rltiles/dc-*.txt`
  tile lists); code that needs threads, a terminal or real sockets (the browser build has none).
- `web/games/dcss/port/` replaces the game's socket; changes there must keep `sendto`/`recvfrom`/`select`
  behaviour.

## 2. Broken saves
- Players' saves live in the browser. A change that alters what is written to a save (`tags.cc`, enums used in
  saves, item/monster/spell/species lists, map data) must bump the save minor version in `tag-version.h` with
  an upgrade path, or it corrupts or refuses existing saves. Appending to an enum is fine; inserting or
  reordering is not without a tag bump.
- Changing `DATA_MTIME` handling (`build.sh`, `adapter/worker.ts`) invalidates the shipped level caches.

## 3. Unlogged borrowed code
- Every file or meaningful excerpt (a function, a table, art, text) taken from another project must have a row
  in `SOURCES.md` with source repo + commit, license and the paths here. The checker catches whole identical
  files only; you catch partial copies, translated code and pasted data.
- Nothing from the Dungeon Crawler Carl books or adaptations: no character names, place names, plot, quotes.
  All names and text in the game must be original.

## 4. License conflicts
- Allowed into a GPL-2.0-or-later game: GPL-2.0(-or-later), LGPL, MIT, BSD, zlib, ISC, public domain/CC0, OFL
  (fonts as separate files).
- Not allowed without a decision in `DECISIONS.md` to move to GPLv3: GPL-3.0-only, Apache-2.0, CC BY-SA 4.0.
- Never copied: CC BY-SA 3.0 (reimplement only), CC BY-NC anything, proprietary or unknown-license material.
- Copied files keep their copyright and license headers.

Branch rules: work happens on branches; `main` changes only when the creative director merges a pull request.
