// M05 playtest pass: early-survival sample. One fixed novice policy plays
// level 1 until it is fully explored, the crawler dies, or a turn cap:
//   adjacent hostile → attack it; hostile in view → auto-fight (DCSS refuses
//   below half HP; then wait for it to come); hurt and alone → rest;
//   badly hurt → drink a healing potion if carried; otherwise auto-explore.
// The same policy plays the Kettleworks (sponsored Earth crawlers) and an
// ordinary DCSS D:1 (control), so a bot weakness shows up in both, and a
// balance problem only in one.
// Usage: NODE_PATH=$(npm root -g) node tools/m05/survival.cjs BASE OUT CONFIG SEED [TURNS]
//   CONFIG: electrician | plumber | nurse (sponsored, Kettleworks)
//           Fighter | Wanderer | ... (plain "New character", Human, ordinary D:1)
// Prints one JSON line: {config, seed, result, turn, xl, hp, killer, kills}.
const fs = require("node:fs");
const { open, waitCtx, rpg, key } = require("../m03/lib.cjs");

const ROSTER = {
  electrician: "electrician-1",
  plumber: "plumber-2",
  nurse: "nurse-3",
};
const DIRS = {
  "-1,-1": "y",
  "0,-1": "k",
  "1,-1": "u",
  "-1,0": "h",
  "1,0": "l",
  "-1,1": "b",
  "0,1": "j",
  "1,1": "n",
};

async function frameEval(page, fn, arg) {
  const frame = await (
    await page.locator("iframe.dcss-client").elementHandle()
  ).contentFrame();
  return frame.evaluate(fn, arg);
}
/** Hostile monsters in view, relative to the player (WebTiles map knowledge). */
async function hostiles(page) {
  return frameEval(page, () => {
    const mk = window.require("game/map_knowledge");
    const p = window.require("game/player");
    const out = [];
    for (let dy = -7; dy <= 7; dy++)
      for (let dx = -7; dx <= 7; dx++) {
        if (!dx && !dy) continue;
        const cell = mk.get(p.pos.x + dx, p.pos.y + dy);
        const mon = cell && cell.mon;
        if (!mon || mon.att !== 0 || !mk.visible(cell)) continue;
        if (/plant|fungus|toadstool|bush|statue/.test(mon.name || "")) continue;
        out.push({ dx, dy, name: mon.name });
      }
    return out;
  });
}
const logText = (page) =>
  page.evaluate(() => window.__rogueArchive?.adapter.debug.text() ?? "");

