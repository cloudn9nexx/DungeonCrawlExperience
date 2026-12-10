# content-probe — engineering fixtures for content extension (EXPERIMENT, not a design)

One of each content type, added the way DCSS adds its own, plus the scripts that verified them.
Report: `docs/engineering/content-expansion.md`. Nothing here is built or deployed by default:
the patch is not applied on any pushed branch.

## content-probe.patch
`git diff --binary` against `main` 6d7af98 (35 files, +208/−2, five 32×32 PNGs drawn for this test).
Apply on a scratch worktree: `git apply tools/content-probe/content-probe.patch`.

| Fixture | Type | Files |
|---|---|---|
| Probe Synth | species | `dat/species/probe-synth.yaml`, enum line in `util/species-gen/species-type-header.txt`, `rltiles/player/base/probe_synth.png` + `dc-player.txt`, icon in `dc-gui.txt`, 3 cases in `tilepick.cc`/`tilepick-p.cc` |
| Probe Gunner | background | `dat/jobs/probe-gunner.yaml` (`create_enum: false`), enum line in `util/job-gen/job-type-header.txt`, menu entry in `newgame.cc` `jobs_order`, `rltiles/gui/backgrounds/PG.png` + `dc-gui.txt`, case in `tilepick.cc` |
| probe pistol | launcher weapon type | `WPN_PROBE_PISTOL` in `item-prop-enum.h`, row + projectile name in `item-prop.cc`, noise case in `throw.cc`, tiles in `tilepick.cc`/`tilepick-p.cc`/`dc-item.txt`, `MAX_SUBTYPES` 60→64 in `defines.h` |
| Probe Laser | zap spell | `spell-type.h`, `spl-data.h`, `zap-type.h`, `zap-data.h`, `spl-zap.cc`, `spl-book.cc` (`_player_nonbook_spells`) |
| probe drone | monster | `dat/mons/probe-drone.yaml`, enum line in `monster-type.h`, `rltiles/mon/probe/probe_drone.png` + `dc-mon.txt` (before `MCACHE_START`) |
| "Probe Plasma Caster" | unrandart | `art-data.txt` entry, `rltiles/item/weapon/artefact/probe_plasma.png` |
| content_probe_d1 | vault | `dat/des/probe/content_probe.des` (forces itself onto D:1; places all of the above + a goblin renamed/re-tiled by vault spec only) |
| descriptions | text | `dat/descript/{species,backgrounds,items,monsters,spells}.txt` |

## Scripts
- `term.py` — pty driver for the native console build (needs `pip install pexpect pyte`).
- `probe.py SRC new|reload [name]` — native end to end: create Probe Synth/Probe Gunner (seed 7, wizard),
  list vault contents, memorise + cast Probe Laser, fire the pistol at a drone, dump, save; `reload` loads and dumps.
- `compat.py SRC new NAME SPECIES BACKGROUND` / `compat.py SRC load NAME` — make a save with one build, load with another.
- `browser.cjs BASE NAME OUT [phone]` — Playwright on a built site: new-game menus, kit, explore D:1 (seed 7) until
  `SEEK` (default "probe drone") is in view, record the client's tile index, save, reload page, continue.
- `browser-compat.cjs OLD_URL NEW_URL NAME OUT` — save on an unmodified build, export, import into the fixture build, continue.

Build notes: native `cd crawl-ref/source && echo 0.34.1-x > util/release_ver && make -j4 WIZARD=y TILES=`
(console build does not compile tile code: only the web build validates `rltiles` edits). Web build needs the local
`0.34.1` tag (`git tag -a 0.34.1 1eebc1a… -m …`); use a separate worktree from any native build.
