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

/** Fights whatever is next to the crawler (auto-fight), for a while. */
async function fight(page, rounds = 30) {
  for (let i = 0; i < rounds; i++) {
    const s = await rpg(page);
    if (!s || s.context === 'game-over' || !s.player) return;
    const d = await page.evaluate(() => window.__rogueArchive.adapter.debug.map);
    if (!d.hostiles) return;
    if (s.context !== 'map') {
      await key(page, 'Escape', 300);
      continue;
    }
    await key(page, 'Tab', 400);
  }
}

/** Travels to a map cell with the level map (X, cursor, '.'), fighting on the way. */
async function travel(page, target, label) {
  const goal = toGame(target);
  for (let attempt = 0; attempt < 25; attempt++) {
    const s = await rpg(page);
    if (s.context === 'game-over' || !s.player) throw new Error(`${label}: game over`);
    if (s.context !== 'map') {
      await key(page, 'Escape', 300);
      continue;
    }
    const p = await playerPos(page);
    let dx = goal.x - p.x;
    let dy = goal.y - p.y;
    if (!dx && !dy) return true;
    const d = await page.evaluate(() => window.__rogueArchive.adapter.debug.map);
    if (d.adjacent) {
      await fight(page);
      continue;
    }
    await key(page, 'X', 600);
    const keys = [];
    while (Math.abs(dx) >= 8) keys.push(dx > 0 ? 'L' : 'H'), (dx -= Math.sign(dx) * 8);
    while (Math.abs(dy) >= 8) keys.push(dy > 0 ? 'J' : 'K'), (dy -= Math.sign(dy) * 8);
    while (dx) keys.push(dx > 0 ? 'l' : 'h'), (dx -= Math.sign(dx));
    while (dy) keys.push(dy > 0 ? 'j' : 'k'), (dy -= Math.sign(dy));
    for (const k of keys) await key(page, k, 40);
    await key(page, '.', 600);
    // Travel runs until arrival or an interruption (a monster comes into view).
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(250);
      const c = (await rpg(page))?.context;
      if (c === 'map' || c === 'game-over') break;
    }
    const after = await rpg(page);
    if (after.context !== 'map') await key(page, 'Escape', 300);
    const d2 = await page.evaluate(() => window.__rogueArchive.adapter.debug.map);
    if (d2.hostiles) await fight(page);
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

async function saveAndResume(page, name) {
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
      await launcher.getByLabel(/Plain game|New character/).fill('PlainM04');
      await launcher.getByRole('button', { name: 'Start' }).click();
      await waitCtx(page, /start|map/, 240000);
      check('Plain game starts', true);
      return;
    }

    await openHub(page, phone);
    const story = await page.locator('[data-testid=dce-story]').innerText();
    const before = await ledger(page);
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
      await key(page, 'Control+q', 800);
      for (let i = 0; i < 6; i++) {
        const c = (await rpg(page))?.context;
        if (c === 'yesno' || c === 'text') await page.frameLocator('iframe.dcss-client').locator('body').pressSequentially('yes');
        await key(page, 'Enter', 800);
        if (await page.locator('[data-testid=dce-hub]').isVisible().catch(() => false)) break;
      }
      await page.locator('[data-testid=dce-hub]').waitFor({ state: 'visible', timeout: 60000 });
      const outcome = await page.locator('[data-testid=dce-outcome]').innerText();
      console.log('outcome:', outcome.replace(/\n+/g, ' / '));
      check('Abandoned run shows its outcome in the office', /gave up the writ/.test(outcome));
      await shot(page, `${out}/${tag}-outcome.png`);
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
      for (let i = 0; i < 12 && !(await page.locator('[data-testid=dce-hub]').isVisible().catch(() => false)); i++) {
        await key(page, 'Escape', 700);
        await key(page, 'Enter', 700);
      }
      await page.locator('[data-testid=dce-hub]').waitFor({ state: 'visible', timeout: 60000 });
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
