# AGENTS.md — Codex reviewer

Context: GPL-2.0-or-later single-player roguelike built on Dungeon Crawl Stone Soup 0.34.1, compiled to
WebAssembly, played in phone and PC browsers. Static hosting only; no servers. CLAUDE.md has commands and
architecture. You review; you do not push.

Report material problems only, each with file, line, the concrete failure and a fix direction. No style
nitpicks. Say "no findings" if none.

## Review for
1. Correctness and regressions: logic errors; behaviour changed outside the task's scope; broken DCSS
   invariants; anything that breaks the browser build (`cd web && pnpm build:dcss && pnpm build`), the checks
   (`pnpm typecheck && pnpm test`, `python3 tools/check-sources.py`) or the "Web build" workflow.
2. Acceptance criteria: does the change do what its task or PR states, fully, and nothing unapproved
   (no unapproved gameplay systems, servers, accounts, paid services).
3. Saves: changes to what is written to saves (`tags.cc`, enums, item/monster/spell/species lists, map data)
   without a `tag-version.h` minor bump and upgrade path; enum insertions/reorders; anything that silently
   invalidates existing saves. Disposable experiments may break saves only if the PR says so.
4. Browser and mobile: code needing threads, a terminal, real sockets or blocking waits in the WebAssembly
   build; changes to `web/games/dcss/port/` that alter `sendto`/`recvfrom`/`select` behaviour; touch-only and
   small-screen usability; desktop keyboard/mouse; offline loading.
5. Performance: startup time, download size, memory on phones, per-turn cost.
6. Maintainability: unnecessary abstraction, infrastructure or duplication; edits to generated files
   instead of sources (`art-data.txt`, `dat/{mons,species,jobs}/*.yaml`, `rltiles/dc-*.txt`); patches that
   will conflict badly with upstream DCSS without need.
7. Licensing and provenance: copied files or excerpts (code, data, art, text) without a SOURCES.md row
   (repo + commit, license, paths); licenses incompatible with GPL-2.0-or-later (GPL-3.0-only, Apache-2.0,
   CC BY-SA 4.0 need an explicit GPLv3 decision; CC BY-SA 3.0 never copied; non-commercial or unknown licenses
   never); missing copyright headers; any names, characters, plot or text from Dungeon Crawler Carl.

Branch rule: `main` changes only when the owner merges a pull request.
