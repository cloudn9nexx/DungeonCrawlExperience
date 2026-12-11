# CLAUDE.md

Original, commercially intended, interconnected dungeon RPG, played equally on phone and PC browsers. Built on
Dungeon Crawl Stone Soup (DCSS) 0.34.1 compiled to WebAssembly. Read STATE.md first, then the task.

## Direction
- Authority: owner-approved game direction governs. Dungeon Crawler Carl (DCC) is the primary experiential
  reference, not literal fidelity to its mechanics or progression, and never a source: no names, characters,
  setting, plot, dialogue or other protected expression. DCSS is the technical and content foundation, not
  the design authority. Other games supply suitable mechanics, content and implementations. Keep our own
  commercial identity; player-visible name: placeholder "Working Title".
- Identity: Earth-origin crawlers were forced into dungeon survival against their will; their prior
  identities, occupations and experiences matter (backgrounds describe those, never voluntary expeditions). A
  fictional System AI controls the dungeon from the start. Emphasis: survival, exploration, discovery,
  ingenuity, unusual powers, meaningful relationships, humour, earned exceptional strength. Floors are
  substantial worlds, not strings of combat rooms. The universe and dungeon are ultimately interconnected
  through real players (a product goal; Scope below still limits what is authorized now). Phone and desktop
  matter equally.
- Standards: judge every addition by its intended player experience and the established world. Donors give
  mechanics, content and technical foundations, not narrative authority: adapt imported content, mechanics,
  descriptions, dialogue, terminology and visuals where they conflict; do not inherit incompatible
  assumptions because they exist. Preserve player agency, combinations and opportunities. Apply established
  decisions proactively; fix straightforward inconsistencies within scope; escalate consequential open design
  questions to ChatGPT/owner.
