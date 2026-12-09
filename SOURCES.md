# SOURCES

Every piece of code, data or art that came from somewhere else is logged here **before** it is committed.
`tools/check-sources.py` (pre-commit hook and CI) fails if a file identical to a donor file is not covered by
a "Paths here" entry, or if an entry matches no file. Partial copies are the reviewer's job (AGENTS.md).

License rules: the game is GPL-2.0-or-later. OK to copy: GPL-2.0(-or-later), LGPL, MIT, BSD, zlib, Apache-2.0
(only if we move to GPLv3), public domain / CC0, OFL (fonts, as separate files). CC BY-SA 3.0: reimplement only,
never copy. CC BY-SA 4.0 and GPL-3.0-only: needs the game to be GPLv3 — flag to the creative director first.
Never copy anything from the Dungeon Crawler Carl books or their adaptations.

## Donor repositories

- Dungeon Crawl Stone Soup — Repo: https://github.com/crawl/crawl @ 1eebc1a2892e1c89776a0d7a10691f8dac8d9796 (tag 0.34.1)
- Rogue Archive — Repo: https://github.com/jackhale98/rogue_archive @ a7d7b8ae9fa9b5f09dc6eeff1d97f71375a6ecea
- Super Dungeon Crawl — Repo: https://github.com/vimuston/super-dungeon-crawl @ cf2146814dc768c997ddd83f3f63a7154fc37ff1

## Log

| Source | Paths here | License | What we took | Changed? |
|---|---|---|---|---|
| Dungeon Crawl Stone Soup 0.34.1 (fork base) | `crawl-ref/` `.github/ISSUE_TEMPLATE/` `.github/workflows/ci.yml` `.github/workflows/deps.py` `.github/workflows/debian_changelog.py` `README.md` `LICENSE` `SECURITY.md` `codecov.yml` `.gitmodules` `.mailmap` `.gitignore` | GPL-2.0-or-later (with MIT/BSD/CC0 parts listed in `crawl-ref/docs/license/`) | The whole game: engine, data, tiles, WebTiles client | `ci.yml` set to manual-only (it notifies upstream's IRC) |
| Rogue Archive (DCSS port) | `web/games/dcss/` | GPL-2.0-or-later (SPDX headers in the files) | WebAssembly platform layer (socket → Web Worker), curses/backtrace stubs, WebTiles client host page, touch/phone adapter, conformance tests | `scripts/build.sh` builds from this repo instead of cloning upstream |
| Rogue Archive (shell) | `web/apps/` `web/packages/` `web/tools/` `web/e2e/` `web/licenses/` `web/package.json` `web/pnpm-lock.yaml` `web/pnpm-workspace.yaml` `web/tsconfig.base.json` `web/tsconfig.json` `web/vitest.config.ts` `web/eslint.config.js` `web/playwright.config.ts` `web/.prettierrc.json` `web/.prettierignore` `web/.editorconfig` `web/.gitignore` | MIT (Copyright 2026 Rogue Archive contributors; text in `web/licenses/ROGUE-ARCHIVE-LICENSE.txt`) | Web app shell (React + Vite): start screen, saves export/import, settings, offline cache, touch dock | Trimmed to this game only; brand name and logo replaced with a placeholder; home page opens the game |
| Rogue Archive (catalog) | `web/games/catalog.json` | MIT | Game description entry for DCSS | Other games removed |
| Super Dungeon Crawl `patches/webtiles-spells.patch`, `patches/webtiles-abilities.patch` | `crawl-ref/source/tileweb.cc` | GPL-2.0-or-later (repo `LICENSE` + `NOTICE`: `patches/` is the project's original work, GPL-2.0-or-later) | Approach and field set for sending the spell and ability lists in the WebTiles `player` message (key, name, fail, MP, usable, tile, texture) | Rewritten into one `ui` object with extra fields (schools, level, power, range, ability cost, god flag); own signature/send-on-change mechanism; skills, items, floor and control messages are our own |

## Consulted, nothing copied (Milestone 03 interface research)

- Polished Crawl https://github.com/vittis/polished-crawl @ f1802e367c5a120cff7a39402c2d1aad78ac0979 — AGPL-3.0-or-later
  (its `engine/` patches GPL-2.0-or-later): architecture reference only.
- PocketZot https://github.com/pocketzot/pocketzot @ eef0077d5f9f5b5c73ec789a80c08d260ed6bf7d — AGPL-3.0: reference only.
- roguelike-browser-boilerplate https://github.com/chr15m/roguelike-browser-boilerplate @ 424ac4588c1e86a45b490ad67541506ac166897a — MIT: reference only.
- Super Dungeon Crawl's `overlay/` mobile client (`mobile.js`, `mobilemenus.js`, CSS) @ the commit above: reviewed, not copied.

## Libraries bundled into the website (installed by pnpm, not stored here)

| Package | License |
|---|---|
| react, react-dom | MIT |
| @fontsource-variable/fraunces, @fontsource-variable/ibm-plex-sans, @fontsource/ibm-plex-mono | OFL-1.1 (fonts) |
| Emscripten runtime and libc/libc++ (compiled in) | MIT / NCSA / Apache-2.0 WITH LLVM-exception |
