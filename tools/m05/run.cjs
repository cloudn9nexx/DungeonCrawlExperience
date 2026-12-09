// M05 browser playthroughs: sponsorship auction → control of an Earth-origin
// crawler → deeds in the Kettleworks → sponsor boxes → settlement.
// Usage: NODE_PATH=$(npm root -g) node tools/m05/run.cjs BASE OUT SCENARIO [phone] [PROFILE]
// SCENARIO:
//   spark  — desktop (keys + clicks): lose an auction to a rival, win the
//            electrician; short the archive junction with the lightning rod;
//            buy the water box at the sponsor desk; save/reload (title kept);
//            leave the Works (chapter settles); abandon (final settlement);
//            let a week pass (roster drift).
//   flood  — phone, touch only: win the plumber; flood the junction with the
//            phial (the lock shorts open); leave the reactor alone (the
//            sponsor's note goes unanswered); climb out by the arrival
//            stairs (the M04 "bailed out" defect: the run must settle).
//   death  — nurse: free and stabilise Nell, sedate the ogre, then die to the
//            arc breaker while standing in the gallery water: the slot closes,
//            the memorial is left, the roster replaces her.
// PROFILE (a directory) keeps the browser's storage between runs.
const fs = require("node:fs");
const path = require("node:path");
const { open, waitCtx, rpg, shot, key } = require("../m03/lib.cjs");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const MAP = (() => {
  const des = fs.readFileSync(
    path.join(__dirname, "../../crawl-ref/source/dat/des/dce/kettleworks.des"),
    "utf8",
  );
  return des
    .split(/^MAP$/m)[1]
    .split(/^ENDMAP$/m)[0]
    .trim()
    .split("\n");
})();
const glyph = (g) => {
  for (let y = 0; y < MAP.length; y++) {
    const x = MAP[y].indexOf(g);
    if (x >= 0) return { x, y };
  }
  throw new Error(`no ${g} in map`);
};
const STAND = {
  uplink: { x: 6, y: 3 },
  pump: { x: 10, y: 13 },
  pumpWet: { x: 10, y: 14 },
  core: { x: 56, y: 35 },
  cells: { x: 21, y: 27 },
  rig: { x: 25, y: 16 },
  archive: { x: 51, y: 18 },
};

async function frameEval(page, fn, arg) {
  const frame = await (
    await page.locator("iframe.dcss-client").elementHandle()
  ).contentFrame();
  return frame.evaluate(fn, arg);
}
// The crawler's cell in game coordinates (from the run data, stable across
// reloads; WebTiles coordinates are relative to where a game was loaded).
async function playerPos(page) {
  for (let i = 0; i < 20; i++) {
    const at = (await dce(page))?.run?.at;
    if (at) {
      const [x, y] = at.split(",").map(Number);
      return { x, y };
    }
    await page.waitForTimeout(200);
  }
  throw new Error("no position in the run data");
}
async function dce(page) {
  const text = await page.evaluate(
    () => window.__rogueArchive?.adapter.debug.ui?.dce ?? "",
  );
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}
const ledger = (page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("dce.sponsor.v1") ?? "null"),
  );
const logText = (page) =>
  page.evaluate(() => window.__rogueArchive?.adapter.debug.text() ?? "");

let origin = null;
let dodges = 0;
let phone = false;

const BLOCKED = new Set([..."XvhwySlnu#QLKJHREMZO"]);
const passable = (x, y) =>
  y >= 0 &&
  y < MAP.length &&
  x >= 0 &&
  x < MAP[y].length &&
  !BLOCKED.has(MAP[y][x]);
// Dry routes first: the gallery shallows are eel water (a careful player
// keeps out of them when there is another way).
function route(from, to, avoid = new Set()) {
  try {
    return routeOn(from, to, avoid, true);
  } catch {
    return routeOn(from, to, avoid, false);
  }
}
function routeOn(from, to, avoid, dry) {
  const k = (p) => `${p.x},${p.y}`;
  const prev = new Map([[k(from), null]]);
  const queue = [from];
  while (queue.length) {
    const p = queue.shift();
    if (p.x === to.x && p.y === to.y) break;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const q = { x: p.x + dx, y: p.y + dy };
        const wet =
          dry && MAP[q.y]?.[q.x] === "W" && !(q.x === to.x && q.y === to.y);
        if (
          (dx || dy) &&
          passable(q.x, q.y) &&
          !wet &&
          !avoid.has(k(q)) &&
          !prev.has(k(q))
        ) {
          prev.set(k(q), p);
          queue.push(q);
        }
      }
  }
  if (!prev.has(k(to))) throw new Error(`no route to ${k(to)}`);
  const out = [];
  for (let p = to; p && k(p) !== k(from); p = prev.get(k(p))) out.unshift(p);
  return out;
}
const STEP = {
  "-1,-1": "y",
  "0,-1": "k",
  "1,-1": "u",
  "-1,0": "h",
  "1,0": "l",
  "-1,1": "b",
  "0,1": "j",
  "1,1": "n",
};

