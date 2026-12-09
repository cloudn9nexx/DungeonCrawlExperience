// M04 browser playthrough: sponsor's office → Kettleworks → outcome → next visit.
// Usage: NODE_PATH=$(npm root -g) node tools/m04/run.cjs BASE OUT SCENARIO [phone] [PROFILE]
// SCENARIO: board | lamp | death | plain. PROFILE (a directory) keeps the
// browser's storage between runs, so a later scenario sees the earlier ledger.
const fs = require('node:fs');
const path = require('node:path');
const { open, waitCtx, rpg, shot, until, key } = require('../m03/lib.cjs');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

// Map glyphs from the vault (the arrival staircase is '{').
const MAP = (() => {
  const des = fs.readFileSync(path.join(__dirname, '../../crawl-ref/source/dat/des/dce/kettleworks.des'), 'utf8');
  return des.split(/^MAP$/m)[1].split(/^ENDMAP$/m)[0].trim().split('\n');
})();
const glyph = (g) => {
  for (let y = 0; y < MAP.length; y++) {
    const x = MAP[y].indexOf(g);
    if (x >= 0) return { x, y };
  }
  throw new Error(`no ${g} in map`);
};
// Where to stand to use each station (map coordinates).
const STAND = {
  uplink: { x: 6, y: 3 },
  lift: { x: 15, y: 4 },
  pump: { x: 10, y: 14 },
  core: { x: 56, y: 35 },
  cells: { x: 21, y: 27 },
  broker: { x: 60, y: 5 },
  rig: { x: 25, y: 16 },
  boiler: { x: 35, y: 7 },
  memorial: { x: 46, y: 12 },
};

async function frameEval(page, fn, arg) {
  const frame = await (await page.locator('iframe.dcss-client').elementHandle()).contentFrame();
  return frame.evaluate(fn, arg);
}
const playerPos = (page) => frameEval(page, () => ({ ...window.require('game/player').pos }));
async function dce(page) {
  const text = await page.evaluate(() => window.__rogueArchive?.adapter.debug.ui?.dce ?? '');
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}
const ledger = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('dce.sponsor.v1') ?? 'null'));

let origin = null; // game coordinates of map (0,0)
const toGame = (p) => ({ x: p.x + origin.x, y: p.y + origin.y });

const BLOCKED = new Set([...'XvhwySlnu#QLKJHREMZO']);
const passable = (x, y) => y >= 0 && y < MAP.length && x >= 0 && x < MAP[y].length && !BLOCKED.has(MAP[y][x]);
/** Shortest 8-way route over the vault's map (static terrain; dry land only). */
function route(from, to, avoid = new Set()) {
  const key = (p) => `${p.x},${p.y}`;
  const prev = new Map([[key(from), null]]);
  const queue = [from];
  while (queue.length) {
    const p = queue.shift();
    if (p.x === to.x && p.y === to.y) break;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const q = { x: p.x + dx, y: p.y + dy };
        if ((dx || dy) && passable(q.x, q.y) && !avoid.has(key(q)) && !prev.has(key(q))) {
          prev.set(key(q), p);
          queue.push(q);
        }
      }
  }
  if (!prev.has(key(to))) throw new Error(`no route to ${key(to)}`);
  const path = [];
  for (let p = to; p && key(p) !== key(from); p = prev.get(key(p))) path.unshift(p);
  return path;
}
const STEP = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' };

/** Walks to a map cell one step at a time (fighting whatever stands in the way). */
async function travel(page, target, label) {
  // A peaceful crew member can stand in a corridor indefinitely (DCSS will not
  // swap places with non-allies): after a few steps without moving, route around
  // the blocked cell; clear the detour once the crawler moves again.
  const avoid = new Set();
  let last = null;
  let still = 0;
  for (let tries = 0; tries < 600; tries++) {
    const s = await rpg(page);
    if (!s || s.context === 'game-over') throw new Error(`${label}: game over`);
    if (s.context !== 'map') {
      // "Really walk into that cloud of steam?": yes (standing still in the
      // reactor's steam is worse than walking through it). --more--: continue.
      // Anything else (attack a peaceful?): no, and wait a turn. DCSS wants
      // uppercase here.
      const prompt = await page.evaluate(() => window.__rogueArchive.adapter.debug.text());
      if (/--more--/.test(prompt)) {
        await key(page, 'Enter', 300);
        continue;
      }
      const cloud = /Really walk into/.test(prompt);
      await key(page, cloud ? 'Y' : 'N', 300);
      if (!cloud) await key(page, 's', 300);
      continue;
    }
    const g = await playerPos(page);
    const here = { x: g.x - origin.x, y: g.y - origin.y };
    if (here.x === target.x && here.y === target.y) return true;
    const at = `${here.x},${here.y}`;
    still = at === last ? still + 1 : 0;
    if (!still) avoid.clear();
    last = at;
    let path = route(here, target, avoid);
    if (still >= 3) {
      avoid.add(`${path[0].x},${path[0].y}`);
      try {
        path = route(here, target, avoid);
      } catch {
        avoid.clear();
        await key(page, 's', 150);
        continue;
      }
    }
    const next = path[0];
    await key(page, STEP[`${next.x - here.x},${next.y - here.y}`], 120);
  }
  throw new Error(`${label}: could not reach ${JSON.stringify(target)}`);
}