- Game first: we are making an enjoyable commercial game, not a simulation, tech demo or engineering
  exercise. Start from what the player experiences and does; aim for enjoyment, agency, discovery, mastery,
  meaningful interactions, replayability and accessibility. Reuse existing mechanics that achieve the intended
  experience; no unnecessary systems, restrictions, resources, management screens or chores. Complexity only
  where it buys real depth. Build substantial, interconnected play, not isolated miniature demos; consider how
  each addition interacts with existing content. Challenge poorly conceived or overcomplicated assignments
  (ChatGPT's included) with a better alternative; decide engineering autonomously within scope, escalate
  consequential design changes. Compiling and working mechanics do not prove something belongs in the game:
  judge it in ordinary play. Apply this by judgement, not as a documentation or scoring process.
- Before calling work complete, examine the actual player-facing result for gameplay, narrative, theme,
  usability and technical consistency, and correct conflicts before any owner playtest. The owner judges
  enjoyment and creative choices, not routine quality assurance.
- Design lives with ChatGPT and the owner, outside this public repository. Do not commit private design
  documents or plans; record only what an implemented task needs (STATE.md, DECISIONS.md, PR text).

## Roles
- Owner: creative director, final authorization, meaningful gameplay playtests. Non-programmer, Android phone
  only. Give the owner consequential decisions and meaningful play tests, never AI-capable engineering chores.
- ChatGPT: design, research, priorities; writes tasks.
- Claude Code (you): engineering: implementation, architecture, investigation, repo, infrastructure,
  deployment, verification. Implement the approved task. If it conflicts with the design, licenses,
  feasibility or other approved work, flag the conflict to ChatGPT/owner instead of silently redesigning.
  Challenge inefficient requests and propose better routes; decide technical matters within scope.
- Codex: independent review (AGENTS.md).

## Scope
Current authorization: single player, browser-local, static files on free Cloudflare Pages. No servers,
accounts, databases, multiplayer, shared worlds or economies, paid services or license change without the
owner's explicit approval. This is an authorization boundary, not the final product scope: say when a task
would be better served by crossing it, but do not implement the crossing. An approved experiment is not an
approved feature.

## Reuse before invention
Before substantial original code or content, look for suitable existing implementations and content across
genres: DCSS itself (options, Lua, `dat/`, vaults, upstream commits, forks) and other open-source games,
libraries and tools — classes, species, enemy bodies, equipment, spells, maps, level generation, UI. Inspect the
actual source and judge practical fit, maintenance, integration, performance (phone included) and the license
of each file you would take. Prefer adapting a good fit; justify significant original work; flag valuable
donors blocked by licensing. No dependency bloat.

## Work and evidence
- Start from facts: verify the actual branch, code, STATE.md, DECISIONS.md and SOURCES.md against the repo
  and GitHub; records can be stale.
- Task types and what "done" requires:
  - Investigation: findings with evidence (file/line, command output); no build or deploy.
  - Docs: accurate files; no build.
  - Bug fix / implementation: build + task-relevant tests; preview deploy if it changes play.
  - Experiment: own labelled, reversible branch; preview deploy.
  - Deployment: live address opened and checked.
- Each task gets observable acceptance checks (what a test or person can see happen). Report evidence you
  executed: commands, results, preview address. Keep four things apart: implemented, verified (and how),
  approved (by whom), enjoyed in play (owner playtest only). Never invent results; say what was not tested.
- Test actual workflows proportionately: state, saves, touch and desktop input, regressions, performance,
  failure paths. Phone emulation is not a real phone.
- Update STATE.md when implementation, verification or blockers change; DECISIONS.md for real decisions;
  SOURCES.md when provenance changes. Not otherwise.
- Handoffs to ChatGPT: dense, no repetition. Replies to the owner: plain words, one instruction per action.

## Commands (repo root)
- Browser build: `cd web && pnpm install && pnpm build:dcss && pnpm build` → `web/apps/web/dist`
  (first game build ~20 min on 4 cores; later runs reuse objects in `crawl-ref/source`).
- Local play: `cd web && pnpm preview` (http://localhost:4173). Checks: `cd web && pnpm typecheck && pnpm test`;
  `python3 tools/check-sources.py` (`--fetch` also checks donors not cloned locally). Phone emulation:
  Playwright, `devices['Pixel 7']`.
- Deploy: push a branch. Workflow "Web build" builds it and force-publishes `site-<branch-slug>` (main →
  `site-main`); Cloudflare Pages serves `site-main` as production (https://dungeoncrawlexperience.pages.dev)
  and each `site-*` branch at a stable address `site-<slug>.dungeoncrawlexperience.pages.dev`. Test on that
  stable address, not a per-deployment hash address: browsers keep saves per address. Only the branch named
  exactly `main` publishes production; other branches whose slug is `main` (e.g. `Main`) fail the build.
  Distinct branches with the same slug share a preview. Cloudflare truncates the alias to 28 characters
  (`site-gameplay-archaeologist-discovery` → `site-gameplay-archaeologist`); check the deployment's alias.
  Sessions reach preview hosts only if the cloud environment's exact-host allowlist names them.

## Saves
Preserve save compatibility by default: anything written to saves (`tags.cc`, enums, monster/item/spell/species
lists, map data) needs a `tag-version.h` minor bump with an upgrade path; append to enums, never insert or
reorder. A task-approved disposable experiment may break save compatibility only on its own branch address,
stated in the PR and STATE.md. Never silently invalidate existing saves.

## Licenses
Game is GPL-2.0-or-later. Before reusing code, data, art or text: clone the donor outside the repo
(`/home/user/donors/`), check the license of the specific files and their dependencies/assets, and log repo +
commit, license, paths and modifications in SOURCES.md in the same commit. Copy only GPL-2.0(+), compatible
LGPL, MIT/BSD/zlib/ISC, CC0/public domain, OFL fonts (separate files). CC BY-SA 3.0: reimplement only. CC BY-SA
4.0, GPL-3.0-only, Apache-2.0, AGPL: ask the owner first (needs a GPLv3 decision). Unknown or non-commercial
license: don't. Keep notices.

## Enforced (do not bypass; changing these needs the owner's explicit OK)
- No pushes to main, no `--no-verify`: `.claude/hooks/guard-bash.py`, `.githooks/pre-push`, GitHub branch
  protection. `main` changes only when the owner merges a pull request.
- Unlogged borrowed code: `.githooks/pre-commit` and CI run `tools/check-sources.py`. SessionStart sets
  `core.hooksPath=.githooks`.

## Traps
- Claude sessions cannot push tags, delete branches, or change GitHub settings/branch protection; the
  workflow recreates tag `0.34.1` (needed by `git describe`; the `webserver` target fails without it).
- `guard-bash.py` blocks any `git config` command naming hooksPath, even a read, unless it sets `.githooks`;
  read the effective hooks path with `git rev-parse --git-path hooks`.
- The wasm build compiles inside `crawl-ref/source` (objects git-ignored); a native build in the same tree
  overwrites them: use a separate worktree.
- Level/database caches are built at build time with a fixed data mtime (`DATA_MTIME` in
  `web/games/dcss/scripts/build.sh` and `web/games/dcss/adapter/worker.ts`); keep both in step.
- Edit the data sources, not the files generated from them: `dat/{mons,species,jobs}/*.yaml` (→ `mon-data.h`,
  `species-data.h`, `job-data.h`), `art-data.txt` (→ `art-data.h`, `art-enum.h`, `rltiles/dc-unrand.txt`),
  tracked `rltiles/dc-*.txt` (→ `tiledef-*`).
- Internal identifiers `dcss`, `@rogue-archive/*`, `ROGUE_ARCHIVE_*` come from the borrowed shell; not shown
  to players.
- `.github/workflows/ci.yml` is upstream's; manual-only on purpose (it pings upstream's IRC).
