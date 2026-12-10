# Crawler content expansion — engineering path (2026-12-10)

Investigation + disposable experiment. Lead engineer → game director (ChatGPT), reviewer (Codex).
Base: `main` 6d7af98 (unmodified DCSS 0.34.1, `TAG_MAJOR_VERSION` 34). Source refs are `crawl-ref/source/…` on
`main` unless stated. Fixture: `tools/content-probe/content-probe.patch` (35 files, +208/−2) — engineering test
content, not designs; not applied on any pushed branch; production untouched. Prior work: G3 report recovered to
`docs/engineering/G3-feasibility.md` (deeds, acquirement-style rewards, residents; it did not test content additions).

## 1. Verdict
DCSS is a good chassis for broad fantasy/sci-fi content **without a new framework**. Six of seven representative
content types were added with data plus a few lines of table/switch C++, and worked natively, in the browser
(desktop + Pixel 7 emulation) and across save/reload. The real constraints are not mechanics but a handful of
**hard caps and hidden registration points**, all now known (§4). The one area that is genuinely engine work is
anything needing **new behaviour** (new skill, new ability effect, new species mechanic, new spell effect beyond the
generic zap/beam engine). Firearms need no new mechanics: DCSS launchers are ammo-less ranged weapons on the
Ranged Weapons skill, and a hand cannon already exists.

## 2. Content types: cost and path (verified = fixture built and exercised)