(async () => {
  const [base, out, config, seedArg, turnsArg] = process.argv.slice(2);
  const seed = Number(seedArg);
  const maxTurns = Number(turnsArg ?? 2500);
  fs.mkdirSync(out, { recursive: true });
  const sponsored = config in ROSTER;
  const profile = `${out}/prof-${config}-${seed}`;
  fs.rmSync(profile, { recursive: true, force: true });
  const { ctx, browser, page } = await open(base, {
    profile,
    extraOpts: [`-seed ${seed}`],
  });
  const result = {
    config,
    seed,
    result: "error",
    turn: 0,
    xl: 1,
    hp: "",
    killer: "",
    minHp: 99,
    kills: 0,
  };
  try {
    const launcher = page.locator(".dcss-launcher");
    await launcher.waitFor({ timeout: 180000 });
    await page.waitForTimeout(800);
    if (sponsored) {
      await page.locator("[data-testid=dce-sponsor]").click();
      await page
        .locator("[data-testid=dce-hub]")
        .waitFor({ state: "visible", timeout: 10000 });
      await page.locator(`[data-testid=dce-pick-${ROSTER[config]}]`).click();
      await page.locator("[data-testid=dce-bid-above]").click();
      await page.locator("[data-testid=dce-gift-none]").click();
      await page.locator("[data-testid=dce-note-none]").click();
      await page.locator("[data-testid=dce-place-bid]").click();
      await page.waitForTimeout(400);
      const won = await page
        .locator("[data-testid=dce-result]")
        .first()
        .innerText();
      if (!/won the slot/.test(won)) throw new Error(`auction: ${won}`);
      await page.locator("[data-testid=dce-stake]").click();
    } else {
      await launcher.getByLabel("New character").fill(`S${seed}`);
      await launcher.getByRole("button", { name: "Start" }).click();
      await waitCtx(page, /start|map/, 180000);
      const frame = page.frameLocator("iframe.dcss-client");
      const pick = async (text) => {
        const option = frame
          .locator(".ui-popup .newgame-choice .button", {
            hasText: new RegExp(`^\\s*\\S\\s*-?\\s*${text}`),
          })
          .first();
        await option.click();
        await page.waitForTimeout(1500);
      };
      if ((await rpg(page)).context === "start") {
        await pick("Human");
        await pick(config);
        for (let i = 0; i < 6 && (await rpg(page)).context !== "map"; i++) {
          const option = frame
            .locator(".ui-popup .newgame-choice .button")
            .first();
          if (await option.isVisible().catch(() => false)) await option.click();
          await page.waitForTimeout(1200);
        }
      }
    }
    await waitCtx(page, "map", 240000);
    await page.waitForTimeout(1500);
    let idle = 0;
    let exploreFails = 0;
    let lastTurn = -1;
    let done = false;
    for (let step = 0; step < 6000 && !done; step++) {
      const s = await rpg(page);
      if (!s || s.context === "game-over" || s.context === "launcher") break;
      if (s.context !== "map") {
        const t = await logText(page);
        if (s.context === "yesno") await key(page, "N", 250);
        else if (s.context === "more" || /--more--/.test(t))
          await key(page, "Enter", 250);
        else await key(page, "Escape", 250);
        continue;
      }
      const { hp, hp_max: max, turn, xl } = s.player;
      result.turn = turn;
      result.xl = xl ?? result.xl;
      result.hp = `${hp}/${max}`;
      result.minHp = Math.min(result.minHp, Math.round((100 * hp) / max));
      if (turn >= maxTurns) {
        result.result = "cap";
        done = true;
        break;
      }
      idle = turn === lastTurn ? idle + 1 : 0;
      lastTurn = turn;
      if (idle > 40) {
        result.result = "stuck";
        result.last = (await logText(page))
          .split("\n")
          .filter(Boolean)
          .slice(-4)
          .join(" / ")
          .slice(0, 240);
        break;
      }
      const foes = await hostiles(page);
      if (hp < max * 0.35 && foes.length) {
        const pot = s.items.find((i) => /heal wounds|curing/.test(i.name));
        if (pot) {
          await key(page, "q", 300);
          await key(page, pot.letter, 500);
          continue;
        }
      }
      const adj = foes.find((f) => Math.abs(f.dx) <= 1 && Math.abs(f.dy) <= 1);
      if (adj) {
        await key(page, DIRS[`${adj.dx},${adj.dy}`], 180);
        continue;
      }
      if (foes.length) {
        if (hp >= max * 0.5) {
          await key(page, "Tab", 200);
          if ((await rpg(page)).player.turn !== turn) continue;
        }
        // Out of reach (eels in their pool) or too hurt to close in: back
        // away from the nearest one, as a novice would; else wait a turn.
        const f = foes.reduce((a, b) =>
          Math.max(Math.abs(a.dx), Math.abs(a.dy)) <=
          Math.max(Math.abs(b.dx), Math.abs(b.dy))
            ? a
            : b,
        );
        const sx = -Math.sign(f.dx);
        const sy = -Math.sign(f.dy);
        let moved = false;
        for (const [a, b] of [
          [sx, sy],
          [sx, 0],
          [0, sy],
          [sx, -sy],
          [-sx, sy],
        ]) {
          if (!a && !b) continue;
          await key(page, DIRS[`${a},${b}`], 150);
          const c = await rpg(page);
          if (c.context !== "map") break;
          if (c.player.turn !== turn) {
            moved = true;
            break;
          }
        }
        if (!moved && (await rpg(page)).context === "map")
          await key(page, "s", 200);
        continue;
      }
      if (hp < max * 0.7) {
        await key(page, "5", 900);
        if ((await rpg(page)).player.turn !== turn) continue;
      }
      await key(page, "o", 600);
      // Auto-explore that spends no turn with nothing hostile in view: the
      // level is explored as far as it can be (DCSS says "Done exploring").
      if (
        (await rpg(page)).player.turn === turn &&
        (await rpg(page)).context === "map"
      ) {
        exploreFails += 1;
        if (exploreFails >= 3) {
          result.result = "explored";
          done = true;
        }
      } else exploreFails = 0;
    }
    if (result.result === "error") {
      const s = await rpg(page);
      if (
        !s ||
        s.context === "game-over" ||
        s.context === "launcher" ||
        s.player?.hp <= 0
      ) {
        result.result = "dead";
        const t = await logText(page);
        const m =
          t.match(
            /((?:Slain|Killed|Mangled|Shot|Drowned|Burnt|Electrocuted|Blown up|Succumbed)[^\n]*by [^\n]*)/,
          ) ?? t.match(/([^\n]*(?:kills you|You die)[^\n]*)/);
        result.killer = m ? m[1].trim().slice(0, 100) : "";
        // The last attacker before "You die".
        const lines = t.split("\n");
        const end = lines.findIndex((l) => /You die/.test(l));
        for (let i = (end < 0 ? lines.length : end) - 1; i >= 0; i--) {
          const a = lines[i].match(
            /^\W*The ([a-z' -]+?) (?:hits|bites|shoots|zaps|claws|stings|slashes|punches|kicks|gores|smites|casts|breathes|throws|fires|spits|tramples|attacks)/,
          );
          if (a) {
            result.by = a[1];
            break;
          }
        }
        // The last few messages before the end.
        result.last = t
          .split("\n")
          .filter(Boolean)
          .slice(-4)
          .join(" / ")
          .slice(0, 200);
        fs.writeFileSync(`${out}/${config}-${seed}-end.txt`, t);
      }
    }
    if (sponsored) {
      const d = await page.evaluate(
        () => window.__rogueArchive?.adapter.debug.ui?.dce ?? "",
      );
      try {
        const run = JSON.parse(d)?.run;
        if (run) result.kills = run.kills ?? run.deeds?.kills ?? 0;
      } catch {}
    }
  } catch (e) {
    result.error = e.message.slice(0, 200);
    await page
      .screenshot({ path: `${out}/${config}-${seed}-error.png` })
      .catch(() => {});
  } finally {
    console.log(JSON.stringify(result));
    await (browser ? browser.close() : ctx.close());
  }
})();
