# STATE

_Last updated: 2026-12-12 (branch `ccr-0600f8b0-anwqul`: Floor 1 rework — world graph, survivor creation, use-based skills, social system, survivor magic, crawler interface; earlier: districts, graded reward boxes, safe rooms, advancement
items, companions, event-driven System; built on `ccr-39aaadc0-8y0edn` 2eba93a; not merged)_

## Implementation
- Unmodified Dungeon Crawl Stone Soup 0.34.1 compiled to WebAssembly; runs only in the player's browser
  (game's own WebTiles client + phone touch shell adapted from Rogue Archive). No servers, databases,
  accounts. Saves live in the browser per address, with export/import. Player-visible name: "Working Title".
- Repo: https://github.com/cloudn9nexx/DungeonCrawlExperience (public). Default branch `main`; `Main` no longer
  exists. `main` branch protection (verified 2026-12-11): pull request with 1 approval, no force-push, no
  deletion; not enforced for admins; no required status checks (a failing "Web build" does not block merge).
- Build: GitHub Actions "Web build" on every push → deploy branch `site-<slug>` (`main` → `site-main`). Integrated
  `main` ba1a92f (PRs #1, #2 merged): run 48713154509 success (2026-12-11 04:25–04:32Z) → `site-main` 957f453
  "Publish ba1a92f294 from main" (run 48712200224 for 124a3ee was cancelled by the next push).
- Hosting: Cloudflare Pages free, project `dungeoncrawlexperience`, Git-connected, no build step.
  - Production: https://dungeoncrawlexperience.pages.dev ← `site-main` (HTTP 200 on 2026-12-11; its
    runtime manifest names commit ba1a92f2942a…, tag 0.34.1-16-gba1a92f294).
  - Preview (stable per branch): https://site-setup-web-build.dungeoncrawlexperience.pages.dev
  - One-off per-build addresses (`<hash>.dungeoncrawlexperience.pages.dev`) start with empty saves; not for
    playtesting.
- Cloudflare truncates a branch alias to 28 characters (e.g. `site-gameplay-archaeologist-discovery` is served at
  `site-gameplay-archaeologist.…`); the deployment list in the Cloudflare API shows the real alias.
- Crash screen (D14): a game abort shows the game's own `ERROR in '<file>' at line N` text after "Aborted()"
  (`web/games/dcss/adapter/crash.ts`, unit test `crash.test.ts`). Diagnostic only.
- Owner's Android crash report ("Aborted()" at Dungeon:1, HP 6/15, repeated "too injured to fight recklessly"):
  not reproduced, cause unknown, not fixed. Investigated on the Archaeologist preview: ~60 phone-emulation games
  with the game's stderr captured, hundreds of Fight/Throw/Quaff taps while too injured, 800 Fight presses in the
  same situation on desktop: no abort, no ERROR line. The low-health auto-fight guard is unchanged. The only
  reproducible abort is inherited and not player-reachable (a native wizard-mode save loaded in the browser build:
  `tags.cc` ASSERT, ability 10000). If it recurs, the crash screen now names the cause.
- Sessions reach the site through personal cloud environment `dungeoncrawlexperience` (exact-host allowlist;
  add each new preview host before testing it).

## Floor 1 rework on `ccr-0600f8b0-anwqul` (from 9b5be2c; Floor 2+ paused by owner; not merged)
Scope: Floor 1 only. Later floors are sealed (stairwells down refuse). Save minor `TAG_MINOR_DCE_FLOOR1`.
Implemented (engine `crawl-ref/source/dce-*.cc`, hooks in native files; interface `web/games/dcss/adapter/iface/`):
- World (`dce-world.cc`): Floor 1 = 6 districts incl. Crawler Settlement and Scrapyard, 12+ maps, spanning tree +
  at least two independent loops, two optional side locations (one tier 3), two sealed stairwells down,
  arrival shaft. Passages return to their own entrance. Levels persist (DCSS level saves).
- Survivor creation (`dce-crawler.cc`, `survivor.yaml`): 14 occupations (Spec 01 attributes, skills,
  possessions), 50-point split (6-14), civilian picks two rank-2 skills, review screen. Human, class Unassigned.
  Five attributes with base/equipment/temporary/effective values; Spec 01 formulas (CON HP/regen/poison, INT =
  base mana, DEX ranged delay, STR displacement, CHA prices/social/companion capacity). 3 banked points/level.
- Skills (`dce-skills.cc`): use-based practice for survivors (no kill-XP allocation), 12+8R+2R² curve, cap 15,
  per-foe caps (12/36), practical/social roster, discovery, potions keep proportional progress, equipment bonus
  separate from permanent rank, practical check 70+5(attr-10)+6·rank-difficulty clamped 5-95.
- Practical (`dce-actions.cc`, `dce-supplies.cc`, `dce-saferoom.cc`): field dressing (20/30 aut, interrupted
  by damage), antidote, repair (2 scrap, 30 aut), electronic bypass (30 aut, Difficult, no unchanged retry),
  trap disarm/recovery, remote detonation, harvesting/salvaging (+5%/rank, meat), cooking at a workbench
  (ration: 3 HP, regen buff), athletics/break free, performance distract/encourage, guide lessons (12 practice,
  max 2 per teacher and skill), rank-5 milestones (Stunning Strike, Braced Thrust, Shield Bash, Feint,
  Demoralize, Read Intent, Counteroffer, Enhanced Field Treatment, Intact Trap Recovery, Remote Detonation).
- Social (`dce-social.cc`, Spec 02): intelligence classes, attitudes (hostile/wary/neutral/friendly/allied/
  surrendered), relationships -100..100, faction instances per district, territory warnings (3-turn window),
  Talk menu (skill, likelihood words, cost, range; opening is free), parley, information about real places,
  tolls, passage, deception, intimidation, surrender (XP once), recruitment, restitution, witnesses and reports,
  owned goods and theft (asked first; theft offence and 25 + value debt), no unchanged retries. Generated
  encounters: warren/orc/gnoll toll sentry on a real passage, wounded beast, locked lab (bypass/terminal).
- Companions (`dce-companion.cc`): CHA capacity, calm (Standard) then bond (Difficult) per Spec 02 threshold,
  strays skip calming, survivor/mercenary/surrendered recruitment, mercenary contract (30 gold) ends with the
  floor. Existing advancement, carrier and feeding unchanged.
- Magic (`dce-advance.cc`): survivors' spells take no spell levels. DCE spell catalogue (Spec 05, 19 native
  spells): a tome teaches if maximum mana >= its base mana, INT >= its minimum and permanent school ranks meet
  its requirement; otherwise it stays on the floor and its description lists what it needs. Spell scrolls give
  one cast; equipment lends a spell only while worn (own power and recharge, kept across re-equipping);
  individual spell rank by casting at real foes. Ordinary generation is restricted to the catalogue: native
  books/parchments from level generation, vaults, shops, drops and old saves become catalogue tomes
  (`dce_vet_book`); boxes and district resources draw by grade from the catalogue.
