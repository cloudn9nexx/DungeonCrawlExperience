# Experiment E01 test tools (Milestone 02)

Test-only scripts used to verify experiment E01 on its preview. Not part of the game or the site build.

Native (needs a wizard-enabled native build in a separate worktree, e.g. `/home/user/native`, `make -j4`
in `crawl-ref/source`, then `./crawl -builddb`; Python with `pexpect` and `pyte`):
- `crawl-ref/source/scripts/e01-gen.lua`: `./crawl -script e01-gen.lua <first-seed> <count>` — generation check.
- `fixture.py NAME SPECIES BACKGROUND SEED WEAPONKEY [hall] [XL]` — wizard-mode save on D:3 standing on the
  E01 resource, picked up; `hall` then moves the character into the guarded hall; `XL` sets the level.
  Writes `saves/NAME.cs`. `E01_CRAWL_SRC` = the native `crawl-ref/source`.

Browser (Playwright from the global install: `NODE_PATH=$(npm root -g) node <script>`; persistent browser
profiles under `E01_PROFILES`, which must end with `/`, default the OS temp dir):
- `import.cjs BASE PROFILE FILE.cs [phone]` — import a native save through Menu → Saved games → Import.
- `phone-e01.cjs BASE NAME [ITEM-REGEX]` — Pixel 7 taps: inventory, item description, look, aim + cancel,
  tap-on-map while aiming, real use, save from the menu, reload, resume (profile `prof-phone`).
- `desk-fx.cjs BASE NAME [LETTER] [PROFILE] [melee|cast]` — desktop keys from a fixture: use the item, try
  to retreat upstairs, save/reload, fight on.
- `run-e01.cjs BASE NAME SPECIESKEY JOBKEY [WEAPONKEY]` — new character, bot to D:3, look for the resource.
  `SEED=n` passes `-seed n` to the game (test-only argument injection into the worker start message).
- `lib.cjs`, `bot.cjs` — shared helpers. The bot fights with `autofight_stop=0` (test-only option).
