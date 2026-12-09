# DECISIONS

Newest last. Each entry: what was decided, why, who decided.

## D1 — Fork base is DCSS 0.34.1 (engineering)
Our `main` starts at the 0.34.1 release tag (commit 1eebc1a), not upstream's moving master: a release is stable
and it is the version the browser reference port is verified against.

## D2 — Browser build: the game runs on the player's device (engineering)
The game is compiled to WebAssembly and runs inside the browser, using the method from Rogue Archive: the
game's own WebTiles client draws the screen, and the network socket is replaced by a Web Worker. No game server
is needed, so hosting is free static files, it works offline, and saves live in the browser (with
export/import). The same site works on phone and PC; a desktop app can wrap it later.

## D3 — Hosting: GitHub Actions builds, Render serves (engineering)
Building the game takes 5–20 minutes, too slow for Render's build minutes. A GitHub Actions workflow
(`.github/workflows/web-build.yml`) builds every pushed branch and publishes the finished files to deploy
branches: `site-main` (the playable game) and `site-previews` (one folder per branch). Two free Render static
sites serve those branches unchanged.

## D4 — Shell borrowed from Rogue Archive, trimmed to one game (engineering)
We copied Rogue Archive's web shell (touch controls, phone layout, saves, settings, offline) instead of writing
one, removed its other games, and made the home page open the game directly.

## D5 — Placeholder name "Working Title" (engineering, pending creative director)
The reference project's name and logo were removed from everything players see, so we do not pass ourselves
off as them. Until the creative director names the game, the site says "Working Title" with a plain "@" icon.

## D6 — Upstream's CI is manual-only (engineering)
DCSS's own CI workflow runs a dozen platform builds on every push and notifies upstream's IRC channel; it now
only runs when started by hand. Our checks are in `web-build.yml`.

## D7 — Rules enforced by hooks (engineering)
No pushes to main and no skipped git hooks: blocked by a Claude Code hook (`.claude/hooks/guard-bash.py`), a git
pre-push hook, and (once the repo exists) GitHub branch protection. Unlogged borrowed code: blocked by a git
pre-commit hook and CI (`tools/check-sources.py`).

