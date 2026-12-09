# SOURCES

Every piece of code, data or art that came from somewhere else is logged here **before** it is committed.
`tools/check-sources.py` (pre-commit hook and CI) fails if a file identical to a donor file is not covered by
a "Paths here" entry, or if an entry matches no file. Partial copies are the reviewer's job (AGENTS.md).

License rules (CLAUDE.md "LICENSE"): the game is GPL-2.0-or-later. OK to copy: GPL-2.0(-or-later), compatible
LGPL, MIT, BSD, zlib, ISC, public domain / CC0, OFL (fonts, as separate files). CC BY-SA 3.0: reimplement only,
never copy. GPL-3.0-only, Apache-2.0, CC BY-SA 4.0 and AGPL: flag for the owner's authorization and a
compatibility review; no copying until then. Unknown or non-commercial licences: do not copy. Never copy
anything from the Dungeon Crawler Carl books or their adaptations.

## Donor repositories

- Dungeon Crawl Stone Soup — Repo: https://github.com/crawl/crawl @ 1eebc1a2892e1c89776a0d7a10691f8dac8d9796 (tag 0.34.1)
- Rogue Archive — Repo: https://github.com/jackhale98/rogue_archive @ a7d7b8ae9fa9b5f09dc6eeff1d97f71375a6ecea
- Super Dungeon Crawl — Repo: https://github.com/vimuston/super-dungeon-crawl @ cf2146814dc768c997ddd83f3f63a7154fc37ff1

## Log

