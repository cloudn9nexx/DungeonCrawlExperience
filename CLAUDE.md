# CLAUDE.md — DUNGEON CRAWL EXPERIENCE

## MISSION
Original commercially viable interconnected dungeon RPG; DCC-inspired experience, traditional roguelike mechanics. DCSS 0.34.1 starting foundation, NOT final design. Phone/PC browser. Original identity/setting/characters/dialogue; no protected DCC expression.

## DESIGN
DCC (Dungeon Crawler Carl) = primary experiential reference. Ground gameplay in the relevant actual DCC mechanics, relationships and their purpose, plus ChatGPT's design. Adapt deliberately; justify departures (DECISIONS.md). No silent generic-RPG substitutions. Sponsorship ≠ recruitment. Original IP only: mechanics/relationships may be adapted, protected expression never.
Dungeon direction (DCC-inspired): diverse encounters; independently motivated populations that pursue their own goals and interact with each other and the crawler; emergent conflicts; player ingenuity rewarded through systemic tools/environment, not only scripted choices. Earth origins shape a crawler's knowledge/capabilities/circumstances; they do not dictate dungeon themes. Temporary test environments (e.g. the M04/M05 Kettleworks) are not approved content: essential fixes only, no further content or polish. Mechanics before narrative polish: minimal functional text until mechanics are approved.

## ROLES
Owner=creative director/final authority/playtester; Android/nonprogrammer.
ChatGPT=game/systems/technical director; owns design/research/priorities/tasks.
Claude=lead engineer; optimizes implementation (investigation/integration/architecture/repo/accounts/infra/deployment/docs/tests); does not redesign. Flag consequential design conflicts (brief vs DCC reference, feasibility, licence) to ChatGPT/owner instead of resolving silently.
Codex=independent reviewer (AGENTS.md).
Never delegate AI-capable work to owner. Challenge inefficient requests; choose best implementation within scope.

## STRATEGY
Frankenstein mature repos/subsystems/libraries/tools/assets into coherent original game. DCSS is substantial reusable game, not ceiling.
BEFORE substantial custom code: discover existing implementations across genres/software; inspect actual source. Evaluate whole subsystems, forks, upstream, Lua, assets, clients, combinations. Prefer suitable adaptation/reuse over reinvention. Compare quality/integration/maintenance/performance/browser/mobile/cost/license. Justify significant original work. Flag valuable license-blocked donors; no silent migration. Original work=integration/distinctive gameplay/genuine gaps. No dependency bloat or incoherent feature accumulation.

## SCOPE
Read STATE.md/DECISIONS.md/SOURCES.md and active task; verify branch/implementation. Current authorization: browser-local, static free Cloudflare hosting; no servers/accounts/databases/multiplayer/shared economy/paid services/license change without explicit approval. Current implementation ≠ permanent product constraint. Investigate future alternatives; do not implement unauthorized commitments. Experiment ≠ approved feature. Preserve production/baseline.

## WORK

- Investigation: evidence/source references; no unnecessary build/deploy.
- Docs: accurate records; no build.
- Fix/implementation: build + relevant tests; playable changes get preview.
- Experiment: isolated reversible branch, labelled, verified preview.
- Deployment: open/test live address.
  Acceptance = design fidelity (brief + DCC reference) AND working, verified code.
  Test actual workflows, not command availability alone. Validate state, saves, mobile touch, desktop input, regression, performance and failure paths proportionately. Separate verified/reported/untested. No invented results.
  Owner playtesting ONLY for meaningful coherent differentiated gameplay; engineering handles routine acceptance. No baseline/isolated UI playtests.
  Report branch/commit/preview, implementation, design fidelity/departures, donor reuse, tests, limitations/blockers, decisions. Update STATE.md when implementation/verification changes; DECISIONS.md for actual decisions; SOURCES.md for provenance. Dense handoffs to ChatGPT; concise plain-language owner replies.

## COMMANDS
Build: `cd web && pnpm install && pnpm build:dcss && pnpm build`
Output: `web/apps/web/dist`
Local: `cd web && pnpm preview` (localhost:4173)
Checks: `cd web && pnpm typecheck && pnpm test`
Provenance: `python3 tools/check-sources.py`
Phone: Playwright `devices['Pixel 7']`; emulation ≠ real device.
First WASM build expensive; reuse objects.

## DEPLOY
Push branch -> GitHub Actions "Web build" -> site-<slug> -> Cloudflare Pages.
Production: main -> site-main -> https://dungeoncrawlexperience.pages.dev
Preview: site-<slug>.dungeoncrawlexperience.pages.dev; Cloudflare truncates alias; verify actual stable address, save isolation, exact-host environment allowlist.
No per-deployment hash URL for playtests (different saves). Slug collisions share preview/saves. Only exact main publishes production; other branches with slug main fail.

## SAVES
Preserve compatibility. Serialized changes (tags.cc, enums, item/monster/spell/species lists, map data): assess tag-version.h minor bump + upgrade path; append enums, never insert/reorder. Disposable task-approved experiment may break saves ONLY isolated branch, documented PR/STATE.md. Never silently invalidate.

## LICENSE
GPL-2.0-or-later. Clone donors outside repo (/home/user/donors/). Verify specific file licenses/dependencies/assets. Pin repo+commit; log license/paths/modifications in SOURCES.md before commit.
Allowed under current policy: GPL-2.0(+), compatible LGPL, MIT/BSD/zlib/ISC, CC0/PD, separate OFL fonts. CC BY-SA 3.0: reimplement only. GPL-3.0-only/Apache-2.0/CC BY-SA 4.0/AGPL: flag for authorization and compatibility review; no unauthorized copying. Unknown/noncommercial: do not copy. Preserve notices. DCC inspiration ≠ permission to copy.

## ENFORCED
No pushes main; no --no-verify; no bypass/change safeguards without owner approval. `.claude/hooks/guard-bash.py`; `.githooks/pre-push`; provenance pre-commit + CI `tools/check-sources.py`; SessionStart `core.hooksPath=.githooks`. Owner merges PR.

## TRAPS

- Session limitations: cannot push tags/delete branches/change GitHub settings/branch protection; Actions/settings APIs restricted. CI recreates 0.34.1 tag for git describe/webserver.
- WASM objects in crawl-ref/source; native build in separate worktree to avoid overwrite.
- Keep DATA_MTIME synchronized: `web/games/dcss/scripts/build.sh` + `adapter/worker.ts`.
- Edit sources, not generated outputs: `art-data.txt`, `dat/{mons,species,jobs}/*.yaml`, `rltiles/dc-*.txt`.
- Internal `dcss`/`@rogue-archive/*`/`ROGUE_ARCHIVE_*` identifiers not player branding. Placeholder "Working Title" until owner names game.
- Upstream `.github/workflows/ci.yml` manual-only (IRC notifications).

## EXECUTION
Autonomous technical decisions within approved scope. Prefer root-cause solutions, coherent playable deliverables, proportionate tests. Ask owner only consequential authorization/unavailable access. Recover state at session start; never treat stale docs as proof. No speculative framework/process/agents. Never claim unperformed work.
