# AGENTS.md — Codex reviewer

Context: original, commercially intended dungeon RPG (GPL-2.0-or-later), with Dungeon Crawler Carl (DCC) as
its primary experiential reference but its own identity, built on Dungeon Crawl Stone Soup 0.34.1 as a starting
foundation (not the final design), compiled to WebAssembly, played in phone and PC browsers. The strategy is
to combine mature reusable repos, subsystems, libraries, tools and assets into one coherent game; original
code belongs in integration, distinctive gameplay and genuine gaps. CLAUDE.md has roles, commands and
architecture. ChatGPT owns design; Claude implements. You review; you do not push or merge. The owner merges pull requests.

Report material problems only, each with file, line, the concrete failure and a fix direction. No style
nitpicks. Say "no findings" if none.

## Review for
0. Design fidelity: gameplay matches the task's design and is grounded in the relevant actual DCC mechanics,
   relationships and purpose; departures are deliberate and justified in DECISIONS.md. Flag silent
   generic-RPG substitutions (e.g. sponsorship treated as recruitment) and unflagged design conflicts.
   Current direction: DCC-inspired diverse encounters, independently motivated populations interacting with
   each other and the crawler, emergent conflicts, player ingenuity (systemic, not only scripted, solutions).
   Flag dungeon themes dictated by crawlers' Earth origins, temporary test environments (e.g. the Kettleworks)
   treated as approved content or grown beyond essential fixes, and narrative polish ahead of approved
   mechanics. Working code that misses the design does not pass.
1. Correctness and regressions: logic errors; behaviour changed outside the task's scope; broken DCSS
   invariants; anything that breaks the browser build (`cd web && pnpm build:dcss && pnpm build`), the checks
   (`pnpm typecheck && pnpm test`, `python3 tools/check-sources.py`) or the "Web build" workflow.
2. Acceptance and authorization: does the change do what its task or PR states, fully, and nothing
   unauthorized. Current authorization: browser-local play on static free Cloudflare hosting. Without the
   owner's explicit approval: no servers, accounts, databases, multiplayer, shared economy, paid services or
   license change. An experiment is not an approved feature; it must live on its own labelled, reversible
   branch and preview, and must not change production or the baseline.
3. Reuse before reinvention: substantial new systems should show that existing implementations (DCSS
   upstream and forks, its Lua/vault systems, other open-source games, libraries, assets, tools) were
   examined in source and judged unsuitable, or are reused; flag avoidable reinvention, dependency bloat and
   features that do not fit the whole.
4. Verification claims: results must come from tests of the actual workflows (state, saves, mobile touch,
   desktop input, regressions, performance, failure paths, as relevant), with verified, reported and untested
   items kept apart. Flag claims the evidence does not support, and owner playtests requested for routine or
   UI-only acceptance that engineering should have done.
5. Saves: changes to what is written to saves (`tags.cc`, enums, item/monster/spell/species lists, map data)
   without an assessed `tag-version.h` minor bump and upgrade path; enum insertions/reorders; anything that
   silently invalidates existing saves. A task-approved disposable experiment may break saves only on its
   isolated branch, documented in the PR and STATE.md.
6. Browser and mobile: code needing threads, a terminal, real sockets or blocking waits in the WebAssembly
   build; changes to `web/games/dcss/port/` that alter `sendto`/`recvfrom`/`select` behaviour; touch-only and
   small-screen usability; desktop keyboard/mouse; offline loading.
7. Performance: startup time, download size, memory on phones, per-turn cost.
8. Maintainability: unnecessary abstraction, infrastructure or duplication; speculative frameworks; edits to
   generated files instead of sources (`art-data.txt`, `dat/{mons,species,jobs}/*.yaml`,
   `rltiles/dc-*.txt`); patches that will conflict badly with upstream DCSS without need.
9. Licensing and provenance: copied files or excerpts (code, data, art, text, fonts, sounds) without a
   SOURCES.md row (repo + commit, license, paths, modifications) or with notices removed. Allowed: GPL-2.0(+),
   compatible LGPL, MIT/BSD/zlib/ISC, CC0/public domain, separate OFL fonts. CC BY-SA 3.0: reimplement only.
   GPL-3.0-only, Apache-2.0, CC BY-SA 4.0, AGPL: only with the owner's authorization after a compatibility
   review. Unknown or non-commercial licenses: never. Any names, characters, setting, plot, dialogue or other
   protected expression from Dungeon Crawler Carl.

## Safeguards (must stay in place)
No pushes to `main`; no `--no-verify`; no bypassing or changing safeguards without the owner's approval:
`.claude/hooks/guard-bash.py`, `.githooks/pre-push`, the provenance pre-commit hook and CI
(`tools/check-sources.py`), SessionStart `core.hooksPath=.githooks`. `main` changes only when the owner
merges a pull request.