/** Uses a station option through the console card (tap on phones). */
async function use(page, phone, station, opt) {
  await travel(page, STAND[station], station);
  const consoleCard = page.locator('[data-testid=dce-console]');
  await consoleCard.waitFor({ state: 'visible', timeout: 8000 });
  const button = consoleCard.locator(`.dce-opt[data-opt=${opt}]`);
  await button.waitFor({ state: 'visible', timeout: 5000 });
  const before = (await rpg(page)).player.turn;
  if (phone) await button.tap();
  else await button.click();
  await page.waitForTimeout(1200);
  return { before, after: (await rpg(page)).player.turn };
}

async function hubPick(page, phone, patterns) {
  for (const re of patterns) {
    const choice = page.locator('.dce-choice', { hasText: re }).first();
    await choice.waitFor({ state: 'visible', timeout: 10000 });
    if (phone) await choice.tap();
    else await choice.click();
    await page.waitForTimeout(300);
  }
}

async function openHub(page, phone) {
  const launcher = page.locator('.dcss-launcher');
  await launcher.waitFor({ timeout: 180000 });
  await page.waitForTimeout(800);
  const back = page.locator('[data-testid=dce-sponsor]');
  if (phone) await back.tap();
  else await back.click();
  await page.locator('[data-testid=dce-hub]').waitFor({ state: 'visible', timeout: 10000 });
}

async function stake(page, phone) {
  const button = page.locator('[data-testid=dce-stake]');
  await button.waitFor({ state: 'visible', timeout: 10000 });
  if (phone) await button.tap();
  else await button.click();
  await waitCtx(page, /start|map/, 240000);
  for (let i = 0; i < 10 && (await rpg(page)).context !== 'map'; i++) await page.waitForTimeout(1000);
  await waitCtx(page, 'map', 30000);
  await page.waitForTimeout(1500);
  const p = await playerPos(page);
  const arrival = glyph('{');
  origin = { x: p.x - arrival.x, y: p.y - arrival.y };
  return rpg(page);
}

/** Dismisses the end-of-game screens (more, inventory, Goodbye) until the office shows. */
async function throughEndScreens(page, phone) {
  const hub = page.locator('[data-testid=dce-hub]');
  const dock = page.getByRole('group', { name: 'Actions' });
  for (let i = 0; i < 30 && !(await hub.isVisible().catch(() => false)); i++) {
    const c = (await rpg(page))?.context;
    if (phone && (c === 'more' || c === 'game-over')) {
      const cont = dock.getByRole('button', { name: /^Continue/ });
      if (await cont.count()) await cont.first().tap();
    } else if (c && c !== 'launcher') {
      await key(page, 'Escape', 300);
      await key(page, 'Enter', 300);
    }
    await page.waitForTimeout(700);
  }
  await hub.waitFor({ state: 'visible', timeout: 30000 });
}

