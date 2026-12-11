# archaeologist-tests — checks for the Archaeologist background (engineering tests)

Scripts that verified the Archaeologist experiment (branch `gameplay/archaeologist-discovery`). They follow the
content-extension test path of `tools/content-probe` (commit 58ec1e6, `docs/engineering/content-expansion.md`
there): native console build first, then the browser build, then save compatibility both ways.

Needs `pip install pexpect pyte` (native) and Playwright (browser; preinstalled in Claude's cloud sessions).

## Native (console build, wizard mode for potions of experience)
Build in a worktree separate from the WebAssembly build:
`cd crawl-ref/source && echo 0.34.1-x > util/release_ver && make -j4 WIZARD=y TILES=`; `SRC` = that directory.

| Script | Checks |
|---|---|
| `scenA.py SRC` then `scenA2.py SRC` | Tome carried: still a tome at XL4; at XL5 (potions of experience = normal level-up path) the unlock messages, tome → scroll of acquirement; read → menu, cancel keeps the scroll, same choices; save, reload, same choices; acquire, pick up; XL6–8: no second reward |
| `scenB.py SRC 1` then `scenB.py SRC 2` | Tome dropped at XL1; XL5 elsewhere → "remember the tome" message, nothing converted; save, reload; pick the tome up → converted once; drop and pick up the scroll → still one scroll |
| `scenC.py SRC` | Tome dropped and picked up again before XL5 stays a tome; converts at XL5 |
| `compat.py OLD new NAME SPECIES BG`, copy `OLD/saves/NAME.cs` to `NEW/saves/`, `compat.py NEW load NAME` | Saves of the unmodified build load in this build |
| `compat.py NEW new NAME Human Archaeologist`, copy to `OLD/saves/`, `oldload.py OLD NAME` | This build's saves are refused by older builds ("incompatible version"), not crashed |
| `bot.py SRC NAME SPECIES BG SEED MAX_ACTIONS [STOP_XL]` | Crude autoplay (auto-fight, rest, auto-explore, travel down; Delver travels up) for rough comparisons between backgrounds; prints JSON (death, XL, place, turns, skills) |

## Browser (built site, e.g. `cd web && pnpm preview`, or a preview address)
`mkweb.py SRC acweb` makes `SRC/saves/acweb.cs` (Human Archaeologist, XL4, tome + potions of experience).
`node browser-ac.cjs BASE_URL OUTDIR phone|desktop SRC/saves/acweb.cs`
(`phone` = Playwright Pixel 7 emulation, taps on the touch dock; `desktop` = 1366×850, keys and clicks):
new Human Archaeologist through the new-game screens, kit, tome description, explore/fight, descend, save, page
reload, continue; then the imported save: quaff to XL5, unlock, acquirement menu, cancel, same choices after
cancel and after save + page reload, acquire, pick up, one more level without a second reward; no page errors.
Screenshots and `results.json` go to OUTDIR.
