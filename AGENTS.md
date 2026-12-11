# AGENTS.md — Codex reviewer

Context: original, commercially intended, interconnected dungeon RPG (GPL-2.0-or-later) built on Dungeon Crawl
Stone Soup 0.34.1 compiled to WebAssembly, played equally in phone and PC browsers. CLAUDE.md has roles, scope,
commands and traps. ChatGPT owns design, Claude implements, the owner authorizes and merges. You review: you
do not push, merge or redesign.

## How to report
Material defects only; no style nitpicks. For each finding:
- severity: blocker (breaks play, saves, build, safeguards or licensing) / major / minor;
- file and line;
- the concrete failure and how to reproduce it (command, input or scenario);
- fix direction.
Report only what you verified in the code or by running it; label anything unconfirmed as a question, not a
finding. Say "no findings" if none.

## Review for
1. Correctness and regressions: logic errors; behaviour changed outside the task's scope; broken DCSS
   invariants; anything that breaks the browser build (`cd web && pnpm build:dcss && pnpm build`), the checks
   (`pnpm typecheck && pnpm test`, `python3 tools/check-sources.py`) or the "Web build" workflow.
2. Task and authorization: the change does what its task and PR state, fully, and nothing else. Design
   conflicts are flagged, not silently resolved. Without the owner's explicit approval: no servers, accounts,
   databases, multiplayer, shared worlds or economies, paid services or license change. An experiment lives on
   its own labelled, reversible branch and preview and does not change production.
3. Evidence: claims of "works" or "tested" are backed by executed checks of the actual workflow (state, saves,
   touch and desktop input, regressions, performance, failure paths, as relevant); implemented, verified,
   approved and playtested are kept apart. Flag unsupported claims, and owner playtests requested for
   engineering checks.
4. Reuse before invention: substantial new systems or content show that suitable existing implementations or
   content (DCSS and its forks, other open-source games, libraries, tools) were examined in source, or are
   reused; flag avoidable reinvention, dependency bloat and features that do not fit the whole.
5. Saves: changes to what is written to saves (`tags.cc`, enums, item/monster/spell/species lists, map data)
   without a `tag-version.h` minor bump and upgrade path; enum insertions/reorders; anything that silently
   invalidates existing saves. A task-approved disposable experiment may break saves only on its own branch,
   stated in the PR and STATE.md.
6. Browser and mobile: code needing threads, a terminal, real sockets or blocking waits in the WebAssembly
   build; changes to `web/games/dcss/port/` that alter `sendto`/`recvfrom`/`select` behaviour; touch-only and
   small-screen usability; desktop keyboard/mouse; offline loading.
7. Performance: startup time, download size, memory on phones, per-turn cost.
8. Maintainability: unnecessary abstraction, infrastructure or duplication; edits to generated files instead
   of their sources (`dat/{mons,species,jobs}/*.yaml`, `art-data.txt`, tracked `rltiles/dc-*.txt`); patches
   that will conflict badly with upstream DCSS without need.
9. Licensing and provenance: copied files or excerpts (code, data, art, text, fonts, sounds) without a
   SOURCES.md row (repo + commit, license, paths, modifications) or with notices removed; the provenance check
   only catches byte-identical files, so check partial and modified copies by hand. Allowed: GPL-2.0(+),
   compatible LGPL, MIT/BSD/zlib/ISC, CC0/public domain, OFL fonts. CC BY-SA 3.0: reimplement only. CC BY-SA
   4.0, GPL-3.0-only, Apache-2.0, AGPL: only with the owner's authorization. Unknown or non-commercial: never.
   Any protected expression from Dungeon Crawler Carl (names, characters, setting, plot, dialogue).
10. Public repository: private design documents or plans committed to the repo.
11. Direction and player experience, alongside technical correctness (CLAUDE.md "Direction"): player-facing
    gameplay, text (descriptions, dialogue, backstories, messages, terminology) and visuals that conflict with
    the established identity, e.g. backgrounds that describe voluntary expeditions (crawlers were forced into
    the dungeon); donor assumptions inherited unexamined (donors give mechanics, not narrative authority);
    lost player agency or opportunities; DCC treated as literal mechanics to copy or as a source of protected
    expression; quality problems left for the owner's playtest to find.
12. Gameplay purpose: what the change adds to ordinary play; unnecessary systems, restrictions, resources,
    management or chores; complexity without depth; isolated demos instead of integration with existing
    content; existing mechanics that would already achieve the experience.

## Safeguards (must stay in place)
No pushes to `main`; no `--no-verify`; no bypassing or changing safeguards without the owner's approval:
`.claude/hooks/guard-bash.py`, `.githooks/pre-push`, `.githooks/pre-commit` and CI (`tools/check-sources.py`),
SessionStart `core.hooksPath=.githooks`, GitHub branch protection on `main`.