- Early knowledge (Spec 12): on one of the first two maps entered, a basic tome or a local recipe (workshop
  notes) 50/50 on the way in; a basic spell scroll on the second map; a basic tome on the third if the early
  find was a recipe. Arrival map: two dressings and an antidote on the safe path. Book shops are the knowledge
  merchant: two distinct basic tomes at 20 gold, their scrolls at 5, a skill potion for the second tome's school
  at 18 (Spec 12's rank manuals do not exist in this engine). A book shop is about 7% of market rooms, and market
  rooms appear on Floor 1 only in the settlement: design flag. Safe-room doors are named and found by Ctrl-F.
  Prerequisite audit: every school requirement is reachable from a rank-0 catalogue spell except Call Imp
  (Summoning 1: skill potion or lesson only).
- Interface: desktop (top bar, left attributes, centre dungeon, right district map/objectives/companions,
  feed/actions/8 slots) and phone (HUD, 6 slots, Bag/Hero/Powers/Map/More) drawn by the adapter; creature
  inspection with attitude, known facts and a Talk button (`ra_talk`); skills panel shows ranks, practice and
  equipment bonus; Barlow Condensed (OFL). Panels take no game time.
Verified: see "Floor 1 verification" below. Not done: companion rescale/species growth (awaiting the companion
specification), Instruction by teaching NPCs/companions, character name/appearance step beyond the launcher
name, cooking/terminal/supply artwork (workbench and statue tiles stand in), web `e2e/*.spec.ts` (stale).

### Floor 1 verification (7b89b83 and later; native console harness + local wasm build in Playwright Chromium)
Fixed in this round (engine):
- Seed-29 L12 passage: root cause was DCSS ambient trap generation placing a malevolent teleport trap under a
  passage; world maps get no ambient traps (`traps.cc`). Passages now land on their partner on every seed tried.
- New-game crash on some seeds (`ASSERT(maps <= MAX_BRANCH_DEPTH)`, e.g. seed 9): later floors' map counts are
  budgeted so the world always fits; 120 consecutive seeds start without a crash.
- Arrival requirements (`_shape_arrival`, `dce_arrival_report`): no elite/boss/unique and no venomous,
  explosive or electrical threat within 30 walking steps (or able to cover them, awake); opening group in
  sight at most two level 1-2 hostiles; a +0 melee weapon reachable and in sight within 30 safe steps; a way
  round the opening group; mobile signature threats never generated, wandering or replenished on the arrival
  map; the drop zone (7 tiles) is no creature's territory (toll sentries still guard passages).
- World layout: the arrival map always has a passage to another district; boss maps are moved off the arrival
  map's exits where the district allows; Settlement and Scrapyard never border the arrival district; stray
  native stairs are removed; rooted creatures without attacks no longer block travel.
- Use-based skills: killing blows train (practice was taken after the target died); the skill menu no longer
  opens on reload for survivors.
- Floor 1 population filter counts death bursts (caustic sporangium removed from Floor 1).
- Later fixes: per-turn practice gate never reset (each combat skill trained once per game); territory
  warnings stop travel/explore; monster gear and zombie bases use the world map's floor-tier depth; saving on a
  Floor 2 map stored at a deep native level crashed (`tags.cc` branch-entry check); a parley was cut short by an
  older warning; the security guard now starts wearing the protective vest (clothes packed). Console
  `startgear` and `territory` scenarios added.
Console (`run_crawler.py`, native wizard build): world graph checks on seeds 1-17 (old layout) and 1-8 (new
layout) all pass; world walk + descent seeds 5/17/29/53/88 pass (every passage reaches and returns to its own
entrance, reload, no stray stairs); arrival sweep seeds 1-40: no violations; social 11/11 after the settler
retry; killpractice pass. Final full-suite run on the last binary: see the commit/PR text.
Browser (desktop 1440x900, phone 390x844 touch; ordinary keys/taps, no wizard mode): about 30 runs over
martial arts instructor, security guard, civilian, schoolteacher, paramedic, retail worker, mechanic.
- Worked in play: creation (occupation, attribute split), weapon found and wielded from the arrival area,
  passages between districts in both directions (up to 3 districts in one run: Bone Yard -> Vermin Burrows ->
  Mushroom Grotto; Vermin Burrows -> Mushroom Grotto -> Crawler Settlement), going back through a passage on
  seeing boss ground or danger, parley/bluff by Talk (goblin lowered its weapon; Conversation and Deception
  discovered), use-based skill practice (Unarmed Combat 3, Fighting 1 practice shown), reward box refused
  outside / opened inside a safe room, export/import and death/restart (earlier rounds), no page errors.
- Not achieved: no browser run has reached a Floor 1 stairwell and descended. Best: XL 3-5, three districts.
- Deaths, classified: player strategy (bot fights two at once at XL 1, melees uniques, no corridor tactics):
  goblin/kobold/hobgoblin pairs in Goblin Warrens, zombies in Bone Yard, endoplasm freeze + hobgoblin;
  gameplay balance (flag for design): Crawler Settlement on Floor 1 has hostile armed desperate crawlers and
  orc warriors (Floor 3 population, filtered only by HD/damage); 12-14 HP non-combat occupations lose most
  first fights; uniques (Menkaure) roam Bone Yard maps. Bot defects fixed along the way (search travel needed
  confirmation, shop stops, lethal-poison rest loop, kill counting, boss-ground loops).
Next round (aa85bfe..845b7ca, same branch):
- Engine: native aquatic placement used the storage depth, so Floor 1 maps stored at D:6+ grew marrowcudas and
  water elementals (`dungeon.cc`, judged by `dce_gen_place`; console `watercensus` seeds 5/17/29/41 pass, only
  district eels remain). Toll sentries no longer guard a passage within ten squares of the arrival shaft when
  the map has another passage (a crawler with no gold was warned on turn one; arrival report `t=`). Vault
  shafts on world maps become ordinary traps; the builder's "tried to place a shaft at a branch end" error no
  longer reaches the player's message log.
- Bot (test automation, not game): Ctrl-F passage search instead of `>` cycling (shop loops), drinks from the
  game's quaff menu (stale letters), weapon search word-boundary fix, travel exclusions round warned ground,
  leaves on lightning/named creatures, keeps off spores and bristling animals, breaks line of sight from distant
  shooters when hurt, crosses boss ground only when boxed in, waits for the phone reward reveal.
  The bot's Ctrl-F passage search typed `leading|stairwell`, which DCSS matches as plain text (no regex
  without a leading `/`), so it never matched and every passage choice came from the level-map fallback; it
  now types `@/leading|stairwell` (current map, regex).
