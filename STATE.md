# STATE

_Last updated: 2026-12-09 (Milestone 05 + playtest-readiness pass — own preview, engineering-verified, awaiting ChatGPT design review before owner playtest; Kettleworks = temporary test environment; M04, M03, E01 unchanged on their branches)_

## Implementation
- Unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs only in the player's browser
  (game's own WebTiles client + phone touch shell adapted from Rogue Archive). No servers, databases,
  accounts. Saves live in the browser per address, with export/import. Player-visible name: "Working Title".
- Repo: https://github.com/cloudn9nexx/DungeonCrawlExperience. Default branch `main` (protected: pull request
  required, 1 approval, no force-push, no deletion; admins not enforced). `main` = `setup/web-build` = 6d7af98.
- Build: GitHub Actions "Web build" on every push → deploy branch `site-<slug>` (`main` → `site-main`).
  Successful runs: 48172057875, 48174950488, 48200502115 (setup/web-build), 48207026134 (`main`, ~7 min:
  game compile, unit tests, type check, provenance check, publish).
- Hosting: Cloudflare Pages free, project `dungeoncrawlexperience`, Git-connected, no build step.
  - Production: https://dungeoncrawlexperience.pages.dev ← `site-main` 2211488 (built from `main` 6d7af98),
    Cloudflare deployment 3c5d3e92.
  - Preview (stable per branch): `https://site-<slug>.dungeoncrawlexperience.pages.dev`, e.g.
    https://site-setup-web-build.dungeoncrawlexperience.pages.dev
  - One-off per-build addresses (`<hash>.dungeoncrawlexperience.pages.dev`) start with empty saves; not for
    playtesting.
- Sessions reach the site through personal cloud environment `dungeoncrawlexperience` (exact-host allowlist;
  add each new preview host before testing it).

## Verified on production (Playwright Chromium; "phone" = Pixel 7 emulation with touch, "desktop" = 1366×850)
| Check | Phone | Desktop |
|---|---|---|
| Start screen loads (cold) | 4 s | 4 s |
| Character creation | PASS (taps) | PASS (clicks) |
| Movement, turns pass | PASS | PASS |
| Inventory opens, lists kit | PASS | PASS |
| Equipment: unwield + re-wield weapon | PASS | PASS |
| Save (Shift+S), page reload, resume at same turn/HP/depth | PASS | PASS |
| Auto-explore | PASS | PASS |
| Combat (auto-fight and direct attacks) | PASS | PASS |
| Stairs: Dungeon:1 → Dungeon:2 | PASS | PASS |
| Game over (abandon character, Ctrl+Q) → start screen → new game | PASS | PASS |
| Page errors | none | none |

Start screen on production reports version 0.34.1-8-g6d7af98af2 (= `main` 6d7af98).
Death in combat → start screen → new game: PASS on desktop on an earlier preview build (same game code). On
production, scripted characters survived every 22-minute run (Dungeon:3 at most); death by combat there is
not yet observed. Game over by abandoning the character uses the same end-of-game screens and passes.

Save isolation (one persistent browser profile): a save on production is listed there and not on the preview
address; a save on the preview address is listed there and not on production; a preview save stays listed
after the browser is closed and reopened and after a new build is published to that address; a build's
one-off hash address lists none of them.

## Not verified / limitations
- Real Android phones; iPhone/Safari (no evidence either way); Firefox; offline mode after first load.
- Combat/stairs were tested by scripted auto-explore, auto-fight and travel, not by hand-steered play.
- Previews whose branch names produce the same slug share one address and its saves.
- Merging: the owner is the only GitHub account and cannot approve their own pull request, so merges use
  GitHub's "bypass rules" tick box (allowed because admins are not enforced).
- Cloudflare lists an idle "queued" entry when a source branch changes; it never builds. Harmless; cleared
  by Claude when seen.
- Claude sessions cannot delete branches, push tags or change GitHub settings (proxy refuses).

## Milestone 05 — integrated gameplay correction (EXPERIMENT branch, not in production)
- Branch `ccr-411e465e-esq4jg` from M04 `4540f14` (M04 kept on `ccr-c6879142-3sgpfa`; not merged).
  Preview: https://site-ccr-411e465e-esq4jg.dungeoncrawlexperience.pages.dev/ (own saves and ledger).
  Decisions: D20. Donors/research: SOURCES.md "Milestone 05 research" (nothing copied; SPD GPL-3.0 flagged,
  idea only). No save-format change (state in `dgn.persist`, `you.props`); ledger `dce.sponsor.v1` → version 2
  (M04 ledgers migrate: credits, regard, memorial).