| Content | Path | Cost (fixture) | Status |
|---|---|---|---|
| **Background** (class) | `dat/jobs/*.yaml` (stats, kit as vault item specs, skills, starting spells) + enum line in `util/job-gen/job-type-header.txt` with `create_enum: false` + **one line in `newgame.cc` `jobs_order` (:1115)** + 2-letter icon PNG + 2 `dc-gui.txt` lines + 1 `tilepick.cc` case | ~24 YAML + ~6 C++/list lines | Verified |
| **Species** | `dat/species/*.yaml` (aptitudes incl. `false` = can't train, innate mutations by XL, fake mutations, size, flags) + enum line in `util/species-gen/species-type-header.txt` + base doll PNG + `dc-player.txt` + icon (`dc-gui.txt`, composable from existing parts) + 3 `tilepick*.cc` cases | ~35 YAML + ~8 lines | Verified |
| Species with **new mechanics** | new mutations (`mutation-data.h` + effect code) or `SP_` checks scattered through C++ (Coglin: 16 sites) | Engine work | Read only |
| **Weapon variant / named item** | unrandart in `art-data.txt` (base type, brand, plus, props, name, description, own tile; optional C++ hooks in `art-func.h` e.g. `launch`) | ~13 lines + PNG | Verified |
| **New weapon type** (e.g. a gun class) | enum + `Weapon_prop` row (`item-prop.cc`) + projectile name (`launched_projectile_name`) + noise case (`throw.cc` `_throw_noise`, which `die()`s on unknown launchers :549) + item/hand/projectile tiles + **`MAX_SUBTYPES` raise** (§4.1) | ~25 C++ lines + PNGs | Verified |
| **Spell** (bolt/beam type) | `spell-type.h`, `spl-data.h` row, `zap-type.h`, `zap-data.h` row (damage/to-hit dice, beam flavour e.g. electricity), `spl-zap.cc` map + **registration** (book in `book-data.h`, or `_player_nonbook_spells` `spl-book.cc:240`) | ~30 table lines | Verified |
| Spell with new effect | `spl-cast.cc` switch + implementation | Engine work | Read only |
| **Monster** | `dat/mons/*.yaml` (stats, attacks with flavours, resists, flags, spellbook enum) + enum line in `monster-type.h` + PNG + `dc-mon.txt` **before `MCACHE_START`** (§4.4); random spawning additionally needs `mon-pick-data.h` | ~17 YAML + 2 lines | Verified |
| Monster spells/AI | spellbook rows in `mon-spell.h`; behaviour in `mon-cast.cc` | Table / engine | Read only |
| **Vault-level reskin** | `MONS: goblin name:x n_rpl tile:mons_y` (also `spells:`, `hd:` etc., `mapdef.cc:4099-4140`); `ITEM:` specs incl. unrands by name | Data only | Verified (name + tile) |
| Encounter/level content | `.des` vaults + Lua | Data | Verified (fixture vault) |
| Transformations | `dat/forms/*.yaml` (stats, resists, AC, melds, fake/bad muts) + talisman; behaviour C++ | Data + C++ | Read only |
| Evoked devices (tech gadgets) | wands = zap table (same as spells); misc evokers/gizmos are C++ | Table / engine | Read only |
| **Skill** (e.g. Firearms) | `skill_type` uses positional ranges (`SK_FIRST_WEAPON..SK_LAST_WEAPON`, magic schools contiguous; `skill-type.h`): cannot simply append a weapon skill. Options: reuse Ranged Weapons (free), or repurpose a retired in-range slot (`SK_SLINGS`/`SK_CROSSBOWS`, legacy under tag 34) touching `skills.cc` tables, aptitude keys, save fixups | Engine work | Read only |
| **Ability** | `ability.cc` table + ≥3 switch sites + enum | Engine work (small–medium) | Read only |
| Descriptions | `dat/descript/*.txt` keyed by name | Data | Verified |
| Interface (M03 branch) | Engine-driven: spells, abilities, skills, items with names/tiles come from `tileweb.cc`; only object **classes** are hardcoded (`ui-data.ts` `BAG_CATEGORIES`) | None for new subtypes | Read only |

## 3. Test results (actual)

Native console build (`make -j4 WIZARD=y TILES=`), baseline worktree (`main`) and fixture worktree:
| Check | Result |
|---|---|
| Fixture compiles | PASS after 3 fixes found by the build itself: job enum duplicated (auto-generated, §4.3); `COMPILE_CHECK(NUM_WEAPONS < MAX_SUBTYPES)` (`item-name.cc:1971`, §4.1); startup ASSERT "Probe Laser is not declared as a monster spell but is not a player spell" (`spl-util.cc:137`) |
| New game as Probe Synth / Probe Gunner (`probe.py`, seed 7) | PASS: "Welcome, probe the Probe Synth Probe Gunner"; title "the Shooter"; kit pistol + armour; rElec mutation + fake mutation shown |
| Test vault on D:1 | PASS: test raider, probe drone, probe pistol, +4 hand cannon "Probe Plasma Caster" {elec} |
| Fire new weapon | PASS: "You shoot an energy pellet. The energy pellet hits the probe drone." |
| Memorise + cast new spell | PASS: "The laser beam hits the probe drone! You destroy the probe drone!" (miscast at 45% also seen) |
| Save → reload | PASS: species, background, title, kit, spell, mutations identical in character dumps |
| Old saves (Human Hunter, Coglin Fighter made by unmodified build) load in fixture build | PASS ×2 (after `MAX_SUBTYPES` 60→64 and all enum appends) |
| Fixture save loaded by unmodified build | Crashes: `ASSERT(species::is_valid(you.species))` `tags.cc:3005` (expected direction; see §4.5) |
| "Nothing quivered" after reload | Same on baseline Hunter → upstream behaviour, not caused by fixtures |

Browser (WebAssembly build of the fixture, `pnpm build:dcss && pnpm build`, served by `pnpm preview`; Playwright
Chromium; `browser.cjs`, seed 7):
| Check | Desktop 1366×850 | Pixel 7 |
|---|---|---|
| Species listed with its own sprite (letters continue past z to A, B) | PASS | PASS |
| Background listed | FAIL → PASS after `newgame.cc` line (§4.2) | PASS |
| Character created, pistol in inventory with own item tile | PASS | PASS |
| Combat with pistol ("You shoot an energy pellet… You kill the gnoll!") | PASS (observed) | not checked |
| Drone in view; client tile index = `MONS_PROBE_DRONE` | PASS; drew as wrong sprite until moved before `MCACHE_START` (§4.4), then correct | PASS (index) |
| Unrand on floor with own tile | PASS | not checked |
| Vault `tile:` reskin of a goblin shows drone sprite | PASS | not checked |
| Save, page reload, Continue: same character + kit | PASS | PASS |
| Page errors | none | none |
| Old save from **production** (Human Hunter, unmodified) → Export → Import into fixture build → Continue | PASS: same species/title/XL/turn/place, "Welcome back", no page errors; player sprite visually unchanged | not run |

Not tested: real phones; fixture on a Cloudflare preview (not deployed: only this session's branch may be pushed);
abilities, skills, forms, mutations, random monster spawning, monster use of new spells, raising `MAX_UNRANDARTS`;
M03 interface with fixtures (M03 unmerged); performance.

## 4. Limits and traps (each verified unless marked)

1. **Weapon types are full.** `NUM_WEAPONS` = 59, `MAX_SUBTYPES` = 60 (`defines.h:65`) because save-format 34 keeps 12
   legacy weapon slots (47 without them). Any new weapon type needs `MAX_SUBTYPES` raised. Save code writes the count and reads with it
   (`tags.cc:2021`, `:5013-5141`), so old saves load (tested 60→64). Headroom elsewhere (measured): armour 43,
   jewellery 51, potions 32, wands 26, scrolls 28, misc 31, talismans 22, staves 13, missiles 11 (all vs 60);
   species 47 (byte), jobs 33/100, monsters 795/1000, spells 511, zaps 195, abilities 1507, mutations 248.
2. **Background menu is hardcoded** (`newgame.cc:1115 jobs_order`); the generated `job-groups.h` is unused. Inserting
   a background re-letters every later one. Layout is 3 fixed columns (~11 rows): a large class roster needs a menu
   change (small C++), and the M03/touch new-game flow should be checked with it. Species menu is generated.
3. **Enum ordering = save format.** Jobs default to `create_enum: true` (`util/job-gen.py:93`), which emits enums in
   **filename order** — a later file sorting earlier would renumber jobs in existing saves. Rule: `create_enum: false`
   + append to the header (as upstream does). Species already default to false. Monsters/weapons/spells/zaps: append
   only, before `NUM_*`.
4. **Monster tiles must precede `MCACHE_START`** in `rltiles/dc-mon.txt` (:1551). The web client treats any index at
   or after it as a composite "doll" (`webserver/game_data/static/cell_renderer.js:338`): appended at the end, the
   drone drew as a white humanoid although its index and sprite sheet were correct. The console build never compiles
   tile code, so **only the web build validates tile edits**.
5. **Forward compatibility.** A save using new content crashes older builds (assert, not a message). Relevant to
   preview→production save import and to any rollback. Rule: bump `TAG_MINOR_VERSION` (`tag-version.h`) whenever a
   change adds saved enum values; older builds then refuse with "This save is from a newer version" (`files.cc:3684`,
   code-read). No upgrade path is needed for pure appends.
6. **Player spells must be registered** (book or `_player_nonbook_spells`), or startup asserts.
7. **Unrandarts: 8 free slots** (`NUM_UNRANDARTS` 142, `MAX_UNRANDARTS` 150, `defines.h:193`). Raising it to ≤255 is
   read-count based on load (`tags.cc:5081-5093`) — code-read, not tested.
8. **Doll sprite indices shift** when any tile is added before the player base list: `you.props["doll_base"]` stores
   an absolute tile index, guarded by `is_player_tile` (`tilepick-p.cc:610`) → at worst a cosmetic variant change on
   old saves. Not visible in the one browser case tested.
9. **Hidden per-type switches.** Most enumerations also appear in switches with a fatal default (e.g. `_throw_noise`
   `die()`, species icon default `TILEP_ERROR`, player shadow `TILEP_MONS_PROGRAM_BUG`). Build + run the new-game
   screen and a use of each new thing; a grep for a sibling enum (`grep -rn WPN_HAND_CANNON`) lists the sites.
10. **Art.** Fixture PNGs are placeholders. DCSS's own tiles are mostly CC0 (`LICENSE`), so editing/recolouring them is
    licence-safe. No CC0 32×32 sci-fi set was confirmed (one OpenGameArt sci-fi creature set is CC-BY: credit needed;
    others unverified). The connected PixelLab generator is a paid service: owner approval before use.

## 5. Recommended approach
1. **Stay inside DCSS's own content pipeline**; no generic framework. A new content item = YAML/table row +
   registration lines + tile + description, following the fixture as a checklist (`tools/content-probe/README.md`).
2. **Firearms**: first as unrandarts/reskins of launchers (data only), then a small set of new launcher types once the
   design needs distinct base stats (each ~25 C++ lines; raise `MAX_SUBTYPES` once, to 64 or more). Keep Ranged
   Weapons as the skill unless design proves a separate skill is worth an engine change.
3. **Tech/energy powers**: zap-table spells and wands cover bolts/beams/explosions with resist-checked flavours
   (electricity, fire, cold, acid, plain damage) at table cost; new effects are per-spell C++.
4. **Alien species**: YAML for stats/aptitudes/innate mutations; budget C++ only for genuinely new body mechanics.
5. **Classes**: YAML backgrounds; plan the background-menu change before adding more than a few.
6. **Monsters**: YAML + tile + spawn table; vault `name:`/`tile:` overrides for cheap variants and set pieces.
7. **Process per content batch**: append-only enums; `TAG_MINOR` bump; web build (not just native) before merge;
   native `probe.py`-style script + `browser.cjs` + `browser-compat.cjs` (production save → new build) as the gate.
8. **Borrow before writing**: upstream DCSS trunk (same licence) is the first donor for new mechanics; log in
   SOURCES.md. No external DCSS fork with firearms/sci-fi content was found.

## 6. Decisions needed (game director / owner)
- Content roster (design). Engineering needs, per item, which row of §2 it falls in.
- Whether guns get a separate skill (engine work) or use Ranged Weapons (free).
- Art source: edited DCSS CC0 tiles, a credited CC-BY set, or the paid generator (owner: cost).
- Background-menu redesign scope once the class count grows (affects touch new-game flow).
