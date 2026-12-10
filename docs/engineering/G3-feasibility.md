<!-- Recovered 2026-12-10 from the transcript of Claude session "G3 Engineering Feasibility"
(session_01RUBrZcqmU1RXbZkKoUhzd6). The original lived only in that session's scratch folder, now gone.
Text is the final version written there (including its one follow-up edit), otherwise unedited.
Paths/line numbers refer to the branches and commits it names. Where content-expansion.md (same date)
tested something directly, that report takes precedence. -->

# G3 — Engineering Feasibility Report: DCC-inspired crawler + galaxy residents

Investigation only. No repository changes, no pushes, no deploys, no builds published. Date 2026-12-10.
Author: Claude Code (lead engineer). Audience: ChatGPT (game director), Codex (reviewer), owner.

## 0. Exact revisions examined

| Name | Ref | Commit | Notes |
|---|---|---|---|
| Production / baseline | `main` = `setup/web-build` | `6d7af98af2bdc8fc4924e6ffa556ef67e2087fb0` | Unmodified DCSS 0.34.1 + browser shell |
| M03 candidate base | `claude/modern-rpg-interface-h3fkaq` | `d7e3f91f31db36cf2eac5e4e21357971305cf754` | main + E01 (`6493ea7`, `8dc88e6`, `8692a1c`) + M03 (`d60b2be`, `d7e3f91`) |
| M05 reference | `ccr-411e465e-esq4jg` | `0a42fceb56331c50fd99733d96e811627d521c82` | M03 + M04 (Kettleworks) + M05 (sponsorship, backgrounds, conduction) |
| M04 (context) | `ccr-c6879142-3sgpfa` | `4540f14e0ea4d6b6c1cd6f7397b5c69d71f7ea11` | ancestor of M05 |
| GL3 | github.com/GL3PBBG/GL3 | `ddf474e2250f24f0a119f6a6d51ad39dcadc8c70` (2026-09-22, single squashed commit) | cloned to `/home/user/donors/gl3` |
| Gangster Legends V2 (GL3's origin) | github.com/ChristopherDay/Gangster-Legends-V2 | `065269ac` (2024-05-05) | cloned to `/home/user/donors/Gangster-Legends-V2`; MIT |
| DCSS upstream base | tag 0.34.1 | `1eebc1a2892e1c89776a0d7a10691f8dac8d9796` | all DCSS line refs below are 0.34.1 (`crawl-ref/source/…` on `main`) |

Docs read: `CLAUDE.md`, `AGENTS.md`, `STATE.md`, `DECISIONS.md`, `SOURCES.md` on `main` and on M05 (M05 carries D13–D21 and
the owner's newer `CLAUDE.md`: DCC as primary reference, "Frankenstein" reuse strategy, D16/D19).

## 1. Summary (verdicts)

1. **Base: M03's interface on `main`, without E01; port selected M05 engine pieces, do not branch from M05.** M03's interface
   commit `d60b2be` cherry-picks onto `main` with only doc conflicts (STATE/DECISIONS); code applies cleanly and
   62/62 unit tests + typecheck pass on the result (§6). E01 forces a vault onto every D:3 (`PLACE: D:3`,
   `dat/des/experiments/e01_opportunity.des:19`) — contrary to "ordinary procedural variety" — so the M03 branch as-is
   is not a clean base. M05 adds ~8.1k lines over M03 (40 files), most of it Kettleworks/sponsor content the brief excludes.
2. **Deeds: feasible with native hooks, but M05's attribution must be rebased on DCSS's own reward rules.** Verified
   in a native build: M05's hook correctly credits player, charmed-ally and summoned-ally kills and excludes
   hostile summons and own allies; it **credits a helpless 1-HP paralysed ogre as "Giant killer" and opens the
   exceptional reward** (no genuine-threat test), and repetition is linear. DCSS already has a vetted eligibility
   model (`mons_gives_xp`, damage share, pet-kill rules, threat level) and a deed feed the browser already
   receives and discards (milestones).
3. **Reward entitlement + safe opening: DCSS's acquirement machinery is an almost exact fit.** Candidates are
   pre-rolled into `you.props[key]` (saved; no reroll on reload/cancel), offered in a native menu, created on
   choice, and an external chooser hook (`c_choose_acquirement`) already exists. Small C++ generalisation needed.
4. **GL3: reuse patterns and <1 kLOC of pure functions at most; do not adopt the framework.** It is a
   Postgres/Redis/Fastify server platform for a gangster PBBG; nothing transactional runs in a browser; no
   NPC/autonomous actors; stackable-only inventory; ledger is single-entry. Licence MIT but with an upstream
   attribution gap and MCCodes-derived residue. Relevant only as one candidate for the *future* connected server,
   which needs authorization.
5. **Hard limit:** a client-only game cannot make shared rewards or ownership trustworthy (save export/import
   duplicates anything; the client is authoritative). Real connectivity needs a server (authorization) and
   rewards that are either non-economic or server-validated.
6. **Smallest representative experiment** (§8): ordinary DCSS + M03 interface + 2 Earth backgrounds as native
   jobs + save-resident deed log + one pre-rolled System reward + a clearly labelled *local rehearsal* of audience
   influence over that reward + 3 seeded residents settled at checkpoints. No sponsors, offices, tokens, Kettleworks.

## 2. M03 vs M05 — reusable components

### 2.1 M03 (`d60b2be`, `d7e3f91`) — keep
| Component | Path | Reuse |
|---|---|---|
| Structured UI feed (spells, abilities, skills, items, equipped, floor) sent on change | `crawl-ref/source/tileweb.cc` (`_ra_write_ui`, `_ra_send_ui`, +313 lines) | Channel for deeds/reward/resident data to the browser; extend, don't duplicate |
| Command-mode control messages that run engine actions | `tileweb.cc` `ra_item`, `ra_skill` (`_ra_handle_item/_skill`); `describe.cc` `ra_item_actions` | Pattern for "open reward", "apply rehearsal result" |
| Native-DOM RPG layer (Bag/Here/Magic/Skills/Hero, tap-preview aiming) | `web/games/dcss/adapter/rpg.ts` (1294), `ui-data.ts` (259), `client-host/host.js` | Mobile interface; panels can host reward + galaxy feed |
| Browser tests | `tools/m03/{slice,desk,interrupt,explore}.cjs`, `web/games/dcss/tests/ui-data.test.ts` | Regression harness |
Save impact: none (presentation only, D15).

### 2.2 M05 — adapt selectively (port, don't merge)
| Component | Path (M05 @0a42fce) | Verdict |
|---|---|---|
| Kill hook | `mon-death.cc` (+4: `dce_monster_died` when `real_death && !silent`) → `dce.cc:610-642` → Lua `dce_on_kill` (`dat/dlua/dce.lua:344`) | **Adapt**: right hook point; replace ad-hoc criteria with DCSS eligibility (§3) |
| Lua→browser event channel | `dce.cc:386` `dce_event` → `tiles.send_message({"msg":"dce_event"})` | **Reuse** (generic, ~10 lines) |
| Browser→engine control messages | `tileweb.cc` `dce_act`, `dce_box` (command mode only) | **Reuse pattern** |
| Save-resident run state | `dgn.persist.dce` (saved by `dgn_save_data`, `tags.cc:1985`), `you.props` | **Reuse**; prefer `you.props` for player-scoped entitlement (`tags.cc:1996`) |
| Earth backgrounds | `ng-setup.cc` hook → `dce_give_background` (Wanderer emptied, Lua kit/skills/stats), title restored on load (`startup.cc`, because DCSS does not save `chr_class_name`) | **Replace** with native jobs (`dat/jobs/*.yaml`, §2.3); keep Lua only for circumstances/knowledge |
| Achievements, views, tokens, boxes, credits, bids, rival co-sponsors | `dce.lua:276-520`, `adapter/sponsor/*` | **Discard** (sponsor-first / artificial token economy excluded by brief). Keep the *idea* "achievement → item at feet" |
| Ledger idempotency | `adapter/sponsor/sponsor-state.ts:534 chargeBox`, `:557 reconcileBoxes` (per-sequence charge + refund of undelivered after rollback) | **Reuse pattern** for any out-of-save state |
| Conduction through water | `dce.cc dce_conduct`, hooks `beam.cc`, `spl-damage.cc` | Optional systemic mechanic; gated to "sponsored" games today; keep or drop is a design call |
| Kettleworks vault, stations, sponsor office (ink), "Back a crawler" entry (`launcher.ts:166`), D:1 override (`dungeon.cc` `dce_sponsored()`) | `dat/des/dce/`, `dce.lua` stations, `adapter/sponsor/hub.ts`, `.ink` | **Discard** (temporary test env; sponsor-first entry excluded) |
| Native test style + browser bots | `scripts/m05-sponsorship.lua`, `tools/m05/run.cjs`, `survival.cjs` | **Reuse** harness patterns |

### 2.3 Native DCSS mechanisms that remove custom code
| Need | DCSS 0.34.1 mechanism | Evidence |
|---|---|---|
| Earth backgrounds as real backgrounds | Jobs from YAML (name, stats, equipment, skills, category, `create_enum`) → `util/job-gen.py` → `job-data.h` | `dat/jobs/*.yaml` (27 files), `Makefile:1875`; docs `docs/develop/background_creation.md`. Fixes M05's "Human Wanderer" morgue/hiscore line and the title-restore hack |
| Kill eligibility (no summons, no no-reward spawns, no pacified/neutral, no friendly-on-friendly) | `mons_gives_xp(victim, agent)` | `mon-util.cc:673-684` |
| Contribution share (you + allies vs others) | `damage_friendly / damage_total` | `mon-death.cc:241-262` |
| Ally credit incl. charmed, marionette, confused-by-you | `_is_pet_kill` | `mon-death.cc:624-648` |
| Threat | `mons_threat_level(mon)` (trivial/easy/tough/nasty) | `mon-util.h:512` |
| Kill record by category | `you.kills.record_kill(&mons, killer, pet_kill)` (saved) | `mon-death.cc:3541` |
| Major-deed feed | `mark_milestone` (uniq, rune, orb, ghost, br.enter/exit, god.*, zig, abyss…) → `tiles.send_milestone` → message `{"msg":"milestone",…}` | `hiscores.cc:3156`, `tileweb.cc:785`; **already reaches our worker and is discarded** (`web/games/dcss/adapter/worker.ts:118-128`) |
| Deed log in save/morgue | Notes (`NOTE_DEFEAT_MONSTER`, `NOTE_ACQUIRE_ITEM`, `NOTE_FOUND_UNRAND`, …) | `notes.h:20-76` |
| Pre-rolled reward entitlement, safe opening | Acquirement: `_acquirement_item_def` copies a generated item into `you.props[KEY]` vector, real item destroyed; `AcquireMenu`; `_create_acquirement_item` creates the choice, returns unrand alternatives to circulation, notes it, erases key | `acquire.cc:1665-1682, 1727-1750, 1763-1788, 1510-1560, 1443` |
| External choice | `c_choose_acquirement` Lua hook returns an index | `acquire.cc:1773` |
| Expose candidates to Lua/UI | `items.acquirement_items(type)` | `l-item.cc` (~1630-1670) |
| Earned exceptional precedent | Okawaru weapon/armour gifts (4 pre-rolled choices), Coglin gizmo at XL14 (`COGLIN_GIZMO_KEY`) | `acquire.cc:1806-1900, 1979-2031` |
| Unique item ownership (per game) | Unrandarts tracked in `you.unique_items[]`, saved; appended unrands load as `UNIQ_NOT_EXISTS` | `tags.cc:2040, 5082-5091`; 142 unrands, cap 256 (`COMPILE_CHECK`) |
| Bounded NPC commerce (dungeon) | Shops: finite stock, gold prices, saved per level; shopping list | `shopping.cc` (not exercised here) |
| Deterministic IDs | `you.game_seed`, monster `mid` | `player.h:417` |

## 3. Contextual deeds — hook verification

### 3.1 Test (temporary, not committed)
Native console build of M05 `0a42fce` in a scratch worktree (`make -j4 WIZARD=y`, local `util/release_ver` only),
`./crawl -builddb`. Probe `scripts/g3-probe.lua` (Appendix A) wraps `dce_on_kill`, places monsters on an
ordinary generated D:2, and causes **real engine kills** (`monster_die` path): player lightning bolt
(`dce.test_bolt`), charmed goblin / friendly summoned wolf via `run_ai`. Seeds 1 and 3 (seed 2: no open 7×7
floor on that D:2 — harness limit). Identical results on both seeds:

| Case | Hook args | M05 credit | Correct per brief? |
|---|---|---|---|
| 1 Player bolt → hostile rat | by=you, att=hostile | +kill | yes |
| 2 Charmed goblin → hostile rat | by=ally, killer=goblin | +kill | yes (DCSS also treats charmed as pet) |
| 3 Friendly *summoned* wolf → hostile rat | by=ally, killer=wolf | +kill | yes (matches DCSS XP rule) |
| 4 Player → hostile summoned rat | summoned=true | none | yes (no summon farming) |
| 5 Player → own charmed goblin | att=friendly | none | yes |
| 6 Player → paralysed ogre at 1 HP | by=you, hd≥xl+4 | +kill, **"Giant killer", exceptional reward opened** | **no**: no genuine threat |
| 7 Twenty rats in sequence | — | +20 kills, +100 views, 3 tokens | linear; no diminishing returns |
| 8 Hostile orc → player's friendly rat | hook not called | — | **not exercised** (orc AI did not attack in script mode) |

Harness artefact (disclosed): the scripted player had HP 0/0 (no character creation), so M05's "Close call"
(`hp*4 <= mhp`, `dce.lua:391-394`) fired on the first kill; this also shows that criterion is HP-only.
Existing suite on the same build: `./crawl -script m05-sponsorship.lua 1 1` → 18/18 ok, "0 failures".

### 3.2 Findings
- **Hook point is right**: `monster_die` after `real_death` (excludes timeouts/resets/banishment).
- **Eligibility gaps by code reading (not probed):** M05 ignores `MF_NO_REWARD` (god-wrath spawns, cloud clones,
  etc.), `MF_WAS_NEUTRAL`, `MF_TESSERACT_SPAWN`, `MF_PACIFIED`, and `damage_friendly` share — all of which DCSS's
  `mons_gives_xp`/`_calc_player_experience` already handle. Fix: call the same predicates (expose a small helper)
  and pass `damage_friendly/damage_total` and `mons_threat_level` into the deed.
- **Genuine threat** needs context DCSS tracks but M05 does not use: threat level at first sighting, whether the
  monster was aware/not incapacitated during the fight, damage it dealt to the player/allies, player HP lost. All are
  available engine-side; a "deed" can be scored at death from per-monster props accumulated in `monster::hurt`/
  `ouch` (small hooks) or from existing `damage_total`.
- **Repeated events:** one-shot achievements are safe (`st.ach[id]`); per-kill value is linear. DCSS limits farming
  natively (summons/no-reward excluded; finite non-respawning population plus slow wandering spawns) — use XP-like
  scaling, not a flat count.
- **Save/reload:** deed state in `dgn.persist`/`you.props` is in the save, so it rolls back *together with* the game
  (consistent by construction; `tags.cc:1985,1996`). Not re-tested here (script mode cannot save/reload); M05
  reports a browser integrity test 8/8 (achievements identical after save+reload). Risk: anything written outside
  the save (localStorage ledgers, galaxy state) diverges on rollback because DCSS saves only on save/exit and level
  change (STATE M03 "3 turns rolled back"). M05's per-sequence reconcile handles it for boxes only.
- **Major deeds without engine code:** milestones already arrive as `msg:"milestone"` with xlog fields
  (type, milestone, place, turn) and are dropped in `worker.ts`. Routing them is a few lines of TS.

## 4. Earned reward entitlement and safe opening

Recommended mechanism (all native except a thin generalisation):
1. Trigger (engine): deed score crosses a threshold → generate K candidates with `_acquirement_item_def(class,
   agent)` into `you.props["sys_reward_items"]` (mirrors `make_acquirement_items`, `_make_okawaru_gifts`).
   Character-appropriate by construction (mutations, god hatred filtered); unrands handled.
2. Persistence: the vector is in the save → reload or cancel shows the **same** candidates (save-scum resistant,
   same property DCSS relies on for scrolls of acquirement).
3. Opening: `AcquireMenu(items, key)` (works in WebTiles/touch as a standard menu) or M03 panel + control message;
   engine validates the key exists and index range, then `_create_acquirement_item` (item to floor/inventory,
   `NOTE_ACQUIRE_ITEM`, key erased → exactly-once).
4. Exceptional equipment that changes later play: randarts from acquirement already do; bespoke items = new
   unrandarts appended in `art-data.txt` (per-game uniqueness free via `you.unique_items`).
Engineering cost: acquire.cc functions are `static`; expose one generic `make_reward_items(key, classes, n, agent)`
and `reward_menu(key)` (~80–150 LOC C++), plus an `agent` value for provenance (`ACQUIRE_KEY` prop,
`acquire.cc:1411`). Save impact: props only → no `tag-version.h` bump (Codex to confirm).
Not verified: acquirement menu on phone touch (standard DCSS menu; E01 found a DCSS menu page unreachable by touch
because Left/Right has no touch button — check).

## 5. GL3 @ ddf474e — evaluation
(Delegated source read + my spot checks; tests run in a scratch copy.)

**What it is:** Node 22/TypeScript/Fastify 5/PostgreSQL 16/Redis 7 (BullMQ, pub/sub)/WebSockets/React 18 PBBG
platform with a plugin SDK; profiles gl3/v2/mccodes/framework; gangster game content. 1,080 files.

| Subsystem | Implementation | Fit |
|---|---|---|
| Inventory | `player_items(player_id,item_id,qty)` PK (player,item) — **stackable counts only** (`apps/server/drizzle/0000_core_schema.sql:160-165`); equipment = slot columns | Poor for unique earned items; DCSS item model is richer |
| Shop | `packages/plugins/inventory/src/shop.ts buyFromShop`: location lock → stock check → `applyBalanceChange(-cost)` → `UPDATE … WHERE stock >= qty RETURNING`; finite admin stock, no restock, no sell-back | Pattern reusable (bounded stock, guarded decrement) |
| Other commerce | `bullets` owner-priced, admin price cap (`lever-cap.ts`), hourly lazy restock under advisory lock; `properties` unique ownership (`owner_player_id`), `theft` garage = only per-instance items | Patterns only; **no NPC sellers** |
| Combat | pure `combat/src/resolve.ts` (211) + DB route with Redis cooldown and ordered player locks | Irrelevant (DCSS combat) |
| Conditions | jail/hospital as `*_until` timestamps + `player_timers`; lazy release on read + batch sweeper (`game/sweep/sweeper.ts`); `health-settle.ts` (40, pure) lazy regen | **Lazy-settle pattern useful for residents** |
| Jobs | `packages/plugins/jobs` (776): ranks with pay/stat gains; `settleWages` lazily pays whole elapsed days, no cron | Pattern useful for resident jobs; code DB-bound |
| Ledger | `apps/server/src/economy/ledger.ts applyBalanceChange` (`:50-75`): `SELECT … FOR UPDATE`, reject negative, update balance, append journal row; sole write path; **not double-entry** (mint/burn without counter-account) | Single-write-path idea reusable; would want double-entry if economy matters |
| Events/bus | `bus/outbox.ts` transactional outbox (at-least-once, dedupe by event id/job id), Redis pub/sub, BullMQ (3 attempts); `plugin_job_runs` claim table (`plugins/ctx.ts:160`) for idempotent jobs | **Outbox + idempotency-key pattern directly relevant to save/galaxy consistency** |
| NPC/autonomous actors | **None.** `WorldHookDecl.kind:"npc"` is a static page link (`plugin-sdk/src/manifest.ts:158`) | Residents would be entirely new |
| Pure, portable code | `combat/resolve.ts`, `condition.ts`, `crimes/formula.ts` (safe formula evaluator, 301), `health-settle.ts`, `game/rng.ts` (sha256 counter RNG), `wealth-fee.ts`, `plugin-sdk/attributes.ts settlePool` — <1 kLOC, uses `node:crypto` | Portable with WebCrypto/JS hash; marginal value |

Browser-incompatible: `postgres`, `drizzle-orm` pg-core, `ioredis`, `bullmq`, `argon2` (native), `fastify`, `ws`
server, `@aws-sdk/client-s3`, `node:crypto` usage. Server has 118 transitive prod deps.

**Tests:** `npm ci` OK; `npm run typecheck` exit 0; `npm run test:nodb` → 133/133 files, 1405 passed, 1 skipped,
21.8 s (first run before typecheck failed 2 files on missing `plugin-sdk/dist`; CI order is typecheck first).
DB-backed tests (ledger, shop, jobs, jail/hospital status, outbox) **not run** (need Postgres/Redis).

**Licensing/provenance:** root MIT "© 2026 GL3PBBG"; no package-level licence fields, no per-file headers, no binary
assets. Ports GL V2 logic (e.g. `jail/breakout.ts` `95 - level*5` = V2 `jail.inc.php:44`; `bullets/restock.ts`
"Port of V2's restock()") but **does not carry V2's MIT notice (© 2014 Christopher Day)** → any copy of those
ports must carry both notices. `apps/migrate/test/fixtures/mccodes-schema.sql` states it was reconstructed from
MCCodes' (proprietary) source; `mccodes` profile/plugins (jobs, education, gym, temple, houses,
mccodes-attributes) mirror MCCodes mechanics/column names → **avoid as donors**. Deps drizzle-orm/uuidv7 are
Apache-2.0 (only matters if code is combined into our GPL-2.0+ work; a separate server process would be a
separate program — needs licence review before any decision).

**Selective reuse vs whole-framework adoption vs alternatives:**
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| A. Patterns only (outbox/idempotency key, single-write ledger, guarded stock decrement, lazy settle, seeded RNG) reimplemented in TS against IndexedDB | Zero deps, browser-native, fits current authorization | Some original code (~small) | **Recommended now** |
| B. Copy GL3 pure modules | MIT; tested | Gangster semantics; `node:crypto`; attribution gap; little value | Only if a specific formula is needed |
| C. Adopt GL3 framework as the galaxy | Mature server, 1.4k tests, migrations, auth | Requires server, Postgres, Redis, accounts (unauthorized); no NPC actors; stackable inventory; gangster-first; ops cost | Not now; one candidate for future server |
| D. Future connected layer on Cloudflare (Workers + Durable Objects/D1) | Same provider; per-object transactional actors; free tier | New code; unverified limits; still a server + accounts → authorization | Evaluate when connectivity is authorized |
| E. Other game-server frameworks (e.g. Nakama, Colyseus) | Purpose-built economies/realtime | Unverified here; licence/ops review needed | Evaluate with D |

## 6. Test results (this session)

| Check | Result |
|---|---|
| M05 `pnpm typecheck` / `pnpm test` | pass / 84/84 (11 files) |
| M03 `pnpm typecheck` / `pnpm test` | pass / 62/62 (10 files) |
| M03 `d60b2be`+`d7e3f91` cherry-picked onto `main` (local scratch worktree, discarded) | code applies cleanly; conflicts only in `STATE.md`, `DECISIONS.md`; typecheck pass, 62/62 |
| `python3 tools/check-sources.py` on M03 and M05 | "passed (3 donor repos, 32 logged paths)" — **partial**: rogue_archive and super-dungeon-crawl not available locally, skipped |
| Native M05 build (`make -j4 WIZARD=y`) + `-builddb` | success |
| `./crawl -script m05-sponsorship.lua 1 1` | 18/18 ok, 0 failures |
| `./crawl -script g3-probe.lua 1` and `3` | results in §3.1 (seed 2 harness failure: no open area) |
| GL3 `npm run typecheck`, `npm run test:nodb` | exit 0; 1405 passed, 1 skipped |
Not run: browser/Playwright, phone emulation, live previews, M04/E01 scripts, GL3 DB tests, save/reload in
native script mode, acquirement menu on touch.

## 7. Limitations and failure risks

| Area | Finding | Severity |
|---|---|---|
| Trust | Client-side WASM is authoritative; save export/import (shell feature) clones any item or entitlement. Fine single-player; **fatal for shared economy/ownership**. Connected rewards must be non-economic (influence, cosmetics, information) or server-validated (DCSS has no built-in replay verifier) | High (future) |
| Unique ownership | DCSS uniqueness is per game only; `item_def` has no stable UID (props can carry one). Galaxy-wide uniqueness needs a registry + server | High (future) |
| Two-store consistency | Save in IDBFS (`worker.ts:15,315`, autoPersist) vs galaxy state elsewhere: no cross-store transaction; DCSS rolls back to last save on tab close | Medium — mitigate: entitlement inside save; outbound events as an outbox in `you.props` with ids (`game_seed`+turn+seq), applied idempotently after persist; never let galaxy state grant dungeon items except via an engine-validated, saved entitlement |
| Bounded commerce | DCSS shops (dungeon, gold) are native and bounded; galaxy commerce must be new; GL3 offers patterns only | Low |
| Resource separation | Keep DCSS gold in-dungeon; galaxy currency outside; any exchange only at a checkpoint, capped, single write path, idempotent | Design + Low eng. |
| Residents | No donor provides autonomous NPC progression (GL3 none; DCSS none off-level). Must be original TS; keep lazy, seeded, checkpoint-settled to stay cheap on phones | Medium (new code) |
| Save compatibility | Props/persist only → no bump. New jobs append to job enum (saved `char_class`) — assess `tag-version.h`; unrands appended are handled (`tags.cc:5082-5091`) | Low–Medium |
| Mobile performance | DCSS wasm ~6.3 MB gzip (M04 record); TS residents settled per level change negligible; M03 `ui` data sent on change. Not measured on real devices | Low (unverified) |
| Maintenance | Engine hooks are few, guarded, upstream-mergeable; M05's 1.7 kLOC Lua content is the maintenance risk to avoid | — |
| Licensing | Nothing copied this session. GL3 MIT with V2 attribution gap; MCCodes residue; Apache deps. DCSS/our code GPL-2.0+ | Medium if GL3 code copied |
| Tooling | `check-sources.py` false positives in linked worktrees (D21, unchanged) | Low |
| Scope rule conflict | Brief requires eventual real connectivity; `CLAUDE.md` (both versions) forbids servers/accounts/multiplayer without approval | Needs authorization |

## 8. Recommended smallest representative experiment ("G3-X", experiment branch, own preview)

Base: `main` 6d7af98 + M03 code (`d60b2be`, `d7e3f91` cherry-picked; docs merged by hand). No E01, no M04/M05 content.
1. **Ordinary crawl:** unmodified DCSS generation and play; no arrival vault, no forced vaults, no sponsor entry.
2. **Earth backgrounds (2):** native jobs in `dat/jobs/` (stats, kit, skills), each with ≥1 gameplay effect via an
   existing mechanism (e.g. item knowledge as M05's nurse, an evoker, a skill/aptitude-like start) — specific effects
   chosen by ChatGPT. Correct morgue/hiscore names for free.
3. **Deeds (System, independent of sponsorship):** port M05's kill hook; eligibility = DCSS `mons_gives_xp` +
   damage share + threat/awareness context; plus native milestones routed in `worker.ts`. Deed log in `you.props`.
4. **One System reward:** on a deed threshold, K pre-rolled candidates in `you.props` via acquirement machinery;
   opened via native menu / M03 panel; exactly-once.
5. **Local rehearsal of fan influence:** browser panel titled e.g. "Audience (local rehearsal — simulated, not
   real players)": seeded simulated audience weights or picks one of the *already eligible* candidates; result sent
   by control message; engine accepts only an existing key/index; player still opens it. Disabled by default
   in the shipped build or clearly labelled everywhere it appears.
6. **Residents (3):** TS module, seeded RNG, lazily settled at level change/save: each chooses among a small set
   of opportunities (job, training, one bounded-stock item) by its own utility, progresses (level/skills), and posts
   decisions to a feed. Galaxy currency never enters the dungeon in this experiment (regulated interaction = none
   or one capped checkpoint exchange, ChatGPT's call).
7. **Integrity:** outbox in save; galaxy store applies events idempotently; test close-tab-without-save,
   reload, export/import.
Estimate (inferred): C++ 300–500 LOC (hook helper, reward generalisation, control message), Lua <200, TS
800–1,200 + tests; no new dependencies; no save-format bump unless job enum requires it.
Acceptance tests: native Lua (attribution matrix incl. allies, summons, MF_NO_REWARD, helpless targets,
repetition), unit tests (residents determinism, outbox idempotency, rehearsal labelling), Playwright phone +
desktop (reach reward, reload before/after opening, close tab unsaved, export/import, no page errors), M03
regressions. Owner playtest only after ChatGPT design review.

Explicitly **not** in scope: sponsors, offices, bids, boxes/tokens/credits, Kettleworks, real networking.

## 9. Technical feasibility vs gameplay quality
- **Technically feasible now (static, browser-only):** items 1–7 above; all hooks verified or code-located.
- **Feasible only with authorization:** real player connectivity, shared residents/economy, galaxy-wide unique
  ownership, server-side validation.
- **Unknown (gameplay quality, needs design + playtest):** whether deed thresholds feel earned, whether
  backgrounds feel distinct beyond kit, whether residents' choices are legible/interesting, whether rehearsal
  influence feels meaningful without real fans. Bots are not players.

## 10. Requires authorization
1. Any server/account/database/multiplayer work (connectivity) — owner.
2. Copying GL3 code (MIT, but V2 notice gap; avoid mccodes parts) or anything Apache-2.0/GPL-3.0/AGPL — owner + licence review.
3. Job-enum or other save-affecting change → `tag-version.h` assessment; any compat break — task approval.
4. Starting the G3-X experiment (branch + preview deploy) — ChatGPT task.
5. Fixing `check-sources.py` worktree false positives (safeguard) — owner.

## 11. Checks for independent Codex review
1. Revisions: confirm commits in §0 (`git rev-parse` of the four branch refs; GL3 at `ddf474e`).
2. E01 forcing: `e01_opportunity.des` has `PLACE: D:3`; confirm M03 branch contains it and `d60b2be` does not touch it
   (`git show --stat d60b2be`).
3. Cherry-pick claim: on a scratch worktree at `6d7af98`, `git cherry-pick -n d60b2be d7e3f91` → conflicts only in
   STATE/DECISIONS; `cd web && pnpm install && pnpm typecheck && pnpm test` → 62 pass.
4. Attribution: build M05 natively, run Appendix A probe; confirm cases 1–7, and that case 6 opens
   `st.exceptional`. Check `dce_monster_died` (`dce.cc:610`) vs `mons_gives_xp` (`mon-util.cc:673`): which flags
   M05 misses (MF_NO_REWARD, MF_WAS_NEUTRAL, MF_TESSERACT_SPAWN, MF_PACIFIED).
5. Milestones: verify `tiles.send_milestone` fires in the WASM build (`USE_TILE_WEB`) and `worker.ts` drops it.
6. Acquirement persistence: confirm `you.props[ACQUIRE_ITEMS_KEY]` survives save/reload and cancel (read
   `acquire.cc:1763-1788`; ideally a browser test with a scroll of acquirement).
7. Save impact: confirm props-only storage needs no `tag-version.h` bump; assess appended job enum.
8. GL3: confirm stackable PK (`0000_core_schema.sql:160-165`), single-entry ledger (`ledger.ts:50-75`), absence of
   autonomous actors, V2 notice absence (`grep -ri "Christopher Day"`), MCCodes provenance note in
   `apps/migrate/test/fixtures/mccodes-schema.sql`.
9. Trust claim: confirm save export/import in the shell allows duplicating a save (hence entitlements).
10. Ensure no repository changes were made by this investigation (`git status`, `git log` unchanged on all branches).

## Appendix A — probe script (scratch only, not committed)
Path in scratch worktree: `crawl-ref/source/scripts/g3-probe.lua` on M05 `0a42fce`. Run `./crawl -script g3-probe.lua <seed>`.
Recovered copy: `docs/engineering/g3-probe.lua` (not run in this repository).