| Source | Paths here | License | What we took | Changed? |
|---|---|---|---|---|
| Dungeon Crawl Stone Soup 0.34.1 (fork base) | `crawl-ref/` `.github/ISSUE_TEMPLATE/` `.github/workflows/ci.yml` `.github/workflows/deps.py` `.github/workflows/debian_changelog.py` `README.md` `LICENSE` `SECURITY.md` `codecov.yml` `.gitmodules` `.mailmap` `.gitignore` | GPL-2.0-or-later (with MIT/BSD/CC0 parts listed in `crawl-ref/docs/license/`) | The whole game: engine, data, tiles, WebTiles client | `ci.yml` set to manual-only (it notifies upstream's IRC) |
| Rogue Archive (DCSS port) | `web/games/dcss/` | GPL-2.0-or-later (SPDX headers in the files) | WebAssembly platform layer (socket → Web Worker), curses/backtrace stubs, WebTiles client host page, touch/phone adapter, conformance tests | `scripts/build.sh` builds from this repo instead of cloning upstream |
| Rogue Archive (shell) | `web/apps/` `web/packages/` `web/tools/` `web/e2e/` `web/licenses/` `web/package.json` `web/pnpm-lock.yaml` `web/pnpm-workspace.yaml` `web/tsconfig.base.json` `web/tsconfig.json` `web/vitest.config.ts` `web/eslint.config.js` `web/playwright.config.ts` `web/.prettierrc.json` `web/.prettierignore` `web/.editorconfig` `web/.gitignore` | MIT (Copyright 2026 Rogue Archive contributors; text in `web/licenses/ROGUE-ARCHIVE-LICENSE.txt`) | Web app shell (React + Vite): start screen, saves export/import, settings, offline cache, touch dock | Trimmed to this game only; brand name and logo replaced with a placeholder; home page opens the game |
| Rogue Archive (catalog) | `web/games/catalog.json` | MIT | Game description entry for DCSS | Other games removed |
| Super Dungeon Crawl `patches/webtiles-spells.patch`, `patches/webtiles-abilities.patch` | `crawl-ref/source/tileweb.cc` | GPL-2.0-or-later (repo `LICENSE` + `NOTICE`: `patches/` is the project's original work, GPL-2.0-or-later) | Approach and field set for sending the spell and ability lists in the WebTiles `player` message (key, name, fail, MP, usable, tile, texture) | Rewritten into one `ui` object with extra fields (schools, level, power, range, ability cost, god flag); own signature/send-on-change mechanism; skills, items, floor and control messages are our own |

## Consulted, nothing copied (Milestone 03 interface research)

- Polished Crawl https://github.com/vittis/polished-crawl @ f1802e367c5a120cff7a39402c2d1aad78ac0979 — AGPL-3.0-or-later
  (its `engine/` patches GPL-2.0-or-later): architecture reference only.
- PocketZot https://github.com/pocketzot/pocketzot @ eef0077d5f9f5b5c73ec789a80c08d260ed6bf7d — AGPL-3.0: reference only.
- roguelike-browser-boilerplate https://github.com/chr15m/roguelike-browser-boilerplate @ 424ac4588c1e86a45b490ad67541506ac166897a — MIT: reference only.
- Super Dungeon Crawl's `overlay/` mobile client (`mobile.js`, `mobilemenus.js`, CSS) @ the commit above: reviewed, not copied.

## Milestone 04 research (sponsor–crawler adventure): consulted, nothing copied

Cloned outside the repo (`/home/user/donors/`), source read. No file or excerpt from these is in the repo; the
Kettleworks content, `dce.cc`, `dce.lua`, the sponsor story and the shell layers are original.

| Project @ commit | Licence | Looked at | Verdict |
|---|---|---|---|
| ddg00l/dcss-manager @ f9819c0054e7b5fddcaaee0f553ec2414662fafa | GPL-3.0-or-later | JS "manage DCSS characters" gacha/roster UI | Blocked for copying (GPL-3.0 would force a licence change); also not needed: a roster/economy is out of M04 scope |
| Ruin0x11/OpenNefia @ dbe3eaa38fb8730bc74007bf9734a54376429490, OpenNefia/OpenNefia @ d8410b3e59845312d557c321d3752531519e14f6 | MIT (code), but ports Elona content/assets of unclear provenance | Dialogue, quest and NPC-hire systems (Lua / C#) | Reference only: whole-engine systems, not adaptable to DCSS; asset provenance risk |
| DungeonCrawl-org/DungeonCrawlChili @ 7559859906788834f46109a3d98b294e32d39138 | GPL-2.0-or-later | Forced/placed vault patterns, fork changes | Pattern only (force an arrival vault); our hook is a small builder check in `dungeon.cc` |
| b-crawl/bcrawl @ d9800d219b5e0ab840c8065e44f875fa19dd63ff | GPL-2.0-or-later | Early-game changes, des files | Reference only; nothing matching sponsor or interactive-terrain needs |
| Bcadren/BcadrenCrawl @ 900a8a89d60599d804ed8667a6dd7af1213a90dc, damerell/crawl @ 197a2e2dcbb1f28755155536e773966bfc7f48cb, Hellmonk/bloatcrawl2 @ 763ebf1e5cce06ecc5c8b4b2a92b9c193eb09eac | GPL-2.0-or-later | Fork features (backgrounds, vault Lua, item ideas) | Reference only |
| Lake-Sam/StoneStew @ a267b72afb3e402c62bc94f3b61e48d906e580ec | GPL-2.0-or-later | NPC talk / quest patterns in a DCSS fork | Reference only (marker + Lua state pattern, which upstream DCSS already provides) |
| crawl/crawl master @ 852fe7fb8598569440e76e212df390a92d4f42bb | GPL-2.0-or-later | Newer Lua/dlua/marker APIs after 0.34.1 | No new trigger/interaction API to backport; we used 0.34.1's markers, triggerables and `dgn.persist` |
| chaosforgeorg/drl @ 1ee53deb59c299709f66e7f537f4ea533eac415c | Code GPL-2.0-only; art/sound CC BY-SA 4.0 | Lua level events, environmental hazards | Reference only; art blocked (CC BY-SA 4.0 → flag); code is Pascal, not reusable here |
| cataclysmbnteam/Cataclysm-BN @ 453e41a7e0a8bef545fe1e928cd6ecb8a6dd333d | CC BY-SA 3.0 | Mission / faction / NPC-recruit data patterns | Reimplement-only licence; ideas only (faction standing that changes later offers) |
| vittis/polished-crawl @ f1802e367c5a120cff7a39402c2d1aad78ac0979 | AGPL-3.0-or-later | Presentation benchmark: palette, vignette, type, feedback | Blocked for copying (AGPL → flag); our styling is our own |
| vimuston/super-dungeon-crawl @ cf2146814dc768c997ddd83f3f63a7154fc37ff1 | GPL-2.0-or-later | `overlay/` effects kit (screen flash, shake, combat numbers) | Compatible and adaptable; not used in M04 (our feedback layer is small); candidate for a later presentation pass |
| inkle/ink @ 4011b8c0a01828c61dd2331613c1038a3a5f294b, y-lohse/inkjs @ 827f5f53168b079a4e4f8641f0b07d50be588d39 | MIT | Narrative scripting language and JS runtime/compiler | **Used** (npm `inkjs`, below) for the sponsor's office scenes |
| KilledByAPixel/ZzFX @ ac5a4727a44e5506a12f7340087e0b889cfd69dc | MIT | Tiny synthesized sound effects | **Used** (npm `zzfx`, below); the sound presets in `sfx.ts` are our own parameters |
| Calinou/kenney-interface-sounds @ 4596a49eaf5a533948d49a47467f606bcdea70ff | CC0 | UI sound samples | Compatible; not used (synthesized sounds kept the download small) |
| google/fonts @ 1179807583d55291a13604e30b6affd988d08bb4 | OFL-1.1 (per family) | Display faces | Not added in M04; Special Elite there is Apache-2.0 (flag) |

## Milestone 05 research (sponsorship, backgrounds, water + electricity): consulted, nothing copied

Cloned outside the repo (`/home/user/donors/`), source read. Question: is there a mature, licence-compatible
implementation of electricity conducting through water (or of temporary-water + lightning interplay) to reuse
for the Kettleworks? None compatible exists; the conduction in `dce.cc` (8-way flood fill over water cells,
distance falloff, DCSS's own `resist_adjust_damage`) is original. Sponsorship/background mechanics are original
adaptations of the DCC reference (D20); no text or expression from the books is used.

| Project @ commit | Licence | Looked at | Verdict |
|---|---|---|---|
| crawl/crawl master @ 852fe7fb8598569440e76e212df390a92d4f42bb | GPL-2.0-or-later | Phial of Floods / lightning rod / thunderbolt / `AF_CONTAM_WATER` temp water after 0.34.1 | No changes to backport; 0.34.1's `create_feat_splash`, `temp_change_terrain` and `cast_thunderbolt` are used as they are |
| b-crawl/bcrawl @ d9800d219b5e0ab840c8065e44f875fa19dd63ff, Hellmonk/hellcrawl @ 1886dd7e54ed54f9cfa2baff6c7f3b7d5ef9a806, DungeonCrawl-org/DungeonCrawlChili @ 7559859906788834f46109a3d98b294e32d39138 | GPL-2.0-or-later | Water/electric interactions, backgrounds in forks | Nothing matching (no water conduction; backgrounds are ordinary jobs) |
| 00-Evan/shattered-pixel-dungeon @ 0fbf411d7e785c4cd99e2459d5361e2c534d65f6 | GPL-3.0-or-later | `Electricity.java` (current spreads 4-way through water) | Closest design precedent; **blocked for copying** (GPL-3.0 → flag); idea only, re-designed for DCSS |
| tmewett/BrogueCE @ 66231522a04d5fc71f91e338582e295b1c680ab7 | AGPL-3.0-or-later | Terrain promotion / dungeon features (flooding, machines) | Blocked for copying (AGPL → flag); reference only, no electricity-in-water system there |
| NetHack/NetHack @ 88bd60674cd8e4e57ef7d8805c732da21f02ddc2 | NetHack General Public License | Pools, wands of lightning | Not GPL-compatible for copying; no conduction system |
| CleverRaven/Cataclysm-DDA @ 3ff137a3df4be4bf2e288d1642802847c3c0861e | CC BY-SA 3.0 | Electricity fields, professions with skills/kit | Reimplement-only licence; ideas only (Earth professions with skills, kit and knowledge) |

Playtest-readiness pass (D21), recognition of machinery / live water / hazards: searched for reusable art and
effects before making any. Used only the game's own in-tree DCSS 0.34.1 assets and effects (already GPL,
already in the repo; no copy, no new file): feature tiles `dngn_enigmatic_dynamo`, `dngn_nascence_circuit`,
`fiery_conduit`, `icy_conduit`, `dngn_mystic_cage`, `dngn_lectern` applied through vault `TILE:`/`COLOUR:` and
`dgn.tile_feat_changed` (the mechanism DCSS's own `vault_metal_statue_setup` uses); clouds `sparks`
(CLOUD_ELECTRICITY), `steam`, `thin mist`. No external donor needed; nothing added to the provenance log.

## Libraries bundled into the website (installed by pnpm, not stored here)

| Package | License |
|---|---|
| react, react-dom | MIT |
| @fontsource-variable/fraunces, @fontsource-variable/ibm-plex-sans, @fontsource/ibm-plex-mono | OFL-1.1 (fonts) |
| inkjs 2.4.0 (runtime; `inkjs/full` compiler used at build/test time only) | MIT |
| zzfx 1.4.0 | MIT |
| Emscripten runtime and libc/libc++ (compiled in) | MIT / NCSA / Apache-2.0 WITH LLVM-exception |