- Flow: start screen → "Back a crawler" → sponsor's office: ledger, news, roster of three Earth-origin crawlers
  already in the dungeon (record, views, circumstances, rival bid) → bid for a slot (below/standard/above +
  opening gift + optional vague note) → lose to a higher rival bid or win (rival becomes co-sponsor) → "Take
  control" creates a Human with the crawler's trade (Wanderer job emptied) → Kettleworks → deeds earn views →
  box tokens → in-run sponsor desk sells boxes (price set by the bid) → leaving the Works settles the chapter;
  death / abandon / leaving the dungeon settle the run → "Let a week pass" moves the roster on.
- Engine: `dce.cc` conduction (8-way flood over connected water, ≤5 cells, ≤40 cells, falloff, DCSS electricity
  resistance; flying immune; kills credited to the zapper; a beam's own target takes only the beam), device
  reactions (junction box under the archive lock shorts when wet or shocked; arc rig charges), deed hooks
  (`mon-death.cc` → `dce_on_kill`), background setup (`ng-setup.cc`), title restore on load (`startup.cc`),
  sponsor box control message (`tileweb.cc`); hooks in `beam.cc` (any electric beam crossing water) and
  `spl-damage.cc` (lightning rod arcs: water and devices). All inert in plain games.
- Lua `dce.lua`: three backgrounds with knowledge-gated console options, circumstances, views/tokens,
  achievements (ordinary and exceptional), offers that depend on deeds, rival co-sponsor boxes, uplink "ask",
  blame/credit attribution, telegraphed reactor bursts.
- Tests: `tools/m05/run.cjs` (spark/flood/death) replaces `tools/m04/run.cjs` on this branch (the M04 office
  flow it drives no longer exists here); native `scripts/m05-sponsorship.lua`.

### M05 verification
Native (separate worktree build, same source): `./crawl -script m05-sponsorship.lua 1 3` (backgrounds + kits +
circumstances, phial present across 40 seeds despite DCSS item sets, conduction incl. falloff/rElec/flying/
skip of the beam's own target, junction short by water and by rod, deeds/views/tokens, boxes incl. water box,
telegraphed bursts, settlement payload, plain games inert): **0 failures**; `m04-kettleworks.lua 1 3`: 0 failures;
`e01-gen.lua 1 5`: failures=0.
Unit: `pnpm typecheck && pnpm test && pnpm lint` — 83/83 (sponsor ledger v2: roster, M04 migration, auction
lose/win, refusals, box price by bid, env handoff, contrasting outcomes, notes/agency, blame, co-sponsor,
chapter→final settlement, bailed-out → out, memorial, drift incl. no reused names, ink). `check-sources` passes.

Browser (local production build of this branch, Playwright Chromium; `tools/m05/run.cjs`, fresh profile per
run; the bot walks by the vault map, rests, fights adjacent monsters (Fight / Tab), dodges warned cells):
| Path | Checks | Result |
|---|---|---|
| spark — desktop keys/clicks: lose Amara to a higher rival bid (no credits spent); win Rosa above the rival (rival co-sponsors); Human Electrician + rod; **rod arcs into the junction box → archive lock shorts open** (emergent, no console); deeds → views 120→195 + box token; desk water box at the above-bid price 45→34 cr, delivered and picked up; save → reload (title + state kept); prime core; cross the unstable Works (6–9 telegraphs seen, bot stepped away 4–6×, 5–6 HP lost all causes); leave by the Downshaft → chapter settles, crawler stays in play; abandon → "gave up", final settlement once; week passes → rival-signed nurse open again | 15 | 3 runs: 15/15, 15/15; 1 run died right after priming (11/12; cause not captured — the death-cause log was added after it) |
| flood — phone (Pixel 7), touch only: win the plumber above the rival (note "Quiet the heart"); Human Plumber + mace + phial; **phial floods the trench at the junction box → lock shorts open**; leave the reactor alone; climb out by the arrival stairs → run settles as "left the dungeon" (M04 bailed-out defect fixed), note reported unanswered ("had their own ideas"); 0 keyboard fallbacks | 7 | 2 runs: 1 died to a hobgoblin on the way back (bot did not fight back then; fight rule added), then 7/7 |
| death — desktop: nurse slot won after waiting weeks for a winnable rival bid; Human ER Nurse + curing/heal kit; dies in the Works → slot closes, memorial left, roster replaces her with a new name (Wen), desk news reports it | 6 | 6/6 |
| M03 regressions (`slice`, `desk`, `interrupt`) | 34 | 18/18, 11/11, 5/5 |
**Live preview** (https://site-ccr-411e465e-esq4jg.dungeoncrawlexperience.pages.dev/, CI "Web build" run
48381478061 success, manifest tag `0.34.1-30-g76a862a6c3`; production still serves main `6d7af98`, unchanged):
spark (desktop) 15/15 (6 telegraphs, stepped away 3×, 19 HP lost all causes); death 6/6 (memorial Amara,
replacement Wen); flood (phone, touch only) 3 runs: 1 test-bot stall (kept pressing Fight below DCSS's
half-HP auto-fight limit; bot fixed — later commits change only tests/records), then 7/7 and 7/7 with 0 key
fallbacks.
Earlier in the session (same scenarios, before the last fixes): the pump back-flow short passed by touch twice;
spark passed 15/15 once; death 6/6 once (then the dead nurse's replacement reused her name → fixed).

### M05 playtest-readiness pass (D21) — local build verification
Changes: dry catwalk to the pump console; iron imp removed from the random pool and 2 eels → 1 (both far out of
D:1 depth); station consoles open only from a tap on a small chip (✕ / any choice / walking away closes them),
objective + desk button share one top strip, height-capped panels, one toast at a time on phones; machinery
uses DCSS's own dynamo/circuit/conduit/cage tiles (Heartstone tile changes when primed/attuned/vented);
conducted water shows sparks on every energized cell; reactor warnings mark every cell of the coming burst and
the burst hits exactly those cells (sparks now jolt 2d6 electric); sponsor boxes carry a sequence number so a
game resumed from an older save refunds undelivered boxes and never double-charges. **Correction:** the
earlier record said a burst covered 6–14 cells; it placed 3 cloud cells for 6–14 turns, and spark bursts were
harmless on dry floor.
- Native: `m05-sponsorship.lua 1 3` 0 failures (new: catwalk dry access + arc from the catwalk hits only the
  water; exact-cell warning, a rat on a spark cell takes damage); `m04-kettleworks.lua 1 3` 0 failures;
  `e01-gen.lua 1 5` failures=0. Unit 84/84 (new: box charged once per sequence; refund of undelivered boxes);
  typecheck, lint, check-sources pass.
- Browser, local build (`tools/m05/run.cjs`): spark (desktop) 15/15; flood (phone, touch only, opens the console
  through the chip) 7/7, 0 key fallbacks; death 8/8 (new check: the office reports the captive's fate exactly
  as the game recorded it); **nurse** (new) 6/6 ×3 — sedate the ogre, free Nell, climb out alive, note "cells"
  answered; **integrity** (new) 8/8 — achievements/views/deeds/box tokens identical after save+reload; buy a
  box, close the tab without saving → game resumes before the purchase, ledger refunds it (122→88→122 cr);
  buy again + save/reload → exactly one phial, one charge.
- M03 regressions (local build): `slice` 18/18, `desk` 11/11, `interrupt` 5/5.
- **Live preview** (CI "Web build" run 48405043595 success; runtime manifest `0.34.1-33-g79da3cc6c7`;
  production still `0.34.1-8-g6d7af98af2` = main 6d7af98, unchanged): spark (desktop) 15/15; flood (phone,
  touch only, chip-opened console) 7/7, 0 key fallbacks; nurse 6/6; integrity 8/8; death 8/8.
- Docs-only PR #1 to `main` (`claude/directives-1796849260`, CLAUDE.md + AGENTS.md only; CI success) awaits the
  owner's merge.
- Survival study (`tools/m05/survival.cjs`, novice bot: autoexplore, fight adjacent, potion < 35 %, rest,
  back off when hurt; fixed seeds 201–205, Playwright, fresh profile each):
  | Config | Before fix | After fix |
  |---|---|---|
  | Plain DCSS D:1 Human Fighter (control) | 2/2 finished runs survived the floor (seeds 201, 203); seeds 202, 204 alive at turn ~350 when interrupted (harness) | — |
  | Plain DCSS D:1 Human Wanderer (control) | 1/3 survived (2 jackal deaths) | — |
  | Sponsored Electrician / Plumber / Nurse in the Kettleworks | 5/5 died, turns 19–180, 0–3 kills (iron imp ×2, eel ×1, 2 unattributed) | 15/15 died, turns 21–487 (median ~300), 0–7 kills, 5 reached XL2 |
  After-fix killers: Lamplighter crew camp (2 cutters + Orrin Lisk, hostile unless the crawler has crew
  friendship or the Lamplighters sponsor) ≈ 8; the remaining electric eel ≈ 5 (Electrical Bolt 3d(3+pow/12),
  to-hit 35, can swim up the deep channel to see the catwalk) — mostly nurse runs; jackal 1; endoplasm 1.
  (Kill counts come from the sponsored run state, so controls show 0.) Interpretation: removing the out-of-depth monsters roughly doubled survival time, but a novice who autoexplores
  into the crew camp or the eel gallery still dies. Both threats are visible and avoidable (planned-route bots
  survive: spark, flood, nurse above); the bot over-engages. Whether the Works should stay this hard for an
  XL1 crawler is a design decision → ChatGPT (see handoff).

### M05 findings / not verified (for ChatGPT review)
- Difficulty: see survival study above (crew camp hostility by default; one Lair-depth eel).
- Crawler agency is expressed only through notes and attribution (D20).
- Morgue / high-score lines still say "Human Wanderer" (the job slot is emptied, not a new job); the in-game
  title and the office use the trade.
- Achievement and box items land on the crawler's tile with other loot (pickup works; can pile up).
- `tools/check-sources.py` gives false "identical to a donor file" errors when committing from a linked git
  worktree (D21); safeguard not changed.
- Not verified: real Android device (emulation only); iOS; arc-breaker kill of crew through the pool by hand.

## Milestone 04 — sponsor–crawler adventure "the Kettleworks" (EXPERIMENT branch, not in production)
- Branch `ccr-c6879142-3sgpfa` (from M03 `claude/modern-rpg-interface-h3fkaq`; contains M03 and E01 unchanged;
  not merged). Preview: https://site-ccr-c6879142-3sgpfa.dungeoncrawlexperience.pages.dev/
  (verified at build `0.34.1-27-gbb0707fc51`; later commits on the branch are records only).
- Approach: DECISIONS D17 (architecture), D18 (ink + ZzFX), D19 (DCC design reference). Donors/research:
  SOURCES.md "Milestone 04 research". No save-format change (state in `dgn.persist`, already saved).
- Flow: start screen → "Back a crawler" → sponsor's office (ink story: news of the last run, ledger, choice
  of patron → crawler → aid) → "Send X down" creates the character (species/background/weapon set, no
  creation screens) → D:1 is the Kettleworks (only for sponsored games; plain "New character" games keep an
  ordinary D:1) → stations used from a console card (tap/click) when standing next to them → leaving by the
  Downshaft, death or abandoning settles the run → the office shows the outcome and the next visit changes.
- Content: `dat/des/dce/kettleworks.des` (72×44 encompass vault; layout from `tools/m04/kettleworks-map.py`,
  connectivity-checked), `dat/dlua/dce.lua` (state, 11 stations, sight texts, unstable-reactor hazards),
  `dce.cc/h` (Lua helpers + browser bridge), hooks in `dlua.cc`, `startup.cc`, `tileweb.cc`, `dungeon.cc`,
  `Makefile.obj`. Shell: `web/games/dcss/adapter/sponsor/` (office `hub.ts`, in-run layer `run-layer.ts`,
  ledger `sponsor-state.ts`, story `sponsor.ink` → `.ink.json`, sounds `sfx.ts`), wiring in `index.ts`,
  `launcher.ts`, `worker.ts`, `protocol.ts`, `ui-data.ts`.
- What sponsor choices change in the dungeon: patron (crew hostile/peaceful at start; lift destinations and
  payment; objective text), crawler (Mountain Dwarf Fighter / Human Air Elementalist / Kobold Brigand; Marrow
  reads console labels; Pell can pick the archive; supply-drop contents), aid (schematics = full map +
  labels; supply drop on the pad, loud; escort NPC; Board warrant opens the archive quietly, offered only at
  Board standing ≥ 2). Ledger feedback into later runs: debt/credits, standing −3..3 with three patrons
  (patrons at ≤ −2 refuse you; Lamplighter crew starts hostile/friendly at ≤ −2/≥ 2), fallen crawler's cache
  in the next run, office news of the last run.
- Dungeon interactions: freight lift (deliver Heartstone to Board or Lamplighters), pressure console (steam
  on either manifold), pump console (drain gallery and open a sunken route / electrify all water), containment
  console (open cells, purge with gas, free the captive), arc rig (brand weapon / plate armour, needs power),
  archive lock (warrant, badge, pick, or force with shock + noise), instruction archive (one manual; shutdown
  log), broker (ask, promise the Heartstone, hire a crew member, loot strongbox if crew dead), Heartstone
  (prime → lift; bond: mutations + contamination + XP; vent: power off, archive opens, grates drop unless the
  log was read), uplink (aid, report). Caged specimens are passive until released (DCSS treats monsters
  behind grates as in view, which stopped travel), then hostile to everyone.

### M04 verification
Native (separate worktree build, same source): `./crawl -script m04-kettleworks.lua 1 3` — 9 sponsored set-ups
(3 seeds × Board/Lamplighters/Quay) generate the vault with all stations, water, grates, seals, crew attitude,
escort, memorial, passive specimens; run aid, boiler, drain, archive, manual, log, captive and each ending;
check the text the engine sends to the browser; per seed also betrayal (promise, then send to the Board →
crew hostile), bonding (regeneration + electricity resistance) and purge (gas in the cells); plus 3 plain
games keep an ordinary D:1: **0 failures**.
A real native new game with the sponsor file lands in the Kettleworks and removes the file.

Browser (local production build of this branch, Playwright Chromium; desktop 1366×850 keys/clicks; phone =
Pixel 7 emulation, taps for office, consoles and menus, keys for walking; `tools/m04/run.cjs`, one browser
profile carried through all runs in this order):
| Run | Checks | Result |
|---|---|---|
| Board / Marrow / schematics (desktop) | crawler created without prompts; Kettleworks + Board contract; uplink map (1 turn); walk to reactor, prime; save → reload → continue (state kept); lift → Board; Downshaft → D:2 settles: debt 300→50, Board 0→2, ledger toast | 8/8 PASS |
| Lamplighters / Ysolde / beacon (phone) | Board standing from run 1 unlocks the warrant aid; Human Air Elementalist; crew peaceful; supply drop (1 turn); vent without log: power off, archive opens, grates drop; abandon via dock → office outcome ("gave up the writ", till +40, Board −1, Quay +2) | 7/7 PASS |
| Quay / Pell / escort (phone) | escort present; crawler stands in the gallery and throws the arc breaker until dead → office: burial levy, Quay −1, memorial = Pell, news "Pell died in the dark" | 4/4 PASS |
| Next crawler (desktop) | office news of Pell's death; fallen crawler's cache present and taken (1 turn) | 2/2 PASS |
| Plain game (desktop) | "New character" starts DCSS character creation (no sponsor layer) | PASS |
| Page errors | all runs | none |
Regression on the same build: M03 `slice.cjs` 18/18, `desk.cjs` 11/11, `interrupt.cjs` 5/5; E01
`e01-gen.lua 1 5` native (vault on D:3 in all 5 seeds); `pnpm typecheck`, `pnpm test` 73/73 (11 new
sponsor tests: ledger, settlement, env text, ink story compiled and playable), `pnpm lint`,
`python3 tools/check-sources.py` pass.
Size: adapter chunk 236 KB (66 KB gzip, includes inkjs runtime and ZzFX); game data and wasm sizes
essentially unchanged (5.9 MB + 6.3 MB gzip).
Live preview (https://site-ccr-c6879142-3sgpfa.dungeoncrawlexperience.pages.dev/, build
`0.34.1-27-gbb0707fc51`, CI "Web build" run 48346588000 success; same four runs, one fresh profile, same order):
board desktop 8/8, Lamplighters phone 7/7 (this time with Board standing 2 from run 1, so the warrant aid was
really offered), death phone 4/4, next crawler desktop 2/2; no page errors. Production
(https://dungeoncrawlexperience.pages.dev/, `0.34.1-8-g6d7af98af2`) checked unchanged: no sponsor entry.
Saves are separate by address (browser storage is per site), so preview runs do not appear in production.
Earlier live attempts that failed were test-bot faults, fixed in `tools/m04/run.cjs`: lowercase answer to the
steam prompt (DCSS wants Y/N), waiting inside steam (bot died; see balance finding), and walking into a
peaceful crew member in a corridor (now routes around).

### M04 not verified / limits
- Browser runs did not exercise: pressure console, archive (warrant/badge/pick/force), rig, manuals, broker
  promise/hire/loot, purge, captive release, bonding with the Heartstone, Lamplighter delivery by lift, the
  betrayal path (promise then send to Board). These are covered by the native script only (bonding's experience
  gain is applied by DCSS on the next turn and is not checked there).
- Walking in browser tests uses keys (phone too); touch walking was verified in M03, not repeated here.
- Real phones, Safari/Firefox; balance (e.g. how often a crawler dies before the reactor) not assessed.
- Balance finding (not changed): once the reactor is primed, a steam or sparks burst lands within 5 cells of
  the crawler on 1 turn in 5 and can cover them. On the live preview an XL1 Mountain Dwarf test bot died in
  steam on the way back to the lift (the bot waited inside the cloud; a player would step out). Whether this
  is too harsh is a design call.
- Sounds (ZzFX) not heard in tests (headless); sound toggle stored, default on.
- Ledger is per browser and per address, like saves; clearing site data resets it.

### M04 design discrepancies (for ChatGPT review; CLAUDE.md DESIGN, D19 — gameplay not changed)
Built to the M04 brief before DCC was made the primary reference. Against DCC's sponsorship as the reference:
1. Recruitment, not sponsorship: three crawlers "answer your notice" and the player picks one; in DCC sponsors
   choose crawlers already in the dungeon, drawn by their performance and popularity.
2. No audience: no viewers/followers/popularity; nothing the crawler does is "watched" or changes what a
   sponsor will give.
3. Support is a one-time pre-run package (schematics, crate, escort, warrant), not sponsor boxes or messages
   sent during the run in response to events.
4. Patrons are quest-givers paying for a delivery (Heartstone contract), with standing as faction reputation;
   DCC sponsors are backers with their own agendas and demands on the crawler.
5. The player-sponsor is a local pawnbroker in debt (original framing); it is not a DCC-style entity.
6. No achievements/loot-box reward layer from the dungeon itself.
Reusable whatever the redesign: the engine bridge (stations, `dce_act`, `ui.dce`, `dce_event` feed/effects,
file handoff at character creation, `dgn.persist` state), the Kettleworks map and mechanisms, the run layer
(console card, feed, objective), the ledger/settlement pattern and the ink office.

## Milestone 03 — modern RPG interface (EXPERIMENT branch, not in production)
- Branch `claude/modern-rpg-interface-h3fkaq` (contains E01 unchanged; not merged). Preview: https://site-claude-modern-rpg-inter.dungeoncrawlexperience.pages.dev
  (own saves; Cloudflare cuts branch aliases to 28 characters) = build of d60b2be. Approach and rationale: DECISIONS D15. Donors: SOURCES.md.
- Engine (presentation only, nothing saved): `tileweb.cc` `ui` data in the `player` message + control
  messages `ra_item`, `ra_skill`; `describe.cc` `ra_item_actions`/`ra_item_action`. Client host: tile images
  for the layer, tap policy (preview then confirm while aiming/looking; tap on yourself opens "Here"), upstream
  action panel hidden. Adapter: `rpg.ts`, `ui-data.ts`; dock shows "Pick up (n)" when items lie underfoot.
  Shell: sideways layout also re-checked on resize.
- Revert: drop the branch (no save-format change).

### M03 on the live preview (build d60b2be): `slice.cjs` portrait 18/18, landscape 18/18; `desk.cjs` 11/11;
`interrupt.cjs` 5/5; no page errors. Production not touched (nothing pushed to `main`).

### M03 verification (local build of this branch, Playwright Chromium; phone = Pixel 7 emulation, taps only)
| Check | Portrait 412×915 | Landscape 915×412 | Desktop 1366×850 |
|---|---|---|---|
| Skills: training Off/Train/Focus, target set, auto/manual switch, no turn | PASS | PASS | panel opens/closes |
| Bag: item card, Details, take off, drop 2 items | PASS | PASS | card + Details PASS |
| Ground items visible (Here badge, dock "Pick up (n)"), selective pickup (1 of 2), pickup via dock | PASS | PASS | — |
| Spell quick slot → aim; one tap previews (no turn; engine holds the MP while aiming); Cancel refunds | PASS | PASS | click + Escape PASS |
| Second tap/click on the same cell casts | PASS | PASS | PASS |
| Look: tap previews and stays in look mode, no turn | PASS | PASS | — |
| Save from menu, reload, continue (turn, items, skill target kept) | PASS | PASS | — |
| Keyboard play unchanged (i, Escape, movement); Escape closes panels | — | — | PASS |
| Page errors | none | none | none |
- Scripts: `tools/m03/slice.cjs` (18 checks), `desk.cjs` (11), `interrupt.cjs` (5), `explore.cjs`; unit tests
  `web/games/dcss/tests/ui-data.test.ts`; `pnpm typecheck`, `pnpm test` (62), `pnpm lint`, check-sources pass.
- Interruption: page reloaded with a panel open, no save → character continues from its last save point
  (DCSS saves on level change and `S`; 3 turns rolled back, as before M03); panel state rebuilt, Bag correct.
- Gnoll (cannot choose training): training controls hidden with an explanation; engine ignores `ra_skill`.
- E01 on this build: seed 3, `M3-b`, MiBe, bot → D:3, jackal pack then killed by the ogre: same as the M02
  seed-3 run (theme/guard predicted natively). E01 files unchanged.

### M03 not verified / limits
- Real phones, Safari/Firefox. Performance of the `ui` data on low-end phones (sent only on change).
- Old dock still shown beside the new bar (Look, Explore, stairs, More…); consolidating it is next.
- Details/Full-screen buttons open DCSS's own screens (fallback); comparison of two items is DCSS's text only.
- No new animation or sound. Panels open only at the main command prompt.
- Unsaved turns are lost if the page is dropped (DCSS save points; unchanged).

## Experiment E01 "Opportunity under pressure" (Milestone 02) — EXPERIMENT, not in production
- Branch `ccr-79aa7364-hjhxsj` (session-assigned name; not merged; do not merge before design review).
  Preview with its own saves: https://site-ccr-79aa7364-hjhxsj.dungeoncrawlexperience.pages.dev (rebuilt on
  every push to the branch; tests above ran on the build of 6493ea7, version 0.34.1-11-g6493ea73df; later
  pushes changed only docs and test tools). Production untouched.
- Content only, no engine code: `crawl-ref/source/dat/des/experiments/e01_opportunity.des` (one DCSS vault,
  `PLACE: D:3` so it is on every D:3) and `crawl-ref/source/scripts/e01-gen.lua` (generation check). Revert =
  delete both. Save format unchanged (new map only; no `tag-version.h` bump needed); experiment saves live only
  on the preview address.
- Layout: entrance room → guarded hall (pillars, clear-wall windows onto the side passage) → back room (gold +
  one good item + slot P); entrance room → 1-wide side passage (optional trap) → lone guard's chamber →
  dead-end alcove (slot Q). Resource = one XP-recharging evoker (phial of floods, lightning rod, tin of
  tremorstones, phantom mirror, box of beasts, sack of spiders, condenser vane, Gell's gravitambourine;
  respects DCSS's per-game item sets). Consumable = 1 × heal wounds / haste / blinking / fog.
  Variant A: resource in P, consumable in Q. Variant B: swapped. Random per game in both: hall theme (gnolls,
  orcs, kobolds, beasts: leader + 4 followers + support), guard (ogre, black bear, orc warrior), passage trap
  (alarm, net, none), pillars, windows, rotation/mirroring.
- Variant choice: seeded coin flip; a character name ending `-a` or `-b` forces A or B (same seed + `-a`/`-b`
  gives identical monsters, guard, trap and items; only the resource's spot differs — checked natively for
  seeds 1–3).

### E01 verification
Native (separate worktree build of the same source, wizard-enabled; not deployed):
- `./crawl -script e01-gen.lua 1 200`: vault on D:3 in 200/200 seeds, resource and consumable present, resource
  in the variant's room, guard and leader present: 0 failures. A 110 / B 90. Resources: lightning rod 45,
  phantom mirror 33, phial 26, tremorstones 21, condenser vane 20, gravitambourine 20, sack of spiders 19,
  box of beasts 16 (uneven because item sets exclude some per game). Themes: beasts 60, gnolls 53, kobolds
  48, orcs 39. Guards: orc warrior 73, ogre 66, black bear 61. Traps: net 75, none 67, alarm 58.
- Tools: `tools/e01/` (README there). Test saves (fixtures) made in native wizard mode: character on D:3 with the resource picked up, then moved
  into the hall; imported into the preview through Menu → Saved games → Import. These show `*WIZARD*`.

Preview (Playwright Chromium; phone = Pixel 7 emulation, taps only unless stated; desktop = 1366×850 keys):
| Check | Result | Build / evidence |
|---|---|---|
| Encounter generated by the browser build | PASS (indirect) | Seed 3 forced by a test-only argument, name `G2-b`, MiBe: on D:3 met the jackal pack and was killed by an ogre next to a clear-wall window — exactly the theme/guard native generation predicts for seed 3. Unseeded bots (MiBe ×4) reached D:3 but died before reaching the resource. |
| Imported fixture saves load on the preview | PASS | 13 saves (MiBe, DE Conjurer, Sp Enchanter; variants A and B; XL 1 and 5), phone and desktop |
| Phone: inventory opens and closes by taps, no turn | PASS | Fm1-b |
| Phone: resource description by taps (Cast fan → Evoke → Describe → tap item), no turn | PASS | Fm1-b, phantom mirror |
| Phone: Look → tap a map cell → back, no turn, no movement | PASS (the tap ends look mode) | Fm1-b, Fx2-b |
| Phone: Evoke → item → aim → Cancel, no turn, no movement | PASS | Fm1-b; condenser vane (fires without aiming; asks to confirm when nothing is in view: No/Cancel = no turn) |
| Phone: one tap on the map while aiming | FIRES at once (1 turn, charge spent, no movement) | Fm1-b: "You reflect the kobold with the mirror!" Upstream WebTiles behaviour; see findings |
| Item use (desktop keys: V, item, Enter) | PASS: turn passes, effect logged, item shows "(inert)" | Ym-a, Yd-a, Ys-b, Xm-a, Fm1-a |
| Save (phone: Menu → Save and exit → Yes; desktop: Shift+S → y), reload, resume | PASS (same turn, place, HP; item kept) | Fm1-b phone; Ym-a, Yd-a, Ys-b desktop |
| Combat in the encounter | PASS (fights resolve; deaths and survivals both observed) | Ym-a, Yd-a survived; Xm-a, Xd-b, Fm1-a died to the kobold band (demonologist summons) |
| Death → start screen ("Your character has died") | PASS | R3-a (D:2), R4-a, G1-b, G2-b (D:3), Xm-a |
| New character after a death, same browser | PASS | G1-b, G2-b (profiles that had a death) |
| Retreat by interlevel travel | NOT shown | Travel refuses while monsters are in view (DCSS rule) and fixture characters do not know the up stairs |
| Resource recharges with experience | NOT observed | In-game description says so (DCSS mechanic); debug level-ups do not trigger it; bots did not earn enough XP |
| Page errors | none seen | all runs |

Findings (not changed; for design review):
- Lethality: an XL5 melee character placed in the kobold-theme hall died within ~8 turns (kobold
  demonologist summoned a chaos spawn: 24 then 11 damage). Naive bots died on D:2–D:3 in 5 of 6 unseeded
  runs. The kobold and gnoll themes may be too deadly for D:3; tuning is a design decision.
- Phone aiming: a single tap on the map while aiming fires immediately (no preview tap). Cancel works. Risk of
  unintended use of a one-charge resource on phones. Shell behaviour, not E01's; fixing it is outside this
  experiment's scope.
- Phone inventory: evokers sit on the inventory's second category page; Left/Right has no touch button, so
  the Pack screen cannot show the resource by taps. Workaround that works: Cast fan → Evoke → Describe.
- Condenser vane and box/sack/gravitambourine do not aim; phantom mirror, lightning rod, phial, tremorstones do.
- Resource mix is uneven (lightning rod ~23%, box of beasts ~8%) because DCSS item sets exclude some evokers
  per game.
- Fixture saves show `*WIZARD*` (debug-made); owner playtests should use new characters, not fixtures.

### E01 not verified
- Real phones (Android/iOS); Firefox/Safari.
- Retreat to another level with monsters following; resource recharge in play; alarm/net trap behaviour in
  the browser (natively placed only).
- Fair balance or enjoyment: bots are not players. Owner playtest needed.
- Variant A vs B played to completion by an automated player.

## Blocked
- None.

## Open questions
- M05: ChatGPT design review of the M05 deliverable and findings (no owner playtest requested yet).
- M04: superseded in design by M05 (its sponsorship was not accepted); engineering kept.
- E01: playtest the preview (see Milestone 02 report), then design review before any merge.
- M03: playtest the RPG interface preview (pickup, skills, spells/aiming) on the phone.
- Game name (replaces "Working Title").