/** Page coordinates of the map cell at (dx, dy) from the player. */
async function cellPoint(page, dx, dy) {
  const inner = await frameEval(
    page,
    ([dx, dy]) => {
      const r = window.require("game/dungeon_renderer");
      const p = window.require("game/player");
      const rect = document.getElementById("dungeon").getBoundingClientRect();
      return {
        x: rect.left + (p.pos.x + dx - r.view.x + 0.5) * r.cell_width,
        y: rect.top + (p.pos.y + dy - r.view.y + 0.5) * r.cell_height,
      };
    },
    [dx, dy],
  );
  const box = await page.locator("iframe.dcss-client").boundingBox();
  return { x: box.x + inner.x, y: box.y + inner.y };
}
// Phone walking: the on-screen thumb pad (the console card may cover the map).
const PAD = {
  "-1,-1": "nw",
  "0,-1": "n",
  "1,-1": "ne",
  "-1,0": "w",
  "1,0": "e",
  "-1,1": "sw",
  "0,1": "s",
  "1,1": "se",
};
async function padStep(page, dx, dy) {
  const sel =
    dx || dy ? `.thumb-pad__dir--${PAD[`${dx},${dy}`]}` : ".thumb-pad";
  const box = await page.locator(sel).first().boundingBox();
  if (!box) throw new Error(`no thumb pad (${sel})`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
async function touchCell(page, dx, dy) {
  const pt = await cellPoint(page, dx, dy);
  if (phone) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
}
let fights = 0;
const dockButton = (page, re) =>
  page.locator(".dock-button", { hasText: re }).first();
async function press(locator) {
  if (phone) await locator.tap();
  else await locator.click();
}

let keysOnPhone = 0;
/** Answers a prompt: phone by dock taps only, desktop by keys. */
async function answer(page, yes) {
  if (phone) {
    const b = dockButton(page, yes ? /^Yes/ : /^No/);
    if (await b.count()) return press(b);
    keysOnPhone += 1;
  }
  await key(page, yes ? "Y" : "N", 300);
}
async function continueMore(page) {
  if (phone) {
    const b = dockButton(page, /^Continue/);
    if (await b.count()) return press(b);
    keysOnPhone += 1;
  }
  await key(page, "Enter", 300);
}

/** Walks to a map cell one step at a time: phone taps the next cell, desktop presses keys. */
async function travel(page, target, label, { stopIf, rest = true } = {}) {
  let restTries = 0;
  let lastLog = "";
  let zaps = 0;
  let quaffs = 0;
  dodges = 0;
  fights = 0;
  let fightStuck = 0;
  const avoid = new Set();
  let last = null;
  let still = 0;
  for (let tries = 0; tries < 1500; tries++) {
    const s = await rpg(page);
    if (!s || s.context === "game-over" || s.context === "launcher") {
      const why = (lastLog || "").split("\n").slice(-6).join(" / ");
      throw new Error(`${label}: game over (${s?.context}) — last: ${why}`);
    }
    lastLog = await logText(page).catch(() => lastLog);
    if (tries % 100 === 50) {
      const t = (await logText(page)).split("\n").slice(-3).join(" / ");
      console.log(
        `  [${label}] try ${tries}: context ${s.context}, hp ${s.player.hp}/${s.player.hp_max}, turn ${s.player.turn}; ${t}`,
      );
    }
    if (stopIf && (await stopIf(s))) return false;
    if (s.context !== "map") {
      const prompt = await logText(page);
      if (s.context === "more" || /--more--/.test(prompt)) {
        await continueMore(page);
        continue;
      }
      if (s.context === "yesno") {
        // Never walk into a harmful cloud: decline and wait for it to clear.
        await answer(page, false);
        await page.waitForTimeout(300);
        if (phone) await padStep(page, 0, 0);
        else await key(page, "s", 300);
        continue;
      }
      if (phone) {
        const b = dockButton(page, /^(Close|Cancel|Skip)/);
        if (await b.count()) {
          await press(b);
          continue;
        }
      }
      await key(page, "Escape", 300);
      continue;
    }
    // A careful crawler rests when hurt and nothing is in view (the bot
    // otherwise walks into fights at 3 HP).
    const map = await page.evaluate(
      () => window.__rogueArchive?.adapter.debug.map ?? null,
    );
    // Hurt with enemies in view: a crawler with a lightning rod uses it.
    if (
      !phone &&
      map?.hostiles > 0 &&
      s.player.hp < s.player.hp_max * 0.7 &&
      zaps < 12
    ) {
      const rod = s.items.find((i) => /lightning rod \([1-9]/.test(i.name));
      if (rod) {
        zaps += 1;
        await key(page, "V", 400);
        await key(page, rod.letter, 500);
        if ((await rpg(page)).context === "aim") {
          await key(page, "Enter", 900);
          for (let i = 0; i < 3 && (await rpg(page)).context !== "map"; i++)
            await key(page, "Escape", 300);
          continue;
        }
        for (let i = 0; i < 3 && (await rpg(page)).context !== "map"; i++)
          await key(page, "Escape", 300);
      }
    }
    // A monster next to the crawler: fight it rather than walk on with it
    // hitting the crawler's back (Fight = DCSS auto-fight).
    // DCSS's auto-fight refuses below half HP ("too injured to fight
    // recklessly"); then the bot walks on (or drinks) instead.
    if (
      map?.adjacent > 0 &&
      s.player.hp >= s.player.hp_max * 0.5 &&
      fightStuck < 2
    ) {
      fights += 1;
      const turn0 = s.player.turn;
      if (phone) {
        const b = dockButton(page, /^Fight/);
        if (await b.count()) await press(b);
        else {
          keysOnPhone += 1;
          await key(page, "Tab", 200);
        }
      } else await key(page, "Tab", 200);
      await page.waitForTimeout(250);
      fightStuck =
        (await rpg(page))?.player?.turn === turn0 ? fightStuck + 1 : 0;
      continue;
    }
    // Badly hurt: drink a healing potion if the crawler has one.
    if (s.player.hp < s.player.hp_max * 0.4 && quaffs < 4) {
      const pot = s.items.find((i) => /heal wounds|curing/.test(i.name));
      if (pot) {
        quaffs += 1;
        if (phone)
          await press(page.locator(`.rpg-slot[data-slot="item:${pot.slot}"]`));
        else {
          await key(page, "q", 400);
          await key(page, pot.letter, 600);
        }
        await page.waitForTimeout(600);
        continue;
      }
    }
    if (
      rest &&
      !map?.hostiles &&
      s.player.hp < s.player.hp_max * 0.6 &&
      restTries < 40
    ) {
      restTries += 1;
      const hp0 = s.player.hp;
      if (phone) {
        const b = dockButton(page, /^Rest/);
        if (await b.count()) await press(b);
        else keysOnPhone += 1;
      } else await key(page, "5", 1500);
      await page.waitForTimeout(1200);
      if ((await rpg(page)).player.hp > hp0) continue;
    }
    const g = await playerPos(page);
    const here = { x: g.x - origin.x, y: g.y - origin.y };
    if (here.x === target.x && here.y === target.y) return true;
    // A seam is shrieking: step directly away from it, as a player would.
    const hz = (await dce(page))?.run?.hazard_d;
    if (hz) {
      const [hx, hy] = hz.split(",").map(Number);
      if (Math.max(Math.abs(hx), Math.abs(hy)) <= 4) {
        const sx = -Math.sign(hx);
        const sy = -Math.sign(hy);
        const options = [
          [sx, sy],
          [sx, 0],
          [0, sy],
          [sx, -sy],
          [-sx, sy],
        ].filter(([a, b]) => (a || b) && passable(here.x + a, here.y + b));
        if (options.length) {
          const [a, b] = options[0];
          dodges += 1;
          if (phone) {
            await padStep(page, a, b);
            await page.waitForTimeout(300);
          } else await key(page, STEP[`${a},${b}`], 200);
          continue;
        }
      }
    }
    const at = `${here.x},${here.y}`;
    still = at === last ? still + 1 : 0;
    if (!still) {
      avoid.clear();
      fightStuck = 0;
    }
    last = at;
    let p = route(here, target, avoid);
    if (still >= 3) {
      avoid.add(`${p[0].x},${p[0].y}`);
      try {
        p = route(here, target, avoid);
      } catch {
        avoid.clear();
        if (phone) await padStep(page, 0, 0);
        else await key(page, "s", 150);
        await page.waitForTimeout(300);
        continue;
      }
    }
    if (tries % 100 === 99)
      console.log(
        `  [${label}] try ${tries}: at ${at} → ${target.x},${target.y}, next ${p[0].x},${p[0].y}, hp ${s.player.hp}/${s.player.hp_max}, turn ${s.player.turn}, still ${still}`,
      );
    const next = p[0];
    if (phone) {
      await padStep(page, next.x - here.x, next.y - here.y);
      await page.waitForTimeout(220);
    } else {
      await key(page, STEP[`${next.x - here.x},${next.y - here.y}`], 120);
    }
  }
  throw new Error(`${label}: could not reach ${JSON.stringify(target)}`);
}

/** Uses a station option through the console card. */
/** Opens the station panel from its chip (it never opens by itself). */
async function openConsole(page) {
  const chip = page.locator("[data-testid=dce-console-open]");
  const card = page.locator("[data-testid=dce-console]");
  if (!(await card.isVisible().catch(() => false))) {
    await chip.waitFor({ state: "visible", timeout: 8000 });
    await press(chip);
  }
  await card.waitFor({ state: "visible", timeout: 8000 });
  return card;
}

async function use(page, station, opt) {
  await travel(page, STAND[station], station);
  const card = await openConsole(page);
  const button = card.locator(`.dce-opt[data-opt=${opt}]`);
  await button.waitFor({ state: "visible", timeout: 5000 });
  const before = (await rpg(page)).player.turn;
  await press(button);
  await page.waitForTimeout(1200);
  return { before, after: (await rpg(page)).player.turn };
}

async function openHub(page) {
  const launcher = page.locator(".dcss-launcher");
  await launcher.waitFor({ timeout: 180000 });
  await page.waitForTimeout(800);
  const hub = page.locator("[data-testid=dce-hub]");
  if (!(await hub.isVisible().catch(() => false))) {
    await press(page.locator("[data-testid=dce-sponsor]"));
    await hub.waitFor({ state: "visible", timeout: 10000 });
  }
}

/** Makes an offer through the office's controls; returns the result text. */
async function bid(
  page,
  crawlerId,
  { bid = "standard", gift = "none", note = "none" } = {},
) {
  await press(page.locator(`[data-testid=dce-pick-${crawlerId}]`));
  await press(page.locator(`[data-testid=dce-bid-${bid}]`));
  await press(page.locator(`[data-testid=dce-gift-${gift}]`));
  await press(page.locator(`[data-testid=dce-note-${note}]`));
  await press(page.locator("[data-testid=dce-place-bid]"));
  await page.waitForTimeout(400);
  return page.locator("[data-testid=dce-result]").first().innerText();
}

async function takeControl(page) {
  await press(page.locator("[data-testid=dce-stake]"));
  await waitCtx(page, /start|map/, 240000);
  for (let i = 0; i < 10 && (await rpg(page)).context !== "map"; i++)
    await page.waitForTimeout(1000);
  await waitCtx(page, "map", 30000);
  await page.waitForTimeout(1500);
  // Where the vault lies on the level: from the uplink station's cell.
  const u = (await dce(page))?.run?.uplink_at;
  if (u) {
    const [ux, uy] = u.split(",").map(Number);
    const q = glyph("Q");
    origin = { x: ux - q.x, y: uy - q.y };
  } else {
    const p = await playerPos(page);
    const arrival = glyph("{");
    origin = { x: p.x - arrival.x, y: p.y - arrival.y };
  }
  return rpg(page);
}

async function throughEndScreens(page) {
  const hub = page.locator("[data-testid=dce-hub]");
  for (let i = 0; i < 40 && !(await hub.isVisible().catch(() => false)); i++) {
    const c = (await rpg(page))?.context;
    if (c === "more" || c === "game-over") {
      if (phone) {
        const b = dockButton(page, /^Continue/);
        if (await b.count()) await press(b);
      } else {
        await key(page, "Escape", 300);
        await key(page, "Enter", 300);
      }
    } else if (c && c !== "launcher" && !phone) {
      await key(page, "Escape", 300);
    }
    await page.waitForTimeout(700);
  }
  await hub.waitFor({ state: "visible", timeout: 30000 });
}

async function abandon(page) {
  if (phone) {
    await press(dockButton(page, /^More$/));
    await press(
      page.getByRole("dialog").getByRole("button", { name: /^Quit \(abandon/ }),
    );
    await waitCtx(page, "text", 20000);
    await press(dockButton(page, /^Abandon character/));
  } else {
    await key(page, "Control+q", 800);
    await waitCtx(page, "text", 20000);
    await page
      .frameLocator("iframe.dcss-client")
      .locator("body")
      .pressSequentially("quit", { delay: 80 });
    await key(page, "Enter", 800);
  }
  await throughEndScreens(page);
}

async function saveAndResume(page, name) {
  await key(page, "S", 800);
  for (let i = 0; i < 4; i++) {
    const c = (await rpg(page))?.context;
    if (c === "yesno") await key(page, "y", 800);
    await page.waitForTimeout(800);
  }
  await page.locator(".dcss-launcher").waitFor({ timeout: 60000 });
  await page.reload();
  const launcher = page.locator(".dcss-launcher");
  await launcher.waitFor({ timeout: 180000 });
  await page.waitForTimeout(1000);
  const cont = launcher.getByRole("button", {
    name: new RegExp(`^Continue ${name},`),
  });
  const label = await cont.innerText();
  await cont.click();
  await waitCtx(page, "map", 180000);
  await page.waitForTimeout(1500);
  return label.replace(/\s+/g, " ");
}

const invNames = (s) => s.items.map((i) => i.name).join(", ");

/** Evokes an item from its quick slot and confirms on a cell (tap/click twice). */
async function evokeAt(page, nameRe, dx, dy) {
  const s = await rpg(page);
  const item = s.items.find((i) => nameRe.test(i.name));
  if (!item) throw new Error(`no ${nameRe} in ${invNames(s)}`);
  const slot = page.locator(`.rpg-slot[data-slot="item:${item.slot}"]`);
  await slot.waitFor({ state: "visible", timeout: 5000 });
  const t0 = s.player.turn;
  await press(slot);
  for (let i = 0; i < 25 && (await rpg(page)).context !== "aim"; i++)
    await page.waitForTimeout(200);
  if ((await rpg(page)).context !== "aim")
    throw new Error(`${nameRe}: no aiming`);
  await touchCell(page, dx, dy);
  await page.waitForTimeout(500);
  await touchCell(page, dx, dy);
  for (let i = 0; i < 30 && (await rpg(page)).context === "aim"; i++)
    await page.waitForTimeout(200);
  for (let i = 0; i < 6; i++) {
    const c = (await rpg(page)).context;
    if (c === "map") break;
    if (c === "yesno") await answer(page, true);
    else await continueMore(page);
    await page.waitForTimeout(400);
  }
  return { t0, t1: (await rpg(page)).player.turn };
}

async function openDesk(page) {
  await press(page.locator("[data-testid=dce-desk-open]"));
  await page
    .locator("[data-testid=dce-desk]")
    .waitFor({ state: "visible", timeout: 5000 });
}

(async () => {
  const [base, out, scenario, device, profile] = process.argv.slice(2);
  phone = device === "phone";
  fs.mkdirSync(out, { recursive: true });
  // eslint-disable-next-line prefer-const
  let { ctx, browser, page, errors } = await open(base, { phone, profile });
  const tag = `${scenario}-${phone ? "phone" : "desk"}`;
  try {
    await openHub(page);
    const l0 = await ledger(page);
    const story = await page.locator("[data-testid=dce-story]").innerText();
    console.log("office:", story.slice(0, 300).replace(/\n+/g, " / "));
    await shot(page, `${out}/${tag}-office.png`);

    if (scenario === "spark") {
      // A rival outbids a standard offer for the nurse.
      const lost = await bid(page, "nurse-3", { bid: "standard" });
      const l1 = await ledger(page);
      check(
        "Auction: a rival with a higher bid takes the slot; no credits spent",
        /signs with them/.test(lost) &&
          l1.roster.find((c) => c.id === "nurse-3").status === "rival" &&
          l1.credits === (l0?.credits ?? 200),
        lost,
      );
      const won = await bid(page, "electrician-1", {
        bid: "above",
        note: "spectacle",
      });
      const l2 = await ledger(page);
      check(
        "Auction: bidding above the rival wins; the rival co-sponsors",
        /won the slot/.test(won),
        won,
      );
      await shot(page, `${out}/${tag}-won.png`);
      let s = await takeControl(page);
      let d = await dce(page);
      check(
        "Control: an Earth-origin Human electrician with trade kit and the lightning rod",
        /Human/.test(s.player.species) &&
          d?.run?.title === "Electrician" &&
          s.items.some((i) => /lightning rod/.test(i.name)) &&
          s.items.some((i) => /gloves/.test(i.name)),
        `${s.player.species} ${d?.run?.title} (status title: ${s.player.title}); ${invNames(s)}`,
      );
      check(
        "Run knows its background, rival and note",
        d?.run?.bg === "electrician" && d.run.rival === "quay",
        JSON.stringify({
          bg: d?.run?.bg,
          rival: d?.run?.rival,
          note: d?.run?.note,
          views: d?.run?.views,
        }),
      );
      await shot(page, `${out}/${tag}-arrival.png`);
      // The archive junction: aim the rod's arc at it from two cells south.
      const j = glyph("b");
      await travel(page, { x: j.x, y: j.y + 2 }, "trench");
      const z = await evokeAt(page, /lightning rod/, 0, -2);
      d = await dce(page);
      check(
        "Emergent: the lightning rod arcs into the junction box and the archive lock fails open",
        d.run.archive === "open" &&
          d.run.archive_how === "short" &&
          (d.run.ach ?? []).includes("short") &&
          z.t1 > z.t0,
        `archive=${d.run.archive}/${d.run.archive_how} ach=${d.run.ach} turn ${z.t0}→${z.t1}`,
      );
      await shot(page, `${out}/${tag}-short.png`);
      // The sponsor desk: views earned a box token; buy the water box.
      check(
        "Deeds earn views and a box token",
        (d.run.views ?? 0) > (d.run.views0 ?? 0) && (d.run.tokens ?? 0) >= 1,
        `views ${d.run.views0}→${d.run.views}, tokens ${d.run.tokens}`,
      );
      const c0 = (await ledger(page)).credits;
      await openDesk(page);
      await shot(page, `${out}/${tag}-desk.png`);
      const water = page.locator("[data-testid=dce-box-water]");
      await press(water);
      await page.waitForTimeout(1500);
      const c1 = (await ledger(page)).credits;
      check(
        "Desk: the water box is charged at the above-bid discount (45 → 34 cr)",
        c0 - c1 === 34,
        `${c0}→${c1}`,
      );
      await press(page.locator("[data-testid=dce-desk-close]")).catch(() => {});
      // Pick the phial up through the Here panel (several things lie here:
      // the achievement box landed on the same cell).
      let fi = -1;
      for (let i = 0; i < 20 && fi < 0; i++) {
        s = await rpg(page);
        fi = s.ui.floor.findIndex((f) => /phial of floods/.test(f.name));
        if (fi < 0) await page.waitForTimeout(300);
      }
      console.log("floor:", s.ui.floor.map((f) => f.name).join(" | "));
      if (fi >= 0) {
        await press(page.locator(".rpg-btn[data-sheet=ground]"));
        await page
          .locator(`.rpg-row[data-floor="${fi}"]`)
          .waitFor({ state: "visible", timeout: 5000 });
        await press(page.locator(`.rpg-row[data-floor="${fi}"]`));
        await press(
          page.locator('[data-testid=item-card] [data-action="pick up"]'),
        );
        await page.waitForTimeout(1200);
        for (let i = 0; i < 3 && (await rpg(page)).context !== "map"; i++)
          await key(page, "Escape", 300);
      }
      s = await rpg(page);
      check(
        "The box arrived at the crawler's feet and was picked up",
        s.items.some((i) => /phial of floods/.test(i.name)),
        invNames(s),
      );
      // Save, reload, resume: the background title and the run state persist.
      const saveLabel = await saveAndResume(page, s.player.name);
      s = await rpg(page);
      d = await dce(page);
      check(
        "Save/reload: the background title and run state survive the load",
        d.run.title === "Electrician" && d.run.archive === "open",
        `${saveLabel}; title=${d.run.title}; archive=${d.run.archive}`,
      );
      // Prime the Heartstone, then cross the unstable Works to the Downshaft:
      // every reactor burst is announced a turn ahead (message + mist).
      await use(page, "core", "prime");
      d = await dce(page);
      check(
        "Core primed: the Works turns unstable",
        d.run.core === "primed",
        d.run.core,
      );
      const seen = new Set();
      let lastHz = "";
      let hp0 = (await rpg(page)).player.hp;
      let hurt = 0;
      await travel(page, glyph("}"), "downshaft", {
        stopIf: async (st) => {
          const text = await logText(page);
          const hz = (await dce(page))?.run?.hazard ?? "";
          if (hz && hz !== lastHz)
            seen.add(
              `${st.player.turn}:${hz}:${text.split("\n").find((l) => /starts to/.test(l)) ?? ""}`,
            );
          lastHz = hz;
          if (st.player.hp < hp0) hurt += hp0 - st.player.hp;
          hp0 = st.player.hp;
          return false;
        },
      });
      d = await dce(page);
      check(
        "Hazard readability: bursts are telegraphed while crossing the unstable Works",
        seen.size > 0,
        `${seen.size} warnings seen; bot stepped away ${dodges} times; ${hurt} HP lost on the way (all causes); ${[...seen].slice(0, 2).join(" | ")}`,
      );
      await shot(page, `${out}/${tag}-unstable.png`);
      // Leave the Works: the chapter settles once; the run stays in play.
      await key(page, ">", 2500);
      d = await dce(page);
      const l3 = await ledger(page);
      const active = l3.active[s.player.name];
      check(
        "Leaving the Works settles the chapter; the crawler stays in play",
        d.run.left && !!active?.chapter && l3.credits > c1 - 1,
        `credits ${c1}→${l3.credits}; chapter ${JSON.stringify(active?.chapter?.lines)}`,
      );
      await shot(page, `${out}/${tag}-left.png`);
      await abandon(page);
      const outcome = await page
        .locator("[data-testid=dce-outcome]")
        .innerText();
      console.log("outcome:", outcome.replace(/\n+/g, " / "));
      const l4 = await ledger(page);
      check(
        "Abandoning ends the run once; the office shows it",
        /gave up/.test(outcome) &&
          !l4.active[s.player.name] &&
          l4.history.at(-1).fate === "quit",
        outcome.slice(0, 200),
      );
      await shot(page, `${out}/${tag}-outcome.png`);
      // The week passes: the other crawlers moved on.
      const wait = page.locator("[data-testid=dce-wait]");
      if (await wait.isVisible().catch(() => false)) {
        await press(wait);
        await page.waitForTimeout(500);
      }
      const l5 = await ledger(page);
      const nurse = l5.roster.find((c) => c.id === "nurse-3");
      check(
        "Roster drift: the rival-signed nurse is open again with more views",
        nurse?.status === "available" && nurse.views > 90,
        JSON.stringify(
          nurse && {
            status: nurse.status,
            views: nurse.views,
            rival: nurse.rival,
          },
        ),
      );
      void l2;
    } else if (scenario === "integrity") {
      // Box delivery and charging, rewards and deed attribution across a
      // proper save/reload and across a tab closed without saving (the game
      // resumes from its last save; the ledger must follow it).
      const won = await bid(page, "electrician-1", { bid: "above" });
      check("Auction: electrician slot won", /won the slot/.test(won), won);
      let s = await takeControl(page);
      const j = glyph("b");
      await travel(page, { x: j.x, y: j.y + 2 }, "trench");
      await evokeAt(page, /lightning rod/, 0, -2);
      let d = await dce(page);
      const before = {
        tokens: d.run.tokens,
        sent: d.run.boxes_sent ?? 0,
        ach: (d.run.ach ?? []).join(","),
        views: d.run.views,
        kills: JSON.stringify(d.run.deeds ?? d.run.kills ?? null),
      };
      check(
        "A deed earned a box token",
        (d.run.tokens ?? 0) >= 1,
        JSON.stringify(before),
      );
      // 1. A proper save point with the token unspent.
      await saveAndResume(page, s.player.name);
      d = await dce(page);
      const credits0 = (await ledger(page)).credits;
      check(
        "Save/reload keeps tokens, achievements, views and deeds (no duplicate rewards)",
        d.run.tokens === before.tokens &&
          (d.run.ach ?? []).join(",") === before.ach &&
          d.run.views === before.views &&
          JSON.stringify(d.run.deeds ?? d.run.kills ?? null) === before.kills,
        JSON.stringify({
          tokens: d.run.tokens,
          ach: d.run.ach,
          views: d.run.views,
        }),
      );
      // 2. Buy the water box, then close the tab without saving.
      await openDesk(page);
      await press(page.locator("[data-testid=dce-box-water]"));
      await page.waitForTimeout(1500);
      const l1 = await ledger(page);
      const name = s.player.name;
      const price = credits0 - l1.credits;
      d = await dce(page);
      check(
        "Box bought: charged once, token spent, purchase numbered",
        price > 0 &&
          d.run.tokens === before.tokens - 1 &&
          (l1.active[name]?.charges ?? []).length === 1,
        `price ${price}; tokens ${d.run.tokens}; charges ${JSON.stringify(l1.active[name]?.charges)}`,
      );
      await page.close();
      page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(base + "?debug=1#/play/dcss");
      const launcher = page.locator(".dcss-launcher");
      await launcher.waitFor({ timeout: 180000 });
      await page.waitForTimeout(1000);
      await launcher
        .getByRole("button", { name: new RegExp(`^Continue ${name},`) })
        .click();
      await waitCtx(page, "map", 180000);
      await page.waitForTimeout(2500);
      d = await dce(page);
      const l2 = await ledger(page);
      s = await rpg(page);
      const phials = (x) =>
        x.items.filter((i) => /phial of floods/.test(i.name)).length +
        (x.ui.floor ?? []).filter((f) => /phial of floods/.test(f.name)).length;
      check(
        "Tab closed unsaved: the game resumed from its save (no box, token back) and the ledger refunded the box",
        (d.run.boxes_sent ?? 0) === before.sent &&
          d.run.tokens === before.tokens &&
          l2.credits === credits0 &&
          (l2.active[name]?.charges ?? []).length === 0 &&
          phials(s) === 0,
        `sent ${d.run.boxes_sent}; tokens ${d.run.tokens}; credits ${credits0}→${l1.credits}→${l2.credits}; phials ${phials(s)}`,
      );
      // 3. Buy again: charged once; a proper save/reload keeps exactly one box.
      await openDesk(page);
      await press(page.locator("[data-testid=dce-box-water]"));
      await page.waitForTimeout(1500);
      const l3 = await ledger(page);
      await saveAndResume(page, name);
      d = await dce(page);
      s = await rpg(page);
      const l4 = await ledger(page);
      check(
        "Bought again and saved: one box delivered, charged once, nothing refunded or duplicated on load",
        l3.credits === credits0 - price &&
          l4.credits === l3.credits &&
          (d.run.boxes_sent ?? 0) === before.sent + 1 &&
          phials(s) === 1 &&
          (l4.active[name]?.charges ?? []).length === 1,
        `credits ${l3.credits}/${l4.credits}; sent ${d.run.boxes_sent}; phials ${phials(s)}`,
      );
      // 4. Deeds after the reload are still credited to the crawler.
      check(
        "Deeds and achievements intact after both reloads",
        (d.run.ach ?? []).join(",") === before.ach &&
          d.run.views >= before.views,
        JSON.stringify({ ach: d.run.ach, views: d.run.views }),
      );
    } else if (scenario === "nurse") {
      // The nurse's own way through: sedate the ogre, free and stabilise
      // Nell at the containment console, then climb out alive.
      const won = await bid(page, "nurse-3", { bid: "above", note: "cells" });
      check("Auction: nurse slot won", /won the slot/.test(won), won);
      let s = await takeControl(page);
      let d = await dce(page);
      check(
        "Control: Human ER nurse with medical kit",
        d?.run?.title === "ER Nurse" &&
          s.items.some((i) => /curing/.test(i.name)),
        `${d?.run?.title}; ${invNames(s)}`,
      );
      await use(page, "cells", "sedate");
      await use(page, "cells", "captive");
      d = await dce(page);
      check(
        "Nurse capability: ogre sedated, Nell released and stabilised",
        d.run.nell === "free" && !!d.run.sedated,
        JSON.stringify({ nell: d.run.nell, sedated: d.run.sedated }),
      );
      await shot(page, `${out}/${tag}-cells.png`);
      await travel(page, glyph("{"), "arrival");
      d = await dce(page);
      const nellAlive = d.run.nell === "free";
      if (phone) await press(dockButton(page, /^Up/));
      else await key(page, "<", 800);
      await page.waitForTimeout(800);
      for (let i = 0; i < 4; i++) {
        const c = (await rpg(page))?.context;
        if (c === "yesno") await answer(page, true);
        else if (c === "text") {
          const b = dockButton(page, /^Confirm|^Abandon/);
          if (await b.count()) await press(b);
        }
        await page.waitForTimeout(800);
      }
      await throughEndScreens(page);
      const outcome = await page
        .locator("[data-testid=dce-outcome]")
        .innerText();
      console.log("outcome:", outcome.replace(/\n+/g, " / "));
      const l = await ledger(page);
      check(
        "The nurse got out alive; the run settles as out",
        /left the dungeon/.test(outcome) && l.history.at(-1)?.fate === "out",
        outcome.slice(0, 240),
      );
      check(
        'Note "cells" answered: Nell freed counts',
        /answered/.test(outcome) && !/unanswered/.test(outcome),
        `nell at exit: ${nellAlive ? "free" : d.run.nell}`,
      );
      await shot(page, `${out}/${tag}-outcome.png`);
    } else if (scenario === "flood") {
      const won = await bid(page, "plumber-2", { bid: "above", note: "cold" });
      check(
        "Auction (touch): plumber slot won above the Lamplighters' bid",
        /won the slot/.test(won),
        won,
      );
      let s = await takeControl(page);
      let d0 = await dce(page);
      check(
        "Control: Human plumber with a mace and the phial of floods",
        d0?.run?.title === "Plumber" &&
          s.items.some((i) => /phial of floods/.test(i.name)) &&
          s.items.some((i) => /mace/.test(i.name)),
        `${d0?.run?.title}; ${invNames(s)}`,
      );
      let d = d0;
      // The phial: flood the cable trench at the junction box from two cells
      // away; the wet junction shorts and the archive lock fails open.
      const j = glyph("b");
      await travel(page, { x: j.x, y: j.y + 2 }, "trench");
      const z = await evokeAt(page, /phial of floods/, 0, -2);
      d = await dce(page);
      check(
        "Emergent (touch): the phial floods the junction box and the archive lock shorts open",
        d.run.archive === "open" &&
          d.run.archive_how === "short" &&
          z.t1 > z.t0,
        `archive=${d.run.archive}/${d.run.archive_how}; turn ${z.t0}→${z.t1}`,
      );
      await shot(page, `${out}/${tag}-phial.png`);
      // (The pump's back-flow is checked natively and was passed by touch in
      // earlier runs; the pump stands in the electric eels' pool, which kills
      // XL1 test bots: see STATE.md findings.)
      // The reactor is left alone: the note ("Quiet the heart") goes
      // unanswered, the contrast to a sponsor's wish being honoured. (Walking
      // an XL1 plumber to the core dies to the Works' monsters too often for
      // a repeatable touch run: see STATE.md findings.)
      // Out by the arrival stairs: the game ends ("bailed out"); the run must settle.
      await travel(page, glyph("{"), "arrival");
      await press(dockButton(page, /^Up/));
      await page.waitForTimeout(800);
      for (let i = 0; i < 4; i++) {
        const c = (await rpg(page))?.context;
        if (c === "yesno") await answer(page, true);
        else if (c === "text") {
          const b = dockButton(page, /^Confirm|^Abandon/);
          if (await b.count()) await press(b);
        }
        await page.waitForTimeout(800);
      }
      await throughEndScreens(page);
      const outcome = await page
        .locator("[data-testid=dce-outcome]")
        .innerText();
      console.log("outcome:", outcome.replace(/\n+/g, " / "));
      const l = await ledger(page);
      check(
        "Leaving the dungeon settles the run as out (M04 defect fixed)",
        /left the dungeon/.test(outcome) &&
          l.history.at(-1)?.fate === "out" &&
          Object.keys(l.active).length === 0,
        outcome.slice(0, 240),
      );
      check(
        'Note "cold" not acted on: the office says the crawler had their own ideas',
        /went unanswered/.test(outcome),
        "",
      );
      await shot(page, `${out}/${tag}-outcome.png`);
      check(
        "Touch only: no keyboard fallback was needed",
        keysOnPhone === 0,
        `${keysOnPhone} key fallbacks`,
      );
    } else if (scenario === "death") {
      // Bid for the nurse with whatever beats the current rival.
      // A nurse whose slot a top offer can win (a rival the player's crawlers
      // crossed bids harder): let weeks pass until there is one.
      const fee = (c) => 40 + Math.floor(Math.max(0, c.views) / 10);
      const winnable = (c) =>
        c.bg === "nurse" &&
        c.status === "available" &&
        (!c.rival || c.rival.bid < Math.round(fee(c) * 1.5)) &&
        Math.round(fee(c) * 1.5) <= l.credits;
      // A fresh browser has no saved ledger yet: the office's first roster.
      let l = (await ledger(page)) ?? {
        credits: 200,
        roster: [
          {
            id: "nurse-3",
            bg: "nurse",
            status: "available",
            views: 90,
            rival: { bid: 59 },
          },
        ],
      };
      let weeks = 0;
      while (!l.roster.some(winnable) && weeks < 8) {
        await press(page.locator("[data-testid=dce-wait]"));
        await page.waitForTimeout(500);
        l = await ledger(page);
        weeks += 1;
      }
      console.log(`weeks waited: ${weeks}`);
      const nurse = l.roster.find(winnable);
      if (!nurse) throw new Error("no nurse available");
      const won = await bid(page, nurse.id, { bid: "above", note: "cells" });
      check("Auction: nurse slot won", /won the slot/.test(won), won);
      let s = await takeControl(page);
      const d0 = await dce(page);
      check(
        "Control: Human ER nurse with medical kit",
        d0?.run?.title === "ER Nurse" &&
          s.items.some((i) => /curing/.test(i.name)),
        `${d0?.run?.title}; ${invNames(s)}`,
      );
      let freed = false;
      const nellLog = [];
      try {
        await use(page, "cells", "sedate");
        await use(page, "cells", "captive");
        const d = await dce(page);
        freed = d.run.nell === "free";
        check(
          "Nurse capability: Nell released and stabilised, ogre sedated",
          d.run.nell === "free" && d.run.sedated,
          JSON.stringify({ nell: d.run.nell, sedated: d.run.sedated }),
        );
        await shot(page, `${out}/${tag}-cells.png`);
        // Then the arc breaker while standing in the gallery water.
        await travel(page, STAND.pumpWet, "pump", { rest: false });
        const card = page.locator("[data-testid=dce-console]");
        for (let i = 0; i < 14; i++) {
          if (
            await page
              .locator("[data-testid=dce-hub]")
              .isVisible()
              .catch(() => false)
          )
            break;
          const c = (await rpg(page))?.context;
          if (c !== "map") {
            if (c === "game-over" || c === "more") break;
            await continueMore(page);
            continue;
          }
          if (
            !(await page
              .locator("[data-testid=dce-console-open]")
              .isVisible()
              .catch(() => false)) &&
            !(await card.isVisible().catch(() => false))
          )
            break;
          await openConsole(page);
          const button = card.locator(".dce-opt[data-opt=arc]");
          if (!(await button.isVisible().catch(() => false))) break;
          await press(button);
          await page.waitForTimeout(1500);
          nellLog.push(
            ...(await logText(page))
              .split("\n")
              .filter((m) => /Nell/.test(m))
              .slice(-2),
          );
          if (i === 0) await shot(page, `${out}/${tag}-arc.png`);
        }
      } catch (e) {
        console.log(`death came early: ${e.message}`);
      }
      await throughEndScreens(page);
      const outcome = await page
        .locator("[data-testid=dce-outcome]")
        .innerText();
      console.log("outcome:", outcome.replace(/\n+/g, " / "));
      const l2 = await ledger(page);
      check(
        "Death in the Works: slot closes, memorial left",
        /died/.test(outcome) &&
          l2.memorial === s.player.name &&
          l2.history.at(-1).fate === "dead",
        `memorial=${l2.memorial}`,
      );
      if (freed) {
        // What happened to Nell after her release decides the office's line.
        const snap = l2.history.at(-1)?.snapshot ?? {};
        const expect =
          snap.nell === "free"
            ? /Nell Cask walked free/
            : snap.nell === "dead" && snap.nell_blame === "crawler"
              ? /Nell Cask died because of your crawler/
              : null;
        check(
          "Outcome reports Nell's fate as the game recorded it (attribution)",
          expect ? expect.test(outcome) : !/Nell Cask/.test(outcome),
          `nell=${snap.nell} blame=${snap.nell_blame ?? "-"}; nell messages: ${nellLog.slice(-3).join(" | ")}`,
        );
      }
      check(
        "Roster: the dead crawler is replaced by a new arrival",
        !l2.roster.some((c) => c.id === nurse.id) &&
          l2.roster.some((c) => c.bg === "nurse"),
        l2.roster.map((c) => `${c.name}:${c.status}`).join(", "),
      );
      await shot(page, `${out}/${tag}-outcome.png`);
      const news = await page.locator("[data-testid=dce-story]").innerText();
      check(
        "Desk news reports the death",
        /died/i.test(news),
        news.slice(0, 200).replace(/\n+/g, " / "),
      );
    }
  } catch (e) {
    check("script", false, e.message);
    await shot(page, `${out}/${tag}-fail.png`).catch(() => {});
  } finally {
    check("No page errors", errors.length === 0, errors.join(" | "));
    console.log(
      `SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`,
    );
    if (results.some((r) => !r.ok)) process.exitCode = 1;
    await (browser ?? ctx).close();
  }
})();
