# CLAUDE.md

## Role
You implement the Dungeon Crawler Carl LitRPG game. ChatGPT owns all design and research. You only write code and produce playable changes.

## Commands
- Install: `cd web && pnpm install --frozen-lockfile`
- Dev / run: `cd web && pnpm preview` (after build; http://localhost:4173)
- Test: `cd web && pnpm test`
- Single test: `cd web && pnpm vitest run games/dcss/tests/state.test.ts`
- Build (Cloudflare): `cd web && pnpm build:dcss && pnpm build` → `web/apps/web/dist` (deployed by pushing a branch; workflow "Web build" publishes `site-<branch-slug>`)
- Lint / typecheck: `cd web && pnpm lint && pnpm typecheck`

## Hard Rules
- Progress = runnable code that changes the playable build. Documentation is never progress.
- Never rediscover or restate design/research. It already exists or will come from ChatGPT.
- Never rewrite standing instructions or create process files.
- Never choose easy/default design options when the design specifies otherwise.
- Do not claim done until the change is verifiable by running the commands above.

## Session Protocol
1. State the single active assignment in one sentence.
2. Work only on that assignment.
3. After code changes, run the relevant test/build command and report the real result.
4. Update only HANDOFF.md with what was implemented and the exact verification command.

## Forbidden
- Rediscovering research
- Treating docs or process as progress
- Easy-path optimization
- Self-rewriting instructions