- Defensive animals (quokkas) counted every turn adjacent, even when the animal followed a crawler walking away;
  only turns the crawler stands still or closes in now count (`dce-social.cc`; console `territory` 6/6).
- Browser, about 45 further runs (instructor, guard, civilian, retail worker, mechanic, schoolteacher; desktop
  and phone): best XL 6 / 5 districts / 13 passages (instructor, phone); neighborhood bosses killed in play
  (Robin unarmed, Quillinanak, others); Magic Dart learned from a found tome; skill potion (Throwing) drunk and
  applied; parley/negotiated passage; boxes opened in safe rooms with whole contents on desktop and phone.
  Still no run has seen a Floor 1 stairwell: descents lie 3-6 passages from arrival, often on Settlement,
  Scrapyard or boss maps, and no bot survived long enough to reach them.
- Deaths since then, classified. Balance (for design, not changed): adders (speed 13, EV 15, poison) are the
  commonest killer of XL 1-3 crawlers; neighborhood bosses chase and kill XL 1 crawlers (Rokranak, Fenullda,
  Gastet's spores, Makak's life-drain prayer); native random uniques outside the district populations
  (Ijyb, Crazy Yiuf, Terence, Natasha) kill XL 3-6 crawlers (Menkaure was the Bone Yard's own boss); Scrapyard/Settlement desperate crawlers
  carry pistols and shotguns; an untrained civilian's fists do no damage to a quokka (AC 2). Bot strategy:
  trades blows with bosses at melee range, fights in shallow water, enters optional side areas weak.

Round after that (fa6008f..6bd8fee, same branch):
- World graph defect (game): passages between districts ended on random maps, often the boss's, and a boss map
  inside a district's chain cut it; on 5 of 8 seeds no Floor 1 stairwell was reachable without crossing boss
  ground (seeds 2/17: 2 of 15-16 maps). Now inter-district passages end on ordinary maps, a bypass joins a
  district's ordinary maps round its boss, and the second stairwell avoids boss ground when the first is in it
  (`dce-world.cc`). Seeds 1,2,3,5,17: 10-11 of 15-16 maps and a non-boss stairwell reachable without boss
  ground. Generated worlds are fixed per game: existing saves keep their old graph.
- Arrival: the System marks the nearest exit into another district (not deeper into the same district or a
  side area) and the unclaimed way to it, so ordinary travel reaches it (`exitway` seeds 1,2,5 pass; arrival
  24 seeds pass). Flag for design: this on-screen help was not in the spec.
- Creature knowledge by kind (`dce_learn_species`): venom and spells seen once show as "Known for" on every
  later card of that kind; "Noted for later: adders (venomous attacks)" (territory 7/7).
- Desktop interface no longer shifts sideways when the level-map cursor moves (`shell.css`, `overflow: clip`).
- Bot: travel picks are followed by `.` (choosing a search result only places the cursor), reports equipped
  items, Settlement is an ordinary destination, Scrapyard avoided below XL 3.
- Browser runs br64-br67 (16 runs, desktop and phone): still no Floor 1 descent. Best: instructor XL 3,
  Unarmed 4, 21 kills, box opened in a safe room (killed by Nagiskgut, Bone Yard boss); guard XL 1 crossed 4
  districts to the Scrapyard (scrap drone lightning). Deaths: adders, gnoll, water moccasin zombie, jackal
  draugr (reach), ribbon worm, hobgoblin; bot strategy (leaves for harder districts at XL 1-2, fights stronger
  foes at 12-16 HP) and balance, not interface or generation, except the two defects fixed above.
- First full Floor 1 browser descent (br67 guard, desktop 1440x900, local wasm build of 6bd8fee): security
  guard, martial; route Bone Yard -> Mushroom Grotto (turned back from boss ground) -> Crawler Settlement ->
  stairwell -> Floor 2 Raider Territory ("Floor 1 is closed to crawlers for good"); 888 steps, XL 5, HP 37/42,
  24 kills (zombies, endoplasms, hobgoblin, 4 desperate crawlers), Maces & Flails 2, Armour 1, Stealth 2,
  Fighting 1, Intimidation 1; equipped baton, protective vest, found gloves of infusion; drank found curing and
  heal-wounds potions; box opened in a safe room with whole contents; 12 banked attribute points (locked);
  16/16 browser checks.
- Second descent, first on phone (br69 retail worker, Pixel 7 touch emulation, same build): social style; route
  Goblin Warrens -> Flooded Drains -> Crawler Settlement -> Bone Yard -> Vermin Burrows -> stairwell -> Floor 2
  Orc Stronghold; 607 steps, XL 3, HP 23/23, 281 gold, 13 kills; negotiated passage, repeated parleys and a
  bluff (Negotiation 3, Conversation 2, Stealth 2); found and wore short sword, buckler, leather armour.
  13/14 checks (no box was opened in a safe room on that run). Unarmed and magic styles have not descended.
- Bot fixes since (test automation): stays out of a district lightning drove it from, steps away from a boss
  when travel is refused, treats circling as stuck, leaves when hit by something unseen (Sigmund turns
  invisible), remembers boss ground by map, lifts its own travel exclusions after three failed tries, keeps
  fallback route choices out of the Scrapyard below XL 3. Death/restart verified in the browser (death returns
  to the start screen, the dead crawler is not offered, a new crawler starts on Floor 1).
- Design note: a successful parley can be renewed each time it lapses (failed deception retries are refused);
  no limit is specified, so none is enforced.
- Save export/import in the browser (`tools/playtest/saves.cjs`): desktop 10/10, phone 10/10.
- Out-of-depth creatures on Floor 1 (seen in play: troll on an arrival map, great orb of eyes in the Goblin
  Warrens, mutant hulk in a Mushroom Grotto side area). Generation probe of every Floor 1 map, seeds
  1,2,3,5,7,9,11,17,29,41: nothing of 6+ HD but plants and guides. Fixed: Lua `you.depth()` returned the storage
  slot (Floor 1 maps sit at D:1-16), so region vaults chose deep-only creatures (mutant hulks in fungal
  caverns) on Floor 1's further maps; it now returns the map's world depth (`l-you.cc`; console `gendepth`
  6/6). Also changed: `mon-place.cc` fuzzes a wanderer's depth from the world depth, not the storage slot;
  this is not shown to matter (`spawndepth`, real wanderers via `debug.wander_census`, about 1500-2200 per
  map on seeds 5,17: none of 9+ HD with or without the change, since the fuzzed slot still lands on a world
  map). Source of the troll and great orb of eyes: not found.
- Bosses are never rated trivial or easy (`mons_threat_level`): Sketda the quokka showed "threat 0" on its card
  and killed a level-2 crawler. Console `bossthreat` 9/9.
- Browser runs br69-br71 (local wasm builds): no new descent. Unarmed (instructor, phone) reached XL 5,
  Unarmed 4, 3 districts, 359 steps, shot by a desperate crawler in the Settlement. Magic (teacher) never
  acquired a spell in 5 runs (died at 51-469 steps; Bone Yard tomes not reached, bot now fetches seen tomes
  and parchments and reads spell scrolls at foes). Civilian with a found mace: XL 2, 12 kills, shot by a gnoll
  while resting in the open. Deaths are mostly ranged attackers (lightning eels and drones, slings, guns) and
  12-13 HP INT/CHA starts; classified bot strategy (rests in the open, never walks back to a safe room) plus
  balance. Bot fixes: answers "Keep equipping yourself?", browses a shop it keeps being pinned on, keeps
  movement spell scrolls.
- Magic access round (acff454 and later): console `knowledge` 8/8, `earlyknow` 8/8 seeds (4 tomes, 4 recipes as
  the early find), `arrival` medical supplies 1-7 steps and first safe room 16-79 steps (seeds 1-9).
  Challenge-pit waves drew from the storage slot's depth (deeper than the world map): now from the world depth.
  Troll / great orb of eyes: still not found. Every Floor 1 map's own upkeep (replenishment, boss encounters)
  run 3000 turns on seeds 1,2,3,5,7,9,11: nothing of 6+ HD. Generation probes as above: nothing.
  Ranged damage measured against a fresh 15-17 HP warehouse worker at 4 tiles, 30 turns (dmg/turn, worst turn):
  electric eel 2.0/16, burial acolyte 1.8/9, scrap drone 1.2/10, ballistomycete 1.0/11, laughing skull 0.7/7;
  iguana 2.4/13, oklob sapling 0.9/13 (acid spit), soul wisp 0.6/3; melee kobold/goblin/hobgoblin/adder 0.4-0.5/2-4
  (jackal, river rat, dart slug did not engage: unmeasured). The eel can kill a starting crawler in one bolt; it is kept off
  arrival maps (arrival check e=0) but lives in Flooded Drains maps beyond: design question, no change made.
  Browser (local wasm, br72-br74): a schoolteacher learned Foxfire from a tome in ordinary play; a magic run
  killed a ball python zombie with a scroll of Sandblast; unarmed instructor reached XL 2, Unarmed 3, 11 kills,
  3 districts, killed by an electric eel's two bolts after wading in (bot). Bot now retreats to a seen safe room
  when hurt (entered at 8% HP), fetches knowledge finds, buys tomes, tries each known spell. Interface fix: a
  second map tap acts only while that cell's card is open (a dismissed card made the next tap swap places with
  a peaceful kobold). No browser descent this round. br74: security guard (desktop, baton/vest) killed at XL 1 by a gnoll in melee;
  retail worker (social, phone) negotiated passage, parleyed a hobgoblin, retreated into a safe room at 33% HP,
  3 districts, Negotiation 3, killed by a ball python and a hostile crawler at XL 1; schoolteacher (magic, phone)
  negotiated passage, killed an adder with a scroll of Sting, retreated to a safe room, 3 districts, XL 2, killed
  in the Flooded Drains. No page errors on any run. Magic runs found no tome in 3 of 4 runs (the bot leaves maps
  quickly; the early find lies 6-40 steps in): not yet separated into bot or placement cause.