/** Abandons the character the way a player does: phone through the dock, desktop by keys. */
async function abandon(page, phone) {
  if (phone) {
    const dock = page.getByRole('group', { name: 'Actions' });
    await dock.getByRole('button', { name: 'More', exact: true }).tap();
    await page.getByRole('dialog').getByRole('button', { name: /^Quit \(abandon/ }).tap();
    await waitCtx(page, 'text', 20000);
    await dock.getByRole('button', { name: /^Abandon character/ }).tap();
  } else {
    await key(page, 'Control+q', 800);
    await waitCtx(page, 'text', 20000);
    await page.frameLocator('iframe.dcss-client').locator('body').pressSequentially('quit', { delay: 80 });
    await key(page, 'Enter', 800);
  }
  await throughEndScreens(page, phone);
}

async function saveAndResume(page, name) {
  // WebTiles coordinates are relative to where the player stood when the
  // game was loaded: remember the map cell and re-anchor after loading.
  const g0 = await playerPos(page);
  const here = { x: g0.x - origin.x, y: g0.y - origin.y };
  await key(page, 'S', 800);
  for (let i = 0; i < 4; i++) {
    const c = (await rpg(page))?.context;
    if (c === 'yesno') await key(page, 'y', 800);
    await page.waitForTimeout(800);
  }
  await page.locator('.dcss-launcher').waitFor({ timeout: 60000 });
  await page.reload();
  const launcher = page.locator('.dcss-launcher');
  await launcher.waitFor({ timeout: 180000 });
  await page.waitForTimeout(1000);
  await launcher.getByRole('button', { name: new RegExp(`^Continue ${name},`) }).click();
  await waitCtx(page, 'map', 180000);
  await page.waitForTimeout(1500);
  const g1 = await playerPos(page);
  origin = { x: g1.x - here.x, y: g1.y - here.y };
}

(async () => {
  const [base, out, scenario, device, profile] = process.argv.slice(2);
  const phone = device === 'phone';
  fs.mkdirSync(out, { recursive: true });
  const { ctx, browser, page, errors } = await open(base, { phone, profile });
  const tag = `${scenario}-${phone ? 'phone' : 'desk'}`;
  try {
    if (scenario === 'plain') {
      // A plain game is ordinary DCSS: no Kettleworks, no sponsor layer.
      const launcher = page.locator('.dcss-launcher');
      await launcher.waitFor({ timeout: 180000 });
      await launcher.getByLabel('New character').fill('PlainM04');
      await launcher.getByRole('button', { name: 'Start' }).click();
      await waitCtx(page, /start|map/, 240000);
      check('Plain game starts', true);
      return;
    }

    await openHub(page, phone);
    const story = await page.locator('[data-testid=dce-story]').innerText();
    const before = (await ledger(page)) ?? { debt: 300, credits: 60, standing: { board: 0, lamp: 0, quay: 0 } };
    console.log('office:', story.slice(0, 300).replace(/\n+/g, ' / '));
    await shot(page, `${out}/${tag}-office.png`);

    if (scenario === 'board') {
      await hubPick(page, phone, [/Assay Board/, /Marrow/, /Schematics/]);
      await shot(page, `${out}/${tag}-stake.png`);
      let s = await stake(page, phone);
      check('Staked crawler: Mountain Dwarf with a war axe, no creation prompts', /Mountain Dwarf/.test(s.player.species) && s.items.some((i) => /war axe/.test(i.name)), `${s.player.name}: ${s.player.species} ${s.player.title}; ${s.items.map((i) => i.name).join(', ')}`);
      let d = await dce(page);
      check('Kettleworks with Board contract', d?.run?.patron === 'board' && d.run.here, JSON.stringify(d?.run));
      await shot(page, `${out}/${tag}-arrival.png`);
      const t = await use(page, phone, 'uplink', 'map');
      d = await dce(page);
      check('Uplink: schematics map the Works (takes a turn)', d.run.mapped && t.after > t.before, `turn ${t.before}→${t.after}`);
      await shot(page, `${out}/${tag}-uplink.png`);
      await use(page, phone, 'core', 'prime');
      d = await dce(page);
      check('Core primed', d.run.core === 'primed');
      await shot(page, `${out}/${tag}-primed.png`);
      await saveAndResume(page, s.player.name);
      d = await dce(page);
      check('Save, reload, resume keeps the run state', d?.run?.core === 'primed' && d.run.mapped, JSON.stringify(d?.run));
      await use(page, phone, 'lift', 'board');
      d = await dce(page);
      check('Lift: Heartstone sent to the Board', d.run.core === 'sent_board');
      await shot(page, `${out}/${tag}-lift.png`);
      await travel(page, glyph('}'), 'downshaft');
      await key(page, '>', 2500);
      d = await dce(page);
      const l = await ledger(page);
      check('Leaving the Works settles the run', d.run.left && l.history.some((r) => r.name === s.player.name && r.outcome), `debt ${before.debt}→${l.debt}, board ${before.standing.board}→${l.standing.board}`);
      await shot(page, `${out}/${tag}-left.png`);
    } else if (scenario === 'lamp') {
      const warrant = await page.locator('.dce-choice', { hasText: /warrant/i }).count();
      await hubPick(page, phone, [/Lamplighters/, /Ysolde/]);
      const aids = await page.locator('.dce-choice').allInnerTexts();
      console.log('aids:', aids.join(' | '));
      check('Board standing unlocks the warrant aid', !before.standing || before.standing.board < 2 || aids.some((a) => /warrant/i.test(a)), `board ${before.standing?.board}, warrant offered ${warrant || aids.some((a) => /warrant/i.test(a))}`);
      await hubPick(page, phone, [/beacon/i]);
      let s = await stake(page, phone);
      check('Staked crawler is a Human Air Elementalist', /Human/.test(s.player.species), `${s.player.species} ${s.player.title}`);
      let d = await dce(page);
      check('Lamplighter crew starts peaceful for their own sponsor', d.run.crew === 'peaceful', d.run.crew);
      const t = await use(page, phone, 'uplink', 'drop');
      d = await dce(page);
      check('Uplink: supply drop delivered (takes a turn)', t.after > t.before && d.events.some((e) => e.id === 'drop'));
      await shot(page, `${out}/${tag}-drop.png`);
      await use(page, phone, 'core', 'vent');
      d = await dce(page);
      check('Core vented without shutdown codes: power off, grates drop', d.run.core === 'vented' && !d.run.power && d.run.cells === 'open', JSON.stringify(d.run));
      await shot(page, `${out}/${tag}-vented.png`);
      // Quit (abandon) the run: the sponsor settles it as given up.
      await abandon(page, phone);
      const outcome = await page.locator('[data-testid=dce-outcome]').innerText();
      console.log('outcome:', outcome.replace(/\n+/g, ' / '));
      check('Abandoned run shows its outcome in the office', /gave up the writ/.test(outcome));
      await shot(page, `${out}/${tag}-outcome.png`);
    } else if (scenario === 'memorial') {
      // The crawler after a death in the Works finds their cache.
      const fallen = before.memorial;
      await hubPick(page, phone, [/Assay Board|Quay/, /Marrow/, /Escort|Schematics/]);
      let s = await stake(page, phone);
      const t = await use(page, phone, 'memorial', 'take');
      const d = await dce(page);
      const card = await page.locator('[data-testid=dce-console]').innerText().catch(() => '');
      check('Next crawler finds the fallen crawler\'s cache', !!fallen && t.after > t.before && d.events.some((e) => /memorial|cache|took/i.test(e.id + e.text)), `fallen=${fallen}; ${card.slice(0, 120).replace(/\n+/g, ' / ')}`);
      await shot(page, `${out}/${tag}-memorial.png`);
      await abandon(page, phone);
    } else if (scenario === 'death') {
      await hubPick(page, phone, [/Quay/, /Pell/, /Escort/]);
      let s = await stake(page, phone);
      let d = await dce(page);
      check('Escort walks in with the crawler', d.run.aid === 'escort');
      // Stand in the flooded gallery and throw the arc breaker until it kills.
      await travel(page, STAND.pump, 'pump');
      const consoleCard = page.locator('[data-testid=dce-console]');
      for (let i = 0; i < 12; i++) {
        if (await page.locator('[data-testid=dce-hub]').isVisible().catch(() => false)) break;
        const c = (await rpg(page))?.context;
        if (c !== 'map') {
          await key(page, 'Escape', 600);
          await key(page, 'Enter', 600);
          continue;
        }
        const button = consoleCard.locator('.dce-opt[data-opt=arc]');
        if (!(await button.isVisible().catch(() => false))) break;
        if (phone) await button.tap();
        else await button.click();
        await page.waitForTimeout(1500);
        if (i === 0) await shot(page, `${out}/${tag}-arc.png`);
      }
      await throughEndScreens(page, phone);
      const outcome = await page.locator('[data-testid=dce-outcome]').innerText();
      console.log('outcome:', outcome.replace(/\n+/g, ' / '));
      const l = await ledger(page);
      check('Death in the Works: burial levy and a memorial for the next crawler', /burial levy/.test(outcome) && l.memorial === s.player.name, `memorial=${l.memorial}`);
      await shot(page, `${out}/${tag}-outcome.png`);
      const news = await page.locator('[data-testid=dce-story]').innerText();
      check('Office news reports the death', /died|fell|dead/i.test(news), news.slice(0, 200).replace(/\n+/g, ' / '));
    }
  } catch (e) {
    check('script', false, e.message);
    await shot(page, `${out}/${tag}-fail.png`).catch(() => {});
  } finally {
    check('No page errors', errors.length === 0, errors.join(' | '));
    console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
    if (results.some((r) => !r.ok)) process.exitCode = 1;
    await (browser ?? ctx).close();
  }
})();
