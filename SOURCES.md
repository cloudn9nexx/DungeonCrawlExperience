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
- bcrawl — Repo: https://github.com/b-crawl/bcrawl @ d9800d219b5e0ab840c8065e44f875fa19dd63ff

## Log

| Source | Paths here | License | What we took | Changed? |
|---|---|---|---|---|
| Dungeon Crawl Stone Soup 0.34.1 (fork base) | `crawl-ref/` `.github/ISSUE_TEMPLATE/` `.github/workflows/ci.yml` `.github/workflows/deps.py` `.github/workflows/debian_changelog.py` `README.md` `LICENSE` `SECURITY.md` `codecov.yml` `.gitmodules` `.mailmap` `.gitignore` | GPL-2.0-or-later (with MIT/BSD/CC0 parts listed in `crawl-ref/docs/license/`) | The whole game: engine, data, tiles, WebTiles client | `ci.yml` set to manual-only (it notifies upstream's IRC) |
| Rogue Archive (DCSS port) | `web/games/dcss/` | GPL-2.0-or-later (SPDX headers in the files) | WebAssembly platform layer (socket → Web Worker), curses/backtrace stubs, WebTiles client host page, touch/phone adapter, conformance tests | `scripts/build.sh` builds from this repo instead of cloning upstream |
| Rogue Archive (shell) | `web/apps/` `web/packages/` `web/tools/` `web/e2e/` `web/licenses/` `web/package.json` `web/pnpm-lock.yaml` `web/pnpm-workspace.yaml` `web/tsconfig.base.json` `web/tsconfig.json` `web/vitest.config.ts` `web/eslint.config.js` `web/playwright.config.ts` `web/.prettierrc.json` `web/.prettierignore` `web/.editorconfig` `web/.gitignore` | MIT (Copyright 2026 Rogue Archive contributors; text in `web/licenses/ROGUE-ARCHIVE-LICENSE.txt`) | Web app shell (React + Vite): start screen, saves export/import, settings, offline cache, touch dock | Trimmed to this game only; brand name and logo replaced with a placeholder; home page opens the game |
| Rogue Archive (catalog) | `web/games/catalog.json` | MIT | Game description entry for DCSS | Other games removed |
| bcrawl (DCSS fork; Archaeologist background) | `crawl-ref/source/dat/jobs/archaeologist.yaml` `crawl-ref/source/evoke.cc` `crawl-ref/source/tilepick-p.cc` `crawl-ref/source/ng-restr.cc` `crawl-ref/source/dat/descript/backgrounds.txt` `crawl-ref/source/dat/descript/items.txt` `crawl-ref/source/dat/defaults/messages.txt` | GPL-2.0-or-later (bcrawl `LICENSE`, same terms as DCSS; the adapted files carry no other notice) | Archaeologist definition (`job-data.h` 68–79: stats, kit, skills), tome → scroll of acquirement conversion with its messages and lore texts (`evoke.cc` 441–496), level-5 unlock and "remember the tome" message (`player.cc` 3232–3246), doll parts (`tilepick-p.cc` 976–980), Felid ban (`ng-restr.cc`), force_more line (`dat/defaults/messages.txt`). Partial copies, reimplemented for 0.34.1 | Job written as YAML; blowgun + curare needles → native curare darts; species list reduced to species that exist in 0.34.1; donor's pickup trigger (checked a prop never set on the tome, so it never fired) replaced by an item-type check; unlock recorded once in a player prop; explorer-hat tiles instead of the black hat; background and tome descriptions (`dat/descript`) rewritten for this project (the donor's premise, a tome whose maps led the character to the Dungeon, conflicts with the game's setting), with the level-5 hint. Tome tile reuses DCSS's own `item/book/cloth.png` (the donor's tome image is byte-identical to it); the menu icon `rltiles/gui/backgrounds/Ac.png` was drawn for this project |

## Libraries bundled into the website (installed by pnpm, not stored here)

| Package | License |
|---|---|
| react, react-dom | MIT |
| @fontsource-variable/fraunces, @fontsource-variable/ibm-plex-sans, @fontsource/ibm-plex-mono | OFL-1.1 (fonts) |
| Emscripten runtime and libc/libc++ (compiled in) | MIT / NCSA / Apache-2.0 WITH LLVM-exception |