### Combat fidelity round (804b807; native console probes + local wasm build)
Implemented:
- Floor 1 creatures carry individual Spec 07 profiles set at placement (`dce-creature.cc`): level, HP, AC, EV,
  willpower, speed, damage cap, XP; worn body armour removed (profile AC is total), ordinary weapons only.
  Native species data is untouched; later floors and summons keep native stats.
- Specials, cooldown from commitment: eel Public Utility (1d6 bolt, range 4, every 40 aut, stays in water);
  sentry drone Photographic Evidence (10-aut wind-up on a marked tile, 50 aut); burial acolyte Return to Work
  (wind-up, raises one rewardless zombie at half HP from a fallen zombie's remains, 100 aut) and Estate Tax
  (-3 INT for 150 aut, willpower check); Mycelial Heart (oklob sapling) heals up to two injured fungi within
  4 by 2 HP every 50 aut, never itself, no attack. Scrap drone and gnoll: one melee attack, no native spells.
- Wind-ups: creature card line "Winding up: <ability> at <tile>" and red marked tiles in the browser; an
  observed special is added to the card's "Known for".
- Spec 04 ordinary weapon families on the existing weapon types in world games (dagger = utility knife D5 A+3
  T9, club D8 A0 T12, spear D8 A+1 T12, quarterstaff D8 A+2 T11, hand axe = hatchet, falchion = sabre, great
  mace = sledgehammer, shortbow, sling, arbalest = crossbow); artefacts keep their own data.
- Iguana and ballistomycete (not on the approved roster) replaced by Komodo / burstshroom / bullfrog.
- Troll / great orb of eyes: vault out-of-depth glyphs on a district map resolved against the map's storage
  slot (D:16 asked D:21 = a Floor 3 roster, or native deep lists past the world maps). They now draw from the
  map's own district. Before (seeds 1-12): 21 maps with such draws, seed 1 map 15 drew a later-floor desperate
  crawler; after (seeds 1-6): draws come from the own district, no deep hostile. The exact troll/orb spawns
  were not reproduced.
- Early knowledge finds placed in sight of the arrival point: before 7/15 early finds in sight, after 15/15
  (`earlyknow`; seed 7 had a harness read failure on map 2, its tome lay 7 steps in sight).
Measured (per-attack trace, aut): goblin 1 attack/10 aut, D4 (hits 1-3 after AC 3); gnoll 1/10 aut, D5; eel
bolt every 40 aut, 2-6; sentry flash every 50 aut, max 5; acolyte staff max 4, Estate Tax every 100 aut;
iguana (native, now removed) 25.6 dmg/100 aut, max 13; ballistomycete (native, removed) max 13.
Spec 04 benchmark (healthy level-1 crawler, single adjacent foe, mean committed swings to kill, 5 trials):
| foe (level) | guard, baton | martial, unarmed | warehouse, box cutter | STR6/DEX6, box cutter |
| goblin (1) | 5.8 | 4.2 | 5.8 | 9.8 |
| kobold (1) | 6.4 | 5.0 | 7.0 | 4.0 |
| rat / river rat (1) | 3.4 / 2.8 | 2.8 / 3.8 | 5.0 / 5.6 | - |
| scrap drone (1) | 5.6 | 5.6 | 8.0 | - |
| jackal / gnoll / zombie (2) | 5.0 / 6.2 / 6.8 | 5.6 / 6.0 / 5.6 | 10.4 / 8.6 / 9.2 | - / 13.5 / - |
| hobgoblin guard / burial acolyte (3) | 10.8 / 6.4 | 8.0 / 5.8 | - | 22.4 / 13.0 |
Targets: entry 2-4, mid-floor 3-5. Hit rate 43-82%, 2-5 damage per hit at weapon skill 0. No single foe took a
crawler below 40% HP. Three goblins in the open: warehouse worker would die 4/4, guard 1/4 (lowest HP 3-11).
Conflict for ChatGPT/owner: Spec 04 weapon data + Spec 07 creature HP/AC + native accuracy give 1.5-2x the
benchmark (2.5-4x for STR 6/DEX 6); no third rule invented.
Browser br80 (local wasm of 804b807, 25 min each, no page errors; no descent):
- Martial, security guard (desktop): XL 5, 42 HP, 5 districts, 798 steps, 2 safe-room retreats, wore found
  cloak/buckler/gloves; killed in the Scrapyard by a magic dart plus a scrap drone. It never found the
  stairwell (bot search, not a blocked route).
- Magic, schoolteacher (desktop): learned Sandblast from a Bone Yard tome, XL 4, Short Blades 2, 3 districts,
  1112 steps, 29 retreats; died in the Crawler Settlement after trying to go down where there were no stairs.
- Social, retail worker (phone): XL 4, Negotiation 3, Stealth 2, 23 kills, parleys and a deception, 3
  districts, alive at the time limit; looped in the Bone Yard ("no reachable target"): bot.
- Unarmed, martial arts instructor (phone): Unarmed Combat 3, waded into Flooded Drains water and died at XL 1
  to an adder's poison: an unapproved roster creature, plus bot choice.
Previous round's runs died at XL 1-2; these reached XL 4-5.
Not done: other Spec 07 specials (Braced Thrust, Spore Burst, Lockjaw, Hot Potato, Pack Blessing), Wet arcs,
Guard/Disengage; gnoll shaman and other casters keep native spells; adders, ball pythons, quokkas, bats and
other unapproved creatures remain in district populations (roster decision for ChatGPT/owner); profiled
creatures give Spec 07 XP instead of native XP.

## Earlier state of `ccr-0600f8b0-anwqul` at 141260e (linear 3-maps-per-floor plan; replaced by the world graph above)
Built on 2eba93a. Engine code in `crawl-ref/source/dce-*.cc`, `dsystem.cc`; data `dat/des/crawler/saferooms.des`,
`dat/mons/safe-room-guide.yaml`. Save minor `TAG_MINOR_DCE_DISTRICTS` (enums appended).
Implemented:
- Major floors: 3 tactical maps each (D:1–3 = Floor 1 … D:13–15 = Floor 5). Each map is a district drawn from
  17 (Goblin Warrens, Vermin Burrows, Mushroom Grotto, Bone Yard, Flooded Drains, Orc Stronghold, Gnoll Hunting
  Grounds, Insect Hive, Catacombs, Scrapyard, Raider Territory, Crawler Settlement, Sunken Ruins, Orc Warcamp,
  Collapsed Galleries, Drowned Halls, Ember Forges); plan fixed per game in the save. A district sets layout
  (its own layout maps), floor/wall tiles, dressing (water, mould, graves, scrap), resources, ordinary monster
  placement (11/12 of picks; 1/12 from the wider dungeon), escorts, calm strays (companion candidates), its
  locations (the 7 old region vaults, from Floor 2) and its safe rooms. Floor 1 is introductory: residents
  HD ≤2/3/4 (maps 1/2/3) and either ordinary Dungeon fare by then, a weak hitter (≤4/6/8 damage) or a derived
  undead; packs capped at 1/2/3 followers; the neighborhood boss is a district creature of HD ≤3/4/5 by the same
  rule (+50% health, escort 0/1/2).
- Bosses: a named neighborhood boss per district; borough boss (Floor 2+, roaming), city boss (Floor 3+),
  province boss (Floor 5). Populations replenish until the district's boss dies, then stop; survivors stay.
  Boss/cleared state per level and in `you.props`; hero panel "Where you are" shows it.
- Stairs: only the last map's down stairs is described as "stairwell down to Floor N"; the others are
  "passage on to <district>". Floor transitions announced by the System; district intro on arrival.
- Scavengers (rats, jackals, hounds, necrophages, hogs, gnoll boudas, etc.) walk to abandoned corpses and devour them; corpses are harvested
  for crafting materials at workbenches.
- Reward boxes (`dce-reward.cc`): 6 grades × categories (Adventurer, Weapon, Ranged Weapon, Apparel, Magic,
  Skill, Crafting, Engineering, Companion, Quest, Boss, deed-specific). Contents rolled when awarded and stored
  in the box; opening delivers everything (items, gold, skill potions, spells, recipes, upgrades); no choice
  menu. Open only in a safe room (one or all); cannot be dropped or sold; destroyed on death; box gear
  uncursed; what does not fit stays in the opened box ("N waiting") across saves. Assignments per task:
  first kill and first descent route Bronze Adventurer; stronger foe Gold box by kill method; deliberate trap
  kill Engineering; boss ranks Bronze→Legendary Boss. Rewards for unknown potions/scrolls, low HP and full
  clears removed; several achievements pay knowledge or nothing.
- Safe rooms (`dce-saferoom.cc`): marked protected area (sanctuary flag) incl. its door; hostiles do not
  enter or follow; no attacks or offensive effects across the boundary; no auto-heal. Facilities: bed (rest),
  healer, workbench (craft/upgrade), merchant, guide (explains box opening, crafting, companions, guild when
  relevant; topics on request), Floor 3 guild (earned race/class choice, adds to existing skills).
- Advancement (`dce-advance.cc`): skill potion (+1 named skill, permanent); tome (spell learned on pickup,
  tome crumbles); spell scroll (one cast, teaches nothing); equipment skill bonus (ring of the Brawler +3
  Unarmed Combat, counted only while worn, applies to unarmed attacks); equipment-granted spell (gone on
  removal unless learned); recipes; upgrade components.
- Companions (`dce-companion.cc`): bonding treat calms then bonds a non-hostile eligible creature; companion
  level 1, advances from its kills (player gets XP), abilities by level; companion carrier carries it between
  major floors; strays in ordinary populations.
- System (`dsystem.cc`): arrival lottery removed; reacts to first discoveries, exceptional victories, trap and
  companion kills (kill attribution for deliberate traps/indirect kills), boss encounters, crafting, quests,
  floor transitions. Player trap kits (spike trap). Optional challenge pits: survive a wave, then accept a
  bigger wave for a better reward or leave with what was earned.
Verified (2026-12-12, native debug build of cecd720, `tools/playtest/run_crawler.py <crawl> [scenario…]`; set-up by
wizard Lua, the tested action by ordinary keys): full suite 99/99 (firearms 5, boxes 13, fullpack 5, saferoom 10,
skills 2, brawler 5, trap 5, companion 9, arena 4, districts 13, magic 9, scavenger 2, settlement 9, rescue 4,
gensweep 2 = D:1–15 × 4 seeds by stairs with no Lua/builder errors and 16 of 17 districts seen, explorestop 2 =
auto-explore stops inside a safe room when a box waits). `pnpm typecheck`, `pnpm test` (64/64), wasm + web build
and `python3 tools/check-sources.py --fetch` pass; CI "Web build" succeeded for each push. `test/crawler_gen.lua`
predates districts (superseded by gensweep).
Browser (local `pnpm preview` of this branch's build, `tools/playtest/browser.cjs`, Playwright Chromium; phone =
Pixel 7 emulation with touch; scripted explore/auto-fight bot, 12 runs over the last 3 builds): no page errors in
any run; district named on arrival and in the HUD ("Floor 1 · Goblin Warrens"); First Blood box into the pack; box
opened from its bag card inside a safe room delivering everything (e.g. heal wounds, curing, teleportation, +2
buckler) on desktop (Minotaur Fighter, Gnoll, Human) and phone (Troll Brigand, Gnoll); neighborhood bosses killed
and announced; travel into a second and third district; "Way Down: Floor 1" found (phone).
Not verified in the browser: descent to Floor 2 (bots die or stall on Floor 1: they charge every boss, rest while
poisoned, and cannot get past a visible stationary hostile); Floors 2–5, companions, arena, Floor 3 guild and
settlements are verified in the console suite only. The CI preview `site-ccr-0600f8b0-anwqul` built (Web build
success) but this session's network does not allow that host, so it was not opened.
Not verified / open:
- Real phones. Research documents (K125–133, DCC-22..28, Floor sections) are not in this repository; this
  work follows the task text only.
- Escalate: Floor 3 guild race/class choice coexists with the start-screen species/background choice; country
  boss never placed (only 5 floors); district links are linear (one passage each way); Floor 3 quests are the
  existing settlement/rescue/raider ones; spells granted by equipment use spell levels.
- Saves from `ccr-39aaadc0-8y0edn` load (minor bump) but levels generated there have no districts or safe rooms.

## Gameplay expansion branch `ccr-39aaadc0-8y0edn` (base of the branch above; its arrival interventions and choose-one boxes are replaced there)
Implemented (engine code in `crawl-ref/source/dsystem.cc` unless named):
- Regions: 7 vaults in `dat/des/crawler/regions.des` (Flooded Concourse, Overgrown Ruins, Crawler Settlement,
  Raider Camp, Fungal Cavern, Abandoned Laboratory, Scrapyard), tag `crawler_region`, ordinary D:2–14 generation,
  several entrances each; entering one announces "Region discovered" (counts toward achievements).
- Firearms (`item-prop.cc`, `throw.cc`, `ranged-attack.cc`): pistol, shotgun (point-blank bonus + knockback,
  falls off with range), auto rifle (3-round burst), plasma rifle (pierces); loud noise per shot. Monsters carry
  and use them (`mon-gear.cc`); dropped guns are usable.
- Enemies (`dat/mons/*.yaml`, `mon-pick-data.h`, bands): scrap drone, sentry turret, desperate crawler, raider
  chief (+raider band), mutant hulk, glowing mutant, shredder bot, settler, captive crawler.
- System: 22 achievements for accomplishments (no kill counters), each claimed once (stored in the save);
  reward boxes (cardboard/steel/gilded/prismatic) with contents rolled when the box is made, chosen from a
  menu, cancel keeps the box; arrival interventions (heal, supply drop, map leak, hostile "guests", gold fee,
  spotlight noise, mutation gift, audience vote buff/slow). Hero panel lists achievements (phone + desktop).
- Inhabitants: settlements (neutral settlers + named shops); attacking a settler turns the settlement hostile
  and closes its shops for good; caged captives freed by standing next to the cage once guards are gone
  (become allies, or leave a box for characters who cannot have allies).
- 5 named artefacts (`art-data.txt`): Grandpa's service pistol, Party Cannon, prototype XR-9, bathrobe of
  Unbothered Comfort, foam fingers of Fandom. Art: `tools/art/make-tiles.py`.
- Save format: enums appended; `TAG_MINOR_CRAWLER_EXPANSION`; `MAX_SUBTYPES` 60→64.
Verified (2026-12-11):
- Generation (`crawl -test crawler_gen`, debug native build): 144 levels D:2–13 → all 7 regions placed
  naturally (88 placements), all 9 new monsters generated, each region force-places cleanly.
- Console play (`tools/playtest/run_crawler.py`, 5 species/backgrounds): 31/31 checks: each gun fires as
  designed; achievements award once; box cancel/save/reload keeps identical contents; settlement betrayal
  persists after reload; rescue; System interventions during a 6-floor stair descent.
- Browser (`tools/playtest/browser.cjs`, local build and the branch preview, Playwright Chromium, phone =
  Pixel 7 emulation with touch, desktop = 1366×850; builds Gargoyle Fighter, Troll Brigand, Octopode/Human
  Hunter, Minotaur Fighter, Merfolk Gladiator): no page errors; character creation; System greeting at start;
  First Blood awards a box into the pack; hero panel lists achievements; box opened from its bag card → choice
  menu → item taken into the pack (phone and desktop); D:1→D:2 by ordinary play; scrap drone met in play.
  Title "Working Title" on launcher, header and tab.
Not verified / limitations (this branch):
- Real phones. Bots are weak fighters and usually die on D:1–3 to ordinary DCSS monsters, so regions, guns and
  later System interventions were verified in the console suite, not in browser play.
- No new species or body types in this pass; no new starting class (by design).
- Regions place on about 60% of D:2–13 levels in the generation test; may want tuning after playtest.
- A missed shot at a settler is not treated as betrayal; only hits are.
- Engine win condition is still DCSS's Orb; branch names and most item/monster text are still DCSS's.
- Look: new tiles are recoloured/redrawn DCSS-style 32×32 art; no wider visual overhaul yet.
- Save version bumped (enums appended, `TAG_MINOR_CRAWLER_EXPANSION`): production cannot load branch saves; loading a
  production save in this branch is not tested. Each address keeps its own saves.

## Verified on the live preview (Playwright Chromium; "phone" = Pixel 7 emulation with touch, "desktop" = 1366×850)
| Check | Phone | Desktop |
|---|---|---|
| Start screen loads (cold) | 3–6 s | 6 s |
| Character creation | PASS (taps) | PASS (clicks) |
| Movement, turns pass | PASS | PASS |
| Inventory opens, lists kit | PASS | PASS |
| Equipment: unwield + re-wield weapon | PASS | PASS |
| Save (Shift+S), page reload, resume at same turn/HP/depth | PASS | PASS |
| Auto-explore | PASS | PASS |
| Combat (auto-fight and direct attacks; kills logged) | PASS | PASS |
| Stairs: Dungeon:1 → Dungeon:2 | PASS | PASS |
| Death → start screen "Your character has died" | PASS (2026-12-11: production, Fighter and Hunter) | PASS |
| New game after death | PASS (same runs) | PASS |
| Page errors | none | none |

Save isolation (one persistent phone browser profile): a save made on the preview's stable address is listed
there after the browser is closed and reopened; the same build's one-off hash address lists nothing.

## Not verified / limitations
- Real Android phones; iPhone/Safari (no evidence either way); Firefox; offline mode after first load.
- Combat/stairs were tested by scripted auto-explore, auto-fight and travel, not by hand-steered play.
- Previews whose branch names produce the same slug share one address and its saves.
- Deleting a branch from a Claude session is refused by GitHub's proxy; stale test branches `actions-check`,
  `docs/align-directives`, `site-docs-align-directives` remain until deleted on GitHub.

## Provenance check (`tools/check-sources.py`)
- Compares files with donor trees at the commit pinned in SOURCES.md (Git tree data, not a donor checkout);
  `--staged` reads SOURCES.md and files from the index; checks the whole snapshot, so staged renames are
  covered. Without `--fetch`, a donor whose pinned commit is not available locally is reported INCOMPLETE
  (exit 0, never "passed"); `--fetch` and CI fetch it (trees only, cached in `.git/check-sources-donors.git`)
  and fail if they cannot. Modified or partial copies are not detected (reviewer's job).
- Tests: `python3 tools/test_check_sources.py` (offline; also run by "Web build").

## Owner-only settings (not blockers)
- Optional: make the "Web build" check required for merging into `main` (GitHub branch protection).

## Open questions for the owner
- Game name (replaces "Working Title").