## D8 — Hosting: Cloudflare Pages free plan (creative director; supersedes D3's Render part)
Evaluated on merits: the game is static files, so any free static host works and switching later is cheap.
GitHub Pages gives one address per repo, so previews would share production's saves (browsers keep saves per
address). Render needs a new account, and its previews would share one address. Cloudflare Pages gives every
branch its own stable address, has no build step to run (GitHub Actions builds), and the owner already had an
account. Limits that matter (free plan, from Cloudflare's docs): 20,000 files and 25 MiB per file; the site is
~94 files, largest ~6 MB. Deploy branches: `site-main` → production, `site-<branch-slug>` → stable preview.

## D9 — No server-side play (creative director)
Multiplayer, persistent shared worlds and economies are not approved. The official WebTiles server setup
(always-on server, saved games on its disk) is therefore not used; the game runs only in the player's browser.

## D10 — Release tag recreated in CI (engineering)
Claude's sessions cannot push tags, and the game's build names its version with `git describe`, which needs
tag `0.34.1`. The workflow recreates that annotated tag on the fork-base commit before building.

## D11 — Roles and proportional process (owner, via game director)
Owner = creative director and final authority; ChatGPT = game director (design, priorities); Claude Code =
lead engineer (implementation, infrastructure, verification); Codex = independent reviewer. Completion
criteria scale with task type (investigation, docs, fix, implementation, experiment, deployment); builds,
deploys and owner playtests only where the task warrants them. Experiments are reversible and are not design
approvals. Save compatibility is preserved by default.

## D12 — Deploy addresses and branch names (engineering)
Cloudflare project `dungeoncrawlexperience`: production = deploy branch `site-main` at
https://dungeoncrawlexperience.pages.dev; preview = `site-<branch-slug>` at
`https://site-<branch-slug>.dungeoncrawlexperience.pages.dev` (stable per branch; keeps its saves across
builds; Cloudflare cuts the alias label to 28 characters, e.g. `site-claude-modern-rpg-inter`). Each build also gets a one-off `<hash>.dungeoncrawlexperience.pages.dev` address with its own empty
saves: not for playtesting. Only the branch named exactly `main` publishes production; a branch whose slug is
`main` (e.g. `Main`) fails the build. Every push builds (no path filters), so creating a branch builds it.
Sessions reach these hosts through the personal cloud environment `dungeoncrawlexperience`, whose allowlist
names exact hosts; a new preview address must be added there before a session can test it.

## D13 — `main` protection (engineering, owner-applied)
`main` is the default branch with a classic protection rule: pull request required (1 approval), no
force-push, no deletion, admins not enforced. The owner is the only account and cannot approve their own pull
request, so they merge with GitHub's "bypass rules" tick box after playing the preview. Claude-side hooks also
refuse pushes to `main`.

## D14 — Experiment E01 built from one DCSS vault, forced onto D:3 (engineering, experiment only)
Milestone 02 asks whether earlier access to a powerful situational tool makes better decisions. Built with
DCSS's own vault language only (`dat/des/experiments/e01_opportunity.des`), no engine code: one optional side
area (guarded hall → back room; narrow passage past a lone guard → dead-end alcove). The tool is one of DCSS's
experience-recharging evokers, so it stays useful after the encounter; the pool honours DCSS's per-game item
sets. Variant A puts it in the back room, B in the alcove; the other spot gets one consumable, so layout,
monsters, trap and loot are the same in both. `PLACE: D:3` forces it onto every D:3 so every playtest meets it
(normal DCSS would place it rarely). Variant is a seeded coin flip, overridable by a character name ending
`-a`/`-b` so the owner and tests can pick it. Lives only on the experiment branch and its preview address;
not a design approval; remove the file to revert.

## D15 — Milestone 03 interface: keep engine, client and saves; add an RPG layer fed by engine data (engineering, experiment branch)
Compared selective reuse, substantial client adaptation and client replacement (donors pinned in SOURCES.md).
Super Dungeon Crawl's mobile overlay targets DCSS trunk and a native app, is tied to its own HUD/renderer, and
reads skills and the character screen from text; Polished Crawl and PocketZot are AGPL (reference only;
copying would force a licence change) and replace the client wholesale, which would discard the working
WebTiles map, menus, save/restore and conformance tests. Chosen: keep the engine, saves and upstream WebTiles
client as the map and fallback for every screen; add presentation-only structured data in `tileweb.cc` (a `ui`
object in the `player` message, sent only on change) and two command-mode control messages (`ra_item`,
`ra_skill`) that run the engine's own item actions and training calls; build a native DOM layer in the adapter
(`rpg.ts`: action bar with Bag / Here / Magic / Skills / Hero and quick slots; panels for inventory by
category with item cards, ground items with selective pickup, spells and abilities, skills and training, hero
summary). Targeting on touch: first tap previews (upstream `target_cursor`), a second tap on the same cell
confirms (`click_cell`); Cancel/Escape backs out. Nothing new is written to saves (no `tag-version.h` change).
Every panel offers the full DCSS screen as a fallback. Lives on branch `claude/modern-rpg-interface-h3fkaq` and
its preview only; not merged.

## D16 — Project instructions replaced (owner)
The owner replaced the root `CLAUDE.md` with a new version (mission, roles, reuse-first "Frankenstein"
strategy, authorization limits, verification rules, licence policy). `AGENTS.md` was synchronized; the
technical safeguards (hooks, pre-push, provenance check) are unchanged. The licence list in `SOURCES.md` now
follows it: Apache-2.0, GPL-3.0-only, CC BY-SA 4.0 and AGPL are flagged for authorization, not copied.

## D17 — Milestone 04: sponsor–crawler adventure as a DCSS vault + a small engine library + a browser ledger (engineering, experiment branch)
Reuse survey (SOURCES.md "Milestone 04 research"): no compatible donor provides a sponsor/recruit layer or
console-style terrain interaction for DCSS. dcss-manager is GPL-3.0 (blocked) and a roster UI; OpenNefia,
Cataclysm-BN and DRL offer quest/faction ideas in other engines or blocked licences; DCSS forks and upstream
master add no interaction API beyond 0.34.1's markers, triggerables, clouds and `dgn.persist`. Chosen:
- **Inside**: one hand-built encompass vault (`dat/des/dce/kettleworks.des`, layout generated and
  connectivity-checked by `tools/m04/kettleworks-map.py`) replaces D:1 only when the game was started from the
  sponsor's office (`dungeon.cc` asks `dce_sponsored()`; plain games keep an ordinary D:1). Mechanisms are
  DCSS terrain, clouds, noise, monsters, items, mutations and attitudes driven from Lua (`dat/dlua/dce.lua`);
  `dce.cc` adds only what Lua lacks (brand/enchant gear, attitude changes by name, electric damage with
  resistances, magic mapping, contamination, taking a turn, sending events to the browser).
- **Interaction**: stations are statues with a `dce_station` marker. When the crawler stands next to one, the
  `ui` data carries its options; the browser shows a console card and sends `dce_act`, which the engine
  validates (adjacency, command mode) and runs as a turn. No new key commands; tap and mouse both work.
- **Outside**: the sponsor's office is an ink story (inkjs, MIT) compiled at build time; choices of patron,
  crawler and aid reach the engine as one line of text (the browser writes `/dce-sponsor.txt` in the
  game's memory file system; native builds may use `DCE_SPONSOR`) read and removed at character
  creation and kept in `dgn.persist` (saved with the game; no save-format change, no `tag-version.h` bump).
- **Consequences**: the engine reports the run state; the browser keeps a small ledger in localStorage
  (`dce.sponsor.v1`: debt, credits, standing with three patrons, last runs, a memorial). It settles a run when
  the crawler leaves the Kettleworks or ends there, and the next visit to the office reflects it (news,
  patrons who refuse you, a warrant aid, a hostile or friendly crew, a fallen crawler's cache).
This is an experiment in the dual perspective, not an approved progression architecture or economy. Lives on
branch `ccr-c6879142-3sgpfa` and its preview only; remove `dat/des/dce/`, `dce.lua`, `dce.cc` (+ the small
hooks in `dlua.cc`, `startup.cc`, `tileweb.cc`, `dungeon.cc`, `Makefile.obj`) and `adapter/sponsor/` to revert.

## D18 — Sound and story libraries for M04 (engineering)
inkjs 2.4.0 (MIT) for branching office scenes instead of a hand-written dialogue tree: mature, tiny runtime,
authoring language writers already know; the story is compiled to JSON at build time and a unit test fails if
the JSON is stale. ZzFX 1.4.0 (MIT, ~1 KB) synthesizes sound effects instead of shipping sample files; a toggle in the
sponsor's office turns sound off (remembered in this browser). Super Dungeon Crawl's effects kit (GPL-2.0+) was compatible but larger than
needed for M04's few cues.

## D19 — DCC as primary design reference; design fidelity in acceptance (owner)
`CLAUDE.md`/`AGENTS.md` updated: Dungeon Crawler Carl is the primary experiential reference. Gameplay is
grounded in its actual mechanics, relationships and their purpose plus ChatGPT's design, adapted deliberately
with departures justified here; no silent generic-RPG substitutions; sponsorship is not recruitment.
ChatGPT owns design, Claude optimizes implementation and flags consequential design conflicts. Acceptance and
review include design fidelity. Original IP and the reuse-first strategy are unchanged; safeguards unchanged.

## D20 — Milestone 05: sponsorship of existing crawlers, Earth backgrounds, water + electricity (engineering, experiment branch)
Branch `ccr-411e465e-esq4jg` from M04 `4540f14` (M04 stays on `ccr-c6879142-3sgpfa`). Research and donors:
SOURCES.md "Milestone 05 research"; DCC reference summarised for the handoff. Choices:
- **Sponsorship replaces recruitment.** The office lists crawlers already in the dungeon (Earth people with a
  public record, view count and circumstances). The player bids for a crawler's sponsor slot against a rival
  sponsor's bid (Assay Board, Lamplighters, Quay Mutual, each with its own agenda); a tie or lower bid loses
  the slot to the rival until the week turns. The winning bid sets a box-price factor for the whole run
  (below 1.25×, standard 1×, above 0.75×) — adapted from DCC's bid-vs-fee discount/surcharge. A won slot with
  a rival present makes the rival a co-sponsor who sends its own box when the crawler does what it wants.
- **Player as sponsor, then crawler.** After winning, the player takes direct control. In the run, deeds earn
  views (kills, kills through water, big kills, clutch kills, chains, achievements, set-piece moments); views
  pass thresholds that unlock box tokens; the sponsor desk (in-run panel) spends a token plus credits on a box
  chosen from offers that depend on what the crawler has done (water/spark boxes only after conduction or for
  trades who use them, brawler box after kills, armour after big kills, an exceptional box after an
  exceptional achievement). This is the "performance-driven opportunity / exceptional support" loop.
- **Crawler agency.** The sponsor's pre-run note is a one-way vague hint; the crawler (the player in control)
  may ignore it; honouring it pays a bonus, ignoring it is recorded as "had their own ideas". Uplink "ask"
  options let the crawler request a kind of box; the sponsor decides. Departure from DCC: DCC's crawler is a
  character the reader never controls; here the player controls the crawler, so agency is expressed as the
  absence of any obligation (notes and boxes never force or block an action).
- **Earth backgrounds, not fantasy jobs.** Species Human, DCSS job Wanderer as an empty shell; the background
  (Electrician, Plumber, ER Nurse) sets stats, skills, ordinary kit, title (restored on load because DCSS
  does not save the job title) and *knowledge* that changes console text and options (electrician: hot-wire
  the rig, bypass the archive lock, reads conduction; plumber: hand-crank the drain without power, quiet
  valves, back-flow the lab drains to flood the cable trench; nurse: release and stabilise the captive, sedate
  the ogre, read the reactor's medical risk). Circumstances (a lightning rod, a phial, shears, a crew debt or
  friendship, a permit) vary crawlers of the same trade.
- **Reusable environmental interaction: electricity conducts through water** (`dce.cc dce_conduct`), only in
  sponsored games (plain games stay DCSS). Any electric beam that crosses water (lightning bolt, any
  BEAM_ELECTRICITY beam), a lightning rod arc touching water, or the arc breaker discharges into the connected
  water body (8-way, ≤ 5 cells from the entry, ≤ 40 cells): non-flying actors standing in it take falloff
  damage after DCSS's own electricity resistance; the player too. Kills credit the zapper. Devices react: the
  archive's junction box shorts (lock fails open) when water reaches it (Phial of Floods, the plumber's
  back-flow, any temporary flood) or when current or a lightning arc reaches it; the arc rig takes a charge
  from a jolt. Water sources are native DCSS (deep/shallow water, Phial of Floods' temporary flood,
  `temp_change_terrain`). Result: several unscripted routes to the same lock and to fights (flood a group,
  then zap it).
- **Settlement defects fixed.** Leaving the Kettleworks settles the Works chapter once and the run stays in
  play; the run ends on death, abandoning, or leaving the dungeon ("bailed out"/"won" were ignored in M04 → a
  run never settled). Crew/captive blame only for deaths the crawler caused (by hand, current, ally, or a
  specimen the crawler released); captive credit only if she is alive and out.
- **Reactor hazard readability.** Same damage and frequency once primed (earned power not weakened), but each
  burst is announced one turn ahead: a directional warning message, a mist marker on the cell and a screen cue;
  bursts never target the crawler's own or adjacent cells at warning time. A crawler who moves avoids it.
- **No save-format change**: state in `dgn.persist` and `you.props`; ledger `dce.sponsor.v1` now version 2
  (M04 ledgers migrate: credits, regard, memorial kept). Deferred per brief: audience simulation, permanent
  economy, polished dialogue.
Revert: drop the branch; the engine hooks are `beam.cc/h`, `spl-damage.cc`, `mon-death.cc`, `ng-setup.cc`,
`startup.cc`, `tileweb.cc` (each a guarded call into `dce.cc`).

## D21 — Milestone 05 playtest-readiness pass (engineering, experiment branch)
Same branch as D20. Scope: essential usability/gameplay fixes before an owner playtest; the Kettleworks is a
temporary systems-testing environment (CLAUDE.md DESIGN), so nothing here is content investment.
- **Pump access**: a dry catwalk (4 floor cells) from the gallery door to the pump console. The console no longer
  requires standing in eel water; the shallows stay dangerous. The arc breaker from the catwalk hits the water,
  not the crawler.
- **Out-of-depth fauna**: M04 placed DCSS monsters far outside D:1 depth (iron imp: Abyss/Pandemonium only, HD3,
  12-damage hits, AC6; electric eel: Lair/Shoals/Snake, Electrical Bolt at line-of-sight range). In the seeded
  survival study every sponsored XL1 run died (iron imp ×2, eel bolt ×1, 2 unattributed) while plain D:1
  controls mostly survived. Iron imp removed from the random pool (endoplasm / ball python remain); two eels → one,
  keeping the shock-the-pool interplay. Ordinary D:1 monsters, the ogre specimen and the reactor are unchanged;
  earned power is unchanged.
- **Mobile panels**: station consoles no longer auto-open. Standing at a station shows a small chip ("⚙ name ·
  Use") bottom-left; the console opens only on tap, closes on ✕, on any choice, or on moving away. Objective pill
  and desk button share one top strip; panels are height-capped; one toast at a time on narrow screens.
- **Recognition** (existing in-tree DCSS art and effects only; no external donor, no new art): consoles use
  DCSS's `dngn_enigmatic_dynamo`, the arc rig `dngn_nascence_circuit`, the Heartstone `fiery_conduit` →
  `dngn_mystic_cage` when primed/attuned → `icy_conduit` when vented (vault `TILE:`/`COLOUR:` and
  `dgn.tile_feat_changed`, as DCSS vaults do); conducted water shows DCSS's own `sparks` cloud on every
  energized cell for 2 turns; reactor warnings mark every cell of the coming burst (thin mist), not only its
  centre. Correction of an earlier record: the old burst placed a 3-cell cloud with random spread (not 6–14
  cells); spark bursts were harmless visuals on dry floor. Now a burst hits exactly the warned cells: steam as
  before, sparks jolt (2d6 electric, DCSS resistance applies) — a warned cell is now always a real threat and
  an unwarned cell never is.
- **Box delivery across saves**: DCSS saves only on save/exit or level change, but the sponsor ledger is in
  localStorage, so closing the tab after buying a box rolled the game back while keeping the charge. Each box
  now carries a sequence number; the ledger records charges by sequence and refunds any charge the resumed game
  never delivered (`reconcileBoxes`). Charges are idempotent per sequence.
- **Known tooling defect (not changed; safeguard)**: `tools/check-sources.py` reports false "identical to a
  donor file" errors when committing from a linked `git worktree` (git exports an absolute `GIT_DIR`, which the
  donor `git ls-files` calls inherit). Commit from an ordinary clone or the main checkout. Fix (clear `GIT_DIR`/
  `GIT_INDEX_FILE` in the donor calls) needs owner approval because the script is a safeguard.
