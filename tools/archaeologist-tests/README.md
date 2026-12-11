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
| `bot.py SRC NAME SPECIES BG SEED MAX_ACTIONS [STOP_XL [STOP_NEXT_PCT]]` | Crude autoplay (auto-fight, rest to full, auto-explore, travel down at full health; Delver travels up); prints JSON (death, XL, place, turns, skills); also makes the browser fixture. Too crude for balance conclusions |

## Browser (built site, e.g. `cd web && pnpm preview`, or a preview address)
Saves made after entering wizard mode cannot be loaded by the browser build (it has no wizard mode: ASSERT
on ability 10000 in `tags.cc`, inherited), so the browser fixture comes from ordinary play:
`bot.py SRC fx33 Human Archaeologist 33 3000 4 70` (no wizard mode) stops at XL4 with ≥70% progress and saves
`SRC/saves/fx33.cs`.

| Script | Checks |
|---|---|
| `browser-ac.cjs BASE_URL OUTDIR phone\|desktop SRC/saves/fx33.cs` | New Human Archaeologist through the new-game screens (taps on phone), description, kit, tome description, explore/fight, descend by ordinary stairs (explore, travel `G >`; scroll of revelation if the stairs stay unfound; melee an adjacent hostile when autofight refuses at low HP, the guard itself unchanged), save, page reload, continue (a new character if one dies); then the imported save: play to XL5, unlock message, tome → scroll of acquirement, menu, cancel, same choices after cancel and after save + page reload, acquire, pick up, inspect, use (wear/wield/put on/read), play on to XL6 or beyond: no second reward after save + reload (fails unless XL6+ is actually reached); no page errors. Screenshots and `results.json` in OUTDIR |
| `phone-soak.cjs BASE_URL OUTDIR PREFIX BG ACTIONS` | Repeated games with ordinary touch play plus the inputs of the owner's Android crash report: Fight/Throw/Quaff tap bursts while "too injured to fight recklessly", dart throws, map taps and long-presses. Logs the game's own error lines; exit 1 on a crash or page error. `games.json` (XL/depth/turns per game) doubles as a rough background comparison |
| `crash-report.cjs BASE_URL WIZARD_SAVE.cs OUTDIR` | Uses the inherited wizard-save ASSERT as a reliable crash: the crash screen must name the game's error (`ERROR in '<file>' at line N`), not only "Aborted()" |

(`phone` = Playwright Pixel 7 emulation; `desktop` = 1366×850, keys and clicks. Emulation is not a real phone.)
