// Browser play check of the crawler expansion on the real wasm build.
// Usage: node tools/playtest/browser.cjs BASE_URL OUT_DIR [phone|desktop] [name] [choice-index]
// Plays by ordinary keys (explore, auto-fight, stairs) and the interface's panels;
// reports what the System, regions, new monsters and boxes did.
const { chromium, devices } = require('playwright');

const [base, out, mode = 'desktop', name = 'Tester', pickIdx = '0'] = process.argv.slice(2);
const results = [];
const check = (n, ok, d = '') => { results.push([n, ok]); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d && !ok ? ' -- ' + d : ''}`); };

const dbg = (page) => page.evaluate(() => {
  const d = window.__rogueArchive?.adapter.debug;
  return d ? { context: d.context, player: d.player, ui: d.ui, map: d.map, text: d.text(),
               sheet: d.sheet ?? null } : null;
});

async function until(page, fn, timeout, label) {
  const t0 = Date.now(); let s;
  while (Date.now() - t0 < timeout) { s = await dbg(page); if (s && fn(s)) return s; await page.waitForTimeout(250); }
  throw new Error('timeout ' + label + ' ctx=' + s?.context);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(mode === 'phone' ? { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } : { viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const frame = () => page.frameLocator('iframe.dcss-client');
  const tap = async (loc) => (mode === 'phone' ? loc.tap() : loc.click());
  const keys = async (k, wait = 350) => { await page.keyboard.press(k); await page.waitForTimeout(wait); };
  const shot = async (f) => { await page.screenshot({ path: `${out}/${mode}-${f}.png` }); };

  await page.goto(base + '?debug=1#/play/dcss');
  const launcher = page.locator('.dcss-launcher');
  await launcher.waitFor({ timeout: 120000 });
  await launcher.getByLabel('New character').fill(name);
  await launcher.getByRole('button', { name: 'Start' }).click();
  await until(page, (s) => s.context && s.context !== 'launcher', 240000, 'creation');
  // Survivor creation: occupation menu (OCC = row index), attribute screen
  // (accept the occupation's suggestion with Done), civilian skill picks,
  // review (y). Taps on phones, clicks on desktop.
  const menuTitle = () => page.evaluate(() => {
    const d = document.querySelector('iframe.dcss-client')?.contentDocument;
    const pops = d?.querySelectorAll('.ui-popup'); return pops?.length ? pops[pops.length - 1].textContent : '';
  });
  // The rows of the open menu, one string each (letter, then the item).
  const menuRows = () => page.evaluate(() => {
    const d = document.querySelector('iframe.dcss-client')?.contentDocument;
    const pops = d?.querySelectorAll('.ui-popup'); if (!pops?.length) return [];
    return [...pops[pops.length - 1].querySelectorAll('.menu_contents li')].map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim());
  });
  // Mark ground to keep off on the level map (a travel exclusion, as a
  // player sets with X then R): auto-explore and travel then go round it.
  const exclude = async (from, at, r = 6) => {
    if (!from || !at) return;
    await keys('X', 500);
    let dx = at.x - from.x, dy = at.y - from.y;
    while (dx || dy) {
      const k = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${Math.sign(dx)},${Math.sign(dy)}`];
      await keys(k, 60); dx -= Math.sign(dx); dy -= Math.sign(dy);
    }
    await keys('R', 200); await keys(String(r), 300);
    await keys('Escape', 300);
  };
  const clearExcludes = async () => { await keys('X', 500); await keys('Control+e', 300); await keys('Escape', 300); };
  let attrDone = false;
  for (let i = 0; i < 40; i++) {
    const s = await dbg(page);
    if (s?.context === 'map') break;
    const title = await menuTitle();
    const rows = frame().locator('.ui-popup .menu_contents li.selectable');
    if (/Before the dungeon took you/.test(title) && await rows.count()) {
      const o = rows.nth(Number(process.env.OCC ?? pickIdx) % (await rows.count()));
      console.log('   occupation: ' + (await o.textContent()).trim().slice(0, 60));
      await tap(o); await page.waitForTimeout(600);
      if (/Before the dungeon/.test(await menuTitle())) await tap(o);
    } else if (/What were you good at/.test(title) && await rows.count()) {
      await tap(rows.first());
    } else if (/more attribute points? \(a-e add/.test(title)) {
      // ATTR_KEYS: the player's own redistribution of the 50 points (A-E take
      // a point back, a-e place one), e.g. "DEEccc" moves three into CON.
      for (const k of (attrDone ? '' : process.env.ATTR_KEYS || '')) await keys(k, 350);
      if (!attrDone && process.env.ATTR_KEYS) console.log('   attributes: ' + ((await menuTitle()).match(/Strength[\s\S]*?Charisma\s*\d+/)?.[0] || '').replace(/\s+-[^\n]*?(?=Dexterity|Constitution|Intelligence|Charisma|$)/g, ' ').replace(/\s+/g, ' '));
      attrDone = true;
      await keys('z', 700);
    } else if (/Enter or y: begin/.test(title)) {
      await keys('y', 900);
    } else if (s?.context === 'more') await keys('Enter', 500);
    await page.waitForTimeout(900);
  }
  let s = await until(page, (x) => x.context === 'map', 60000, 'map');
  await page.waitForTimeout(2500);
  for (let i = 0; i < 3; i++) { const ov = page.locator('[data-testid="wt-broadcast"] button, .wt-broadcast button').first(); if (await ov.count() && await ov.isVisible()) await tap(ov); else break; }
  check('character created and on the map', true);
  await shot('start');

  // Floor 1 interface: open each panel as a player would (phones keep some
  // under More) and read what it shows.
  const openPanel = async (id) => {
    for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 400);
    if (!(await page.locator(`[data-panel="${id}"]:visible`).count())) await tap(page.locator('[data-panel="more"]:visible').first());
    await tap(page.locator(`[data-panel="${id}"]:visible`).first());
    await page.waitForTimeout(700);
    return (await page.locator('[data-testid="wt-panel"]').first().textContent().catch(() => '')) || '';
  };
  let pt = await openPanel('hero');
  await shot('hero');
  check('hero sheet: Human, class Unassigned, five attributes',
        /Human/.test(pt) && /Unassigned/.test(pt) && ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Charisma'].every((a) => pt.includes(a)),
        pt.slice(0, 300));
  check('hero sheet names the Earth occupation', /Before\s*\w|Occupation/i.test(pt), pt.slice(0, 200));
  await keys('Escape', 500);
  pt = await openPanel('skills');
  await shot('skills');
  check('skills panel shows ranks and practice', /Rank \d/.test(pt) && /practice/i.test(pt), pt.slice(0, 300));
  await keys('Escape', 500);
  pt = await openPanel('map');
  await shot('map');
  check('district map panel shows the discovered district', (await page.locator('[data-testid="district-map"]:visible').count()) > 0, pt.slice(0, 200));
  await keys('Escape', 500);
  for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 400);

  const seen = { sys: new Set(), ach: new Set(), regions: new Set(), mons: new Set(), boxes: 0 };
  const NEW = ['scrap drone', 'sentry turret', 'desperate crawler', 'raider chief', 'mutant hulk',
               'glowing mutant', 'shredder bot', 'settler', 'captive crawler'];
  let passages = 0, retreats = 0, overlays = 0;
  let text = '', depth = 1, dead = false, steps = 0, stall = 0;
  const places = new Set();  // 'Floor N · District' labels visited
  if (s.player?.place) places.add(s.player.place);
  const scan = (t) => {
    for (const m of t.matchAll(/ACHIEVEMENT: ([^*\n]+?) \*\*\*/g)) seen.ach.add(m[1]);
    for (const m of t.matchAll(/New Territory: ([^*\n]+?) \*\*\*/g)) seen.regions.add(m[1].trim());
    for (const m of t.matchAll(/System: ([^\n]+)/g)) seen.sys.add(m[1].trim());
    for (const n of NEW) if (t.includes(n) && !seen.mons.has(n)) { seen.mons.add(n); fresh.push(n); }
  };
  const fresh = [];
  // Hero panel lists System achievements; open a reward box from its bag card. Runs as soon as the
  // first achievement lands (bots often die before the end).
  let uiChecked = false;
  const uiCheck = async () => {
    uiChecked = true;
    for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 500);
    s = await dbg(page);
    if (s.context === 'map') {
      await tap(page.locator('[data-panel="hero"]:visible').first());
      await page.waitForTimeout(600);
      await shot('hero');
      await keys('Escape', 500);
      // Feats lists every achievement (on phones it is under More).
      if (!(await page.locator('[data-panel="feats"]:visible').count())) await tap(page.locator('[data-panel="more"]:visible').first());
      await tap(page.locator('[data-panel="feats"]:visible').first());
      await page.waitForTimeout(600);
      const n = await page.locator('[data-testid="wt-panel"] .wt-ach').count();
      check('feats panel lists achievements', n >= 1 && n === (s.ui?.achievements?.length ?? -1), `rows ${n}, ui ${s.ui?.achievements?.length}`);
      await keys('Escape', 500);
      // Outside a safe room the box stays shut.
      await openBox(false);
      for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 500);
    }
  };
  // Open a reward box from its bag card. Outside a safe room it must refuse;
  // inside, everything in it is delivered (no choice menu).
  let boxOpened = false;
  const openBox = async (inside) => {
    for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 500);
    await tap(page.locator('[data-panel="bag"]:visible').first());
    await page.waitForTimeout(600);
    const boxRow = page.locator('[data-testid="wt-bag-list"] .wt-row[data-item]', { hasText: /Box/ }).first();
    if (!(await boxRow.count())) { console.log('   (no box in the bag)'); await keys('Escape', 400); return; }
    await tap(boxRow);
    await page.locator('[data-testid="item-card"]').waitFor({ timeout: 4000 });
    await shot(inside ? 'box-card-safe' : 'box-card');
    const ev = page.locator('[data-testid="item-card"] [data-action]', { hasText: /Evoke|Open|Use/i }).first();
    check('box card offers an action', (await ev.count()) > 0);
    if (await ev.count()) {
      const before = (await dbg(page)).text;
      await tap(ev);
      // Several boxes: the game asks whether to open them all together.
      let t = await dbg(page);
      // A phone can take a while to show the delivery; the reveal overlay
      // counts as the box opening too.
      for (let w = 0; w < 30 && !/Open all|You open|only open inside/.test(t.text.replace(before, ''))
           && !(await page.locator('[data-testid="wt-box-skip"]:visible').count()); w++) { await page.waitForTimeout(400); t = await dbg(page); }
      await page.waitForTimeout(800); t = await dbg(page);
      if (/Open all[^\n]*$/.test(t.text.trimEnd()) || (/Open all/.test(t.text.replace(before, '')) && !/You open/.test(t.text.replace(before, '')))) { await keys('y', 1500); t = await dbg(page); }
      const added = t.text.replace(before, '');
      await shot(inside ? 'box-opened' : 'box-refused');
      if (inside) {
        boxOpened = /You open the \w+ [\w ]*Box/.test(added);
        check('box opens inside a safe room', /You open the \w+ [\w ]*Box/.test(added), added.slice(-300));
        check('whole contents delivered, no choice menu',
              (added.match(/You (take|find|receive|learn)/g) || []).length >= 2 && !/take one/.test(added), added.slice(-300));
      } else {
        check('box refuses to open outside a safe room', /only open inside a safe room/.test(added), added.slice(-300));
      }
    }
    for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 500);
  };
  // Tap a creature on the map itself (not a list): the inspection card shows
  // its name and disposition in words.
  // Read a creature's inspection card (free in game time), as a careful
  // player does with anything new: the attack table there says whether it
  // poisons, shocks or bursts.
  const readKinds = new Set();
  const readCreature = async (mon) => {
    mon = await freshPos(mon);
    const r = await page.evaluate(([x, y]) => window.__rogueArchive?.adapter.debug.cellRect(x, y), [mon.x, mon.y]);
    if (!r) return '';
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (mode === 'phone') await page.touchscreen.tap(cx, cy); else await page.mouse.click(cx, cy);
    const card = page.locator('[data-testid="wt-inspect"]');
    await card.waitFor({ timeout: 3000 }).catch(() => {});
    const t = (await card.first().textContent().catch(() => '')) || '';
    await keys('Escape', 400);
    return t;
  };
  let inspected = false;
  // Creatures move: look up where this one stands now, just before tapping.
  const freshPos = async (mon) => ((await dbg(page))?.map?.monsters || []).filter((m) => m.name === mon.name).sort((a, b) => a.d - b.d)[0] || mon;
  const inspectCreature = async (mon) => {
    inspected = true;
    const card = page.locator('[data-testid="wt-inspect"]');
    let ok = false, name = '', disp = '';
    // A creature can step away between reading the map and the tap landing:
    // a tap that finds only floor is closed and tried once more.
    for (let tryN = 0; tryN < 3 && !(ok && disp); tryN++) {
      if (tryN) { await keys('Escape', 400); await page.waitForTimeout(300); }
      mon = await freshPos(mon);
      const r = await page.evaluate(([x, y]) => window.__rogueArchive?.adapter.debug.cellRect(x, y), [mon.x, mon.y]);
      if (!r) { inspected = false; return; }
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (mode === 'phone') await page.touchscreen.tap(cx, cy); else await page.mouse.click(cx, cy);
      await card.waitFor({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(800);
      ok = await card.isVisible().catch(() => false);
      name = ok ? await page.locator('[data-testid="wt-inspect-name"]').first().textContent().catch(() => '') : '';
      disp = ok ? await page.locator('[data-testid="wt-inspect"] [data-testid="wt-disposition"]').first().textContent().catch(() => '') : '';
      if (tryN && ok) console.log(`   inspect retry ${tryN}: ${name}`);
    }
    await shot('inspect');
    check('tapping a creature on the map opens its inspection card', ok && !!name, `mon ${mon.name}`);
    check('inspection names its attitude in words', /hostile|wary|neutral|friendly|allied|surrender|unknown/i.test(disp || ''), disp);
    console.log(`   inspected: ${name} -- ${disp}`);
    await keys('Escape', 500);
  };
  // ---- Ordinary play toward the Floor 1 stairwell ------------------------
  // Everything the bot decides on is what the player sees: the message log,
  // the status lights, the inventory, creatures in view, and the text the
  // game prints when the crawler stands on an entrance ("There is a passage
  // leading to X here"). No map data, no wizard mode, no healing.
  const STYLE = process.env.STYLE || 'any';          // unarmed | martial | magic | practical | any
  const MIN_DIST = Number(process.env.MIN_DIST || 3); // districts to see before descending
  let route = Number(process.env.ROUTE || 0);         // varies which entrance is tried first
  const dists = new Set();                            // district names visited
  const districtOf = (place) => ((/·\s*(.+)$/.exec(place || '') || [])[1]?.trim() || place || '').replace(/^the /i, '');
  if (s.player?.place) dists.add(districtOf(s.player.place));
  const stairInfo = {};                                // place -> { hop, descs }
  let lastGear = [];
  const log = { killed: {}, uses: [], kills: 0, descended: false, descent: null, route: [], weapon: null, learned: [], deathCause: '', avoided: [] };
  let lastEntranceFail = '', lastScreenText = '', arrivedAt = null, lastBeat = Date.now();
  const bossWays = new Set();
  const bossMaps = new Set();   // district#map id of boss ground seen
  const dangerDist = {};   // district -> XL when lightning drove the crawler out: kept out of until 2 levels stronger
  const triedPots = new Set();
  let scanLines = [];
  const talkTried = new Set(); let talkRound = 0, socialTries = 0;
  const withdrawals = {}, avoidEpisodes = {};
  let weaponSeenHere = '', handSteps = 0; const triedItems = new Set();
  const stuckTimes = {};
  const recentPos = [];
  const stopShort = {};
  let unseenFlee = 0;
  const hostileNear = (st) => (st.map?.monsters || []).some((m) => m.att === 0 && m.d <= 3);
  let excluded = 0, zapped = 0, stuckAt = { k: '', n: 0 }, frozeAt = { t: -1, n: 0 }, warned = 0, skillRead = 0, armourTries = 0;
  const learnedDanger = new Set(['ballistomycete spore']);   // creatures that poisoned this crawler: kept clear of afterwards
  let lastP = s.player, lastSkills = [], avoided = 0, mapSteps = 0, lastPlace = s.player?.place || '', weaponTries = 0, lastTomeTry = '', tomeTries = 0;
  const shopsBrowsed = new Set(), bookShopTried = new Set(), safeTries = {};
  let knowSeenAt = '';
  const scrollRefused = new Set(), spellRefused = new Set();
  const items = () => page.evaluate(() => window.__rogueArchive?.adapter.debug.items ?? []);
  const letterOf = (list, re) => list.find((it) => re.test(it.name))?.letter;
  const settleTime = async () => {
    for (let i = 0; i < 60; i++) {
      const before = (await dbg(page))?.player?.time;
      await page.waitForTimeout(350);
      const after = await dbg(page);
      if (after?.context !== 'map') { await keys('Escape', 300); continue; }
      if (after.player?.time === before) break;
    }
  };
  const backToMap = async () => { for (let i = 0; i < 8 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 300); };
  const newText = async (before) => { const t = (await dbg(page)).text; return t.length >= before.length && t.startsWith(before.slice(0, 50)) ? t.slice(before.length) : t.slice(-1500); };
  const evoke = async (letter, what) => { await keys('V', 400); await keys(letter, 900); await backToMap(); log.uses.push(what); steps++; };

  // Walk to something the crawler has seen on this map, through the game's
  // own search (Ctrl-F) and travel, as a player would. Returns true when the
  // crawler ends up standing on it.
  const travelTo = async (query, want, label) => {
    let reached = false;
    for (let leg = 0; leg < 6 && !reached; leg++) {
      const bl = (await dbg(page)).text;
      await keys('Control+f', 600);
      await page.keyboard.type(query); await keys('Enter', 900);
      if ((await dbg(page)).context === 'map') break;
      const mt = (await menuTitle()).replace(/\s+/g, ' ').replace(/_/g, ' ');
      const mm = [...mt.matchAll(/(?:^|\s)([a-zA-Z]) - \[[^\]]+\] ([^\[]*)/g)].find((e) => want.test(e[2]));
      if (!mm) { await backToMap(); break; }
      if (leg === 0) console.log(`   ${label} seen: ` + mm[2].trim().slice(0, 80));
      await keys(mm[1], 900); await keys('.', 900);
      await backToMap(); await settleTime();
      const said = await newText(bl);
      reached = /You see here|Things that are here|There are several objects here|There is an? [^.]*(door|entrance)[^.]* here/.test(said.slice(-300));
      if ((await dbg(page)).map?.monsters?.some((m) => m.att === 0 && !/fungus|shroom|sporangium|ballistomycete$|plant|lichen|toadstool|mushroom|bush|briar|oklob|turret|statue|totem/i.test(m.name))) break;
    }
    return reached;
  };

  // The entrance the crawler stands on, as the game describes it.
  const hereDesc = (t) => { const m = [...t.matchAll(/There is an? ([^.\n]*?(?:leading (?:to|further|down|back)|stairwell|shaft)[^.\n]*?) here/gi)]; return m.length ? m[m.length - 1][1] : ''; };
  const takeEntrance = async (desc) => {
    const before = (await dbg(page)).text;
    await keys('>', 1500);
    if ((await dbg(page)).context !== 'map') await keys('y', 1200);
    await backToMap();
    const p = (await dbg(page)).player;
    const added = await newText(before);
    if (/sealed/.test(added)) { console.log('   stairwell sealed: ' + added.slice(-160)); return false; }
    const fl = Number(/Floor (\d+)/.exec(p.place || '')?.[1] || depth);
    log.route.push(`${districtOf(lastPlace)} -> ${desc}`);
    if (fl > depth) { depth = fl; log.descended = true; log.descent = { steps, xl: p.xl, hp: `${p.hp}/${p.hp_max}`, place: p.place }; }
    if (p.place && !places.has(p.place)) { places.add(p.place); await shot('place' + places.size); }
    dists.add(districtOf(p.place));
    passages++;
    arrivedAt = { place: p.place, pos: p.pos && { ...p.pos }, back: true, via: `${lastPlace}|${desc}`, from: lastPlace };
    mapSteps = 0;
    return true;
  };
  // Travel refused because a creature is nearby: fight it, unless it is a
  // named boss or a known danger and the crawler is hurt, then step away.
  const nearbyRefused = async (said) => {
    const nm = (/([A-Z][\w' -]*?|[Aa]n? [a-z ]+?) is nearby!/.exec(said) || [])[1] || '';
    const d = await dbg(page);
    const p = d?.player, mons = (d?.map?.monsters || []).filter((m) => m.att === 0);
    const hpf = p ? p.hp / Math.max(1, p.hp_max) : 1;
    const named = /^[A-Z]/.test(nm);
    const danger = mons.find((m) => (named && m.name.toLowerCase().includes(nm.toLowerCase().split(' ')[0])) || learnedDanger.has(m.name) || m.threat >= 3);
    if (danger && p?.pos && (named ? hpf < 0.9 || (p.xl ?? 1) < 5 : hpf < 0.7 || danger.threat >= 3)) {
      const DIRS = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
      for (let i = 0; i < 3; i++) {
        const q = (await dbg(page))?.player?.pos; if (!q) break;
        const best = Object.entries(DIRS).map(([k, [dx, dy]]) => ({ k, dist: Math.max(Math.abs(q.x + dx - danger.x), Math.abs(q.y + dy - danger.y)) }))
          .sort((a, b) => b.dist - a.dist)[0];
        await keys(best.k, 250);
      }
      console.log(`   travel refused near ${nm || danger.name}: stepped away`);
      await backToMap(); return;
    }
    for (let i = 0; i < 4; i++) await keys('Tab', 300); await backToMap();
  };
  // Walk to the next '>' entrance on the level map, read what it is, and
  // take it if it is where the crawler wants to go.
  const chooseEntrance = async (force, depth = 0) => {
    if (force && excluded && mapSteps > 600) { await clearExcludes(); excluded = 0; }
    const place0 = (await dbg(page)).player.place;
    // The district map (the Map panel) says which map this is and which known
    // neighbours are still unvisited: what a player reads before choosing.
    const world = await page.evaluate(() => window.__rogueArchive?.adapter.debug.ui?.world || null).catch(() => null);
    const place = world && world.here !== undefined ? `${place0}#${world.here}` : place0;
    const fresh = new Set();
    if (world?.maps && world?.links) {
      const byId = Object.fromEntries(world.maps.map((m) => [m.i, m]));
      for (const l of world.links) {
        const other = l.a === world.here ? l.b : l.b === world.here ? l.a : null;
        if (other === null || other < 0) continue;
        const m = byId[other];
        if (m && !m.v) fresh.add((m.d || '').replace(/^the /i, ''));
      }
    }
    const st = stairInfo[place] ||= { hop: route % 3, descs: [] };
    st.hop++;
    // The ways out this crawler has seen on this map, from the game's own
    // search (Ctrl-F): each passage is listed with where it leads, so a
    // player picks one by name and travels to it.
    {
      await keys('Control+f', 600); await page.keyboard.type('@/leading|stairwell'); await keys('Enter', 900);
      const rows = (await dbg(page)).context !== 'map' ? await menuRows().catch(() => []) : [];
      const ways = rows.map((r) => /^([a-zA-Z]) - \[([^\]]+)\] (?:an? |the )?(.*)$/.exec(r.replace(/_/g, ' ').trim()))
        .filter(Boolean).map((m) => ({ k: m[1], desc: m[3].trim() })).filter((w) => !/collapsed/i.test(w.desc));
      if (ways.length) {
        const xl = s.player?.xl ?? 1;
        const AVOIDW = new RegExp(process.env.AVOID || 'side area|Scrapyard', 'i');
        const toOf = (d) => ((/(?:leading to|further into|side area of) (.+)$/.exec(d) || [])[1] || d).replace(/^the /i, '').trim();
        const here = districtOf(place0);
        const sideOf = (w) => /side area/i.test(w.desc) || (xl < 3 && AVOIDW.test(w.desc) && toOf(w.desc) !== here)
          || (dangerDist[toOf(w.desc)] !== undefined && xl < dangerDist[toOf(w.desc)] + 2);
        const bossOf = (w) => bossWays.has(`${place0}|${w.desc}`) && xl < 5;
        const rot = (list) => list[st.hop % list.length];
        let pick = null;
        const stair = ways.find((w) => /stairwell down/i.test(w.desc));
        if (stair && (dists.size >= MIN_DIST || force)) pick = stair;
        else if (stair && st.hop % 5 === 1) console.log(`   found ${stair.desc}; ${dists.size}/${MIN_DIST} districts seen, exploring on`);
        const others = ways.filter((w) => !/stairwell/i.test(w.desc));
        if (!pick) {
          const unv = others.filter((w) => fresh.has(toOf(w.desc)) && !sideOf(w) && !bossOf(w));
          const fine = others.filter((w) => !sideOf(w) && !bossOf(w));
          const newer = fine.filter((w) => !dists.has(toOf(w.desc)));
          // Not straight back the way the crawler came, while another way exists.
          const notBack = (l) => { const f = l.filter((w) => !(arrivedAt?.place === place0 && arrivedAt?.from && toOf(w.desc) === districtOf(arrivedAt.from))); return f.length ? f : l; };
          if (unv.length) { pick = rot(unv); pick.why = ' (an unvisited map, by the district map)'; }
          else if (newer.length) pick = rot(newer);
          // Every other way only shuttles between maps already walked: a
          // crawler boxed in this long crosses the boss's ground carefully.
          else if (st.hop > 8 && others.some(bossOf)) { pick = rot(others.filter(bossOf)); pick.why = ' (boss ground: every other way is walked)'; }
          else if (fine.length) pick = rot(notBack(fine));
          else if (force || st.hop > 6) {
            const tiers = [others.filter((w) => !bossOf(w) && !sideOf(w)), others.filter((w) => !bossOf(w)), others];
            pick = rot(tiers.find((l) => l.length));
          }
        }
        if (!pick) { await backToMap(); if (st.hop % 5 === 1) console.log(`   no way out suits yet (${ways.map((w) => w.desc).join('; ').slice(0, 200)})`); return; }
        if (process.env.DEBUG_TRAVEL) { await shot('travel-menu-' + st.hop); console.log('   [travel] rows ' + JSON.stringify(rows).slice(0, 300) + ' pick ' + pick.k); }
        const tPick = (await dbg(page))?.player?.time;
        if (process.env.TRAVEL_CLICK) {
          const row = page.frameLocator('iframe.dcss-client').locator('.ui-popup .menu_contents li', { hasText: pick.desc }).first();
          console.log('   [travel] clicking row: ' + (await row.count()));
          await row.click().catch((e) => console.log('   [travel] click failed ' + e.message.slice(0, 80)));
          await page.waitForTimeout(900);
        } else await keys(pick.k, 900);
        // Choosing a result shows it on the level map, cursor on it: "."
        // travels there (as the old level-map route did).
        if ((await dbg(page))?.context !== 'map') await keys('.', 900);
        if (process.env.DEBUG_TRAVEL) { const d = await dbg(page); console.log(`   [travel] after pick ctx ${d.context} t ${d.player?.time} :: ${(d.text || '').slice(-200).replace(/\n/g, ' / ')}`); await shot('travel-pick-' + st.hop); }
        // Travel runs without asking for input, so the interface can still
        // say "menu" while the crawler walks: wait for the walking to stop
        // (Escape now would cancel it), then tidy up.
        {
          let last = tPick, still = 0;
          for (let i = 0; i < 120 && still < 4; i++) {
            await page.waitForTimeout(350);
            const t = (await dbg(page))?.player?.time;
            if (t !== last) { last = t; still = 0; } else still++;
          }
          if (process.env.DEBUG_TRAVEL) { const d = await dbg(page); console.log(`   [travel] waited: t ${tPick} -> ${d.player?.time} ctx ${d.context} pos ${JSON.stringify(d.player?.pos)}`); await shot('travel-after-' + st.hop); }
        }
        await backToMap(); await settleTime();
        const b2 = (await dbg(page)).text;
        await keys(';', 700); await backToMap();
        const desc = hereDesc(await newText(b2)) || hereDesc((await dbg(page)).text.slice(-400));
        if (desc && desc.replace(/^the /i, '') === pick.desc.replace(/^the /i, '')) {
          console.log(`   taking ${desc}${/stairwell/i.test(desc) ? ` after ${dists.size} districts` : pick.why || ''}`);
          await takeEntrance(desc);
        } else {
          console.log(`   travel to ${pick.desc} stopped short: ${(await newText(b2)).trim().slice(-120).replace(/\n/g, ' / ')}`);
          // The bot's own exclusions round warned ground can leave travel no
          // route at all: after three tries, lift them and cross openly.
          const sk = `${place0}|${pick.desc}`;
          stopShort[sk] = (stopShort[sk] || 0) + 1;
          if (stopShort[sk] % 3 === 0) { console.log('   travel blocked by own exclusions: cleared them'); await clearExcludes(); excluded = 0; }
          lastEntranceFail = (await dbg(page)).text;
          const said = (await newText(b2));
          const scr = ((await dbg(page))?.text || '').slice(-300);
          if (/is nearby!/.test(said)) await nearbyRefused(said);
          else if (/is nearby!/.test(scr)) await nearbyRefused(scr);
        }
        return;
      }
      await backToMap();
    }
    const tb = (await dbg(page)).text;
    await keys('X', 700);
    for (let i = 0; i < st.hop; i++) await keys('>', 250);
    if (process.env.DEBUG_ENT && st.hop < 5) { await shot('levelmap-' + st.hop); console.log('   levelmap ctx ' + (await dbg(page)).context + ': ' + (await dbg(page)).text.slice(-160).replace(/\n/g, ' / ')); }
    await keys('.', 600);
    // Travel can ask first (a confirmation): read it and answer yes, as a
    // player would; anything else is cancelled.
    for (let q = 0; q < 3 && (await dbg(page)).context !== 'map'; q++) {
      const ask = ((await dbg(page)).text || '').slice(-200);
      const pop = await menuTitle().catch(() => '');
      if (/\?\s*\(?[yY]\/[nN]/.test(ask + pop)) { console.log('   travel asked: ' + (pop || ask).trim().slice(-120).replace(/\n/g, ' / ')); await keys('y', 600); }
      else break;
    }
    await backToMap();
    await settleTime();
    const travelSaid = (await newText(tb)).trim().slice(-200);
    // Look at what is underfoot, as a player would (';').
    const before = (await dbg(page)).text;
    await keys(';', 700); await backToMap();
    let desc = hereDesc(await newText(before));
    if (!desc) desc = hereDesc((await dbg(page)).text.slice(-400));
    if (/collapsed/i.test(desc)) desc = '';
    if (!desc) {
      console.log(`   no entrance reached on hop ${st.hop}: ${travelSaid.replace(/\n/g, ' / ')}`); lastEntranceFail = (await dbg(page)).text;
      // Travel refused because something is near: deal with it as a player
      // would (auto-fight goes for the nearest hostile in view).
      if (/is nearby!/.test(travelSaid)) await nearbyRefused(travelSaid);
      // The level map's stair key also stops at shops and fountains: on to
      // the next one.
      else if (depth < 12 && /entrance to [^/]*'s|Shoppe?|Emporium|Store|Boutique|fountain|altar/i.test(travelSaid.slice(-120))) return chooseEntrance(force, depth + 1);
      return;
    }
    if (!st.descs.includes(desc)) st.descs.push(desc);
    const cycled = st.hop > st.descs.length + 1;
    if (/stairwell down/i.test(desc)) {
      if (dists.size >= MIN_DIST || force) { console.log(`   taking ${desc} after ${dists.size} districts`); await takeEntrance(desc); }
      else console.log(`   found ${desc}; ${dists.size}/${MIN_DIST} districts seen, exploring on`);
      return;
    }
    const to = ((/(?:leading to|further into|side area of) (.+)$/.exec(desc) || [])[1] || desc).replace(/^the /i, '');
    // Side areas are optional and can be rough: a weak crawler keeps to the
    // main ways unless nothing else is left.
    // What earlier crawlers learned the hard way (AVOID, a regex of district
    // names): a weak crawler keeps out of those while another way exists.
    // The settlement's raiders carry guns and the scrapyard's drones shoot
    // lightning: a weak crawler leaves them for later while another way exists.
    const AVOID = new RegExp(process.env.AVOID || 'side area|Scrapyard', 'i');
    // AVOID_ALWAYS: places a cautious crawler skips at any level.
    const ALWAYS = process.env.AVOID_ALWAYS ? new RegExp(process.env.AVOID_ALWAYS, 'i') : null;
    // Avoiding a district only matters before the crawler is in it.
    const here = districtOf(place);
    const avoidable = to.trim() !== here || /side area/i.test(desc);
    const side = avoidable && (((AVOID.test(desc) || /side area/i.test(desc)) && (s.player?.xl ?? (await dbg(page)).player.xl) < 4)
                 || (ALWAYS && ALWAYS.test(desc)));
    // Boss ground: skipped while other ways remain; once every way from here
    // has come round several times, crossing it is the only way on.
    if (bossWays.has(`${place0}|${desc}`) && (s.player?.xl ?? 1) < 5 && !force && st.hop <= st.descs.length * 3 + 4) return;
    const unvisited = fresh.has(to.trim()) && !/side area/i.test(desc);
    if (unvisited && !side && !bossWays.has(`${place0}|${desc}`)) { console.log(`   taking ${desc} (an unvisited map, by the district map)`); await takeEntrance(desc); return; }
    if ((!dists.has(to.trim()) && !side) || (cycled && (!side || (st.hop > st.descs.length * 4 + 6 && !AVOID.test(desc)))) || (force && !side)) { console.log(`   taking ${desc}`); await takeEntrance(desc); }
    else if (st.hop % 5 === 1) console.log(`   passing ${desc} (to ${to}; seen ${[...dists].join('/')}; side ${side}; hop ${st.hop}/${st.descs.length})`);
  };

  const t0 = Date.now();
  while (Date.now() - t0 < Number(process.env.PLAY_MIN || 9) * 60000 && !dead && depth < 2) {
    s = await dbg(page);
    if (!s) break;
    if (s.player?.hp_max) lastP = s.player;
    // Keep the skill sheet reading fresh (the final report uses it after a death).
    if (++skillRead % 15 === 0) lastSkills = await page.evaluate(() => (window.__rogueArchive?.adapter.debug.ui?.crawler?.pskills || []).concat(window.__rogueArchive?.adapter.debug.ui?.crawler?.cskills || []).map((x) => ({ n: x.name, r: x.r ?? Math.floor((x.l ?? 0) / 10), p: x.prog })).filter((x) => x.r > 0 || (x.p && !/^0\//.test(x.p))).map((x) => `${x.n} ${x.r} (${x.p})`)).catch(() => lastSkills);
    // Time stuck for a long while: say what the screen asks (bot defect hunt).
    // An interrupted action asks whether to carry on (putting armour on while
    // something bites): a player stops and deals with the creature.
    if (s.context === 'yesno' && /Keep (equipping|removing|reading|eating|doing|putting|taking|wearing)/i.test((s.text || '').slice(-200))) { await keys('n', 400); await backToMap(); continue; }
    if (s.player?.time === frozeAt.t) { if (++frozeAt.n === 40) { console.log(`   time frozen 40 loops; ctx ${s.context}; menu ${(await menuTitle().catch(() => '')).slice(0, 200)}; text ${(s.text || '').slice(-300).replace(/\n/g, ' / ')}`); await shot('frozen-' + steps); } }
    else frozeAt = { t: s.player?.time, n: 0 };
    // Time passes but the crawler never moves (a command that keeps doing
    // nothing useful in place): log what the screen shows, then walk off.
    const pk = s.player?.pos ? `${s.player.place}@${s.player.pos.x},${s.player.pos.y}` : '';
    if (pk && pk === stuckAt.k) stuckAt.n++; else stuckAt = { k: pk, n: 0 };
    // Circling a few squares (a shop entrance autoexplore keeps returning to):
    // the same as standing still.
    if (s.player?.pos) {
      recentPos.push(`${s.player.place}@${s.player.pos.x},${s.player.pos.y}`);
      if (recentPos.length > 80) recentPos.shift();
      if (recentPos.length === 80 && stuckAt.n < 60) {
        const pts = recentPos.map((k) => { const [pl, xy] = k.split('@'); const [x, y] = xy.split(',').map(Number); return { pl, x, y }; });
        const same = pts.every((q) => q.pl === pts[0].pl && Math.abs(q.x - pts[0].x) <= 2 && Math.abs(q.y - pts[0].y) <= 2);
        if (same && s.context === 'map' && !hostileNear(s)) { console.log('   circling the same few squares for 80 loops'); stuckAt.n = 60; recentPos.length = 0; }
      }
    }
    if (stuckAt.n >= 60 && s.context === 'map' && !hostileNear(s)) {
      console.log(`   standing still ${stuckAt.n} loops; menu ${(await menuTitle().catch(() => '')).slice(0, 160)}; text ${(s.text || '').slice(-240).replace(/\n/g, ' / ')}`);
      await shot('still-' + steps);
      // Pinned on a shop entrance autoexplore keeps returning to: look
      // inside once (a player browsing), which marks the shop as visited.
      if (/entrance to [^.]*here\.\s*$/.test((s.text || '').trim().split('\n').slice(-1)[0] || '') && !shopsBrowsed.has(pk)) {
        shopsBrowsed.add(pk);
        await keys('>', 900); console.log('   browsed the shop: ' + (await menuTitle().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120));
        await keys('Escape', 400); await backToMap(); stuckAt.n = 0; recentPos.length = 0; continue;
      }
      for (let i = 0; i < 8; i++) await keys(['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n'][Math.floor(Math.random() * 8)], 200);
      stuckAt.n = 0; stuckTimes[s.player.place] = (stuckTimes[s.player.place] || 0) + 1;
      // Pinned again on this map (a shop autoexplore keeps returning to):
      // move on to another map as a player would.
      if (stuckTimes[s.player.place] % 2 === 0) await chooseEntrance(true);
      continue;
    }
    // Stuck with nothing happening (every command refused): a player would
    // simply walk a few squares and try again. Bot recovery, not game help.
    if (frozeAt.n >= 40 && frozeAt.n % 20 === 0 && s.context === 'map' && s.player?.pos) {
      const ks = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n'].sort(() => Math.random() - 0.5);
      for (const k of ks.slice(0, 4)) await keys(k, 250);
      console.log('   unstuck: walked a few squares');
      continue;
    }
    if (Date.now() - lastBeat > 60000) {
      lastBeat = Date.now();
      const tail = (s.text || '').trim().split('\n').slice(-2).join(' / ');
      console.log(`   [beat] steps ${steps} ctx ${s.context} ${s.player?.place} HP ${s.player?.hp}/${s.player?.hp_max} XL ${s.player?.xl} t ${s.player?.time} :: ${tail.slice(-140)}`);
    }
    if (s.context === 'launcher' || s.context === 'start') {
      dead = true;
      const src = lastScreenText.length > text.length || /You die|killed|slain/i.test(lastScreenText) ? lastScreenText : text;
      const tail = src.trim().split('\n').slice(-14);
      log.deathCause = tail.filter((l) => /kill|bite|hit|burn|shock|poison|explod|die/i.test(l)).slice(-3).join(' / ');
      console.log('   last messages before death:\n     ' + tail.join('\n     '));
      break;
    }
    // Every turn: the messages new since the last look (lines lose or gain a
    // '_' marker as they age, so compare without it), scanned once.
    {
      const norm = (x) => (x || '').split('\n').map((l) => l.replace(/^[_\s]+/, '').trim()).filter(Boolean);
      const cur = norm(s.text);
      let k = Math.min(scanLines.length, cur.length);
      while (k > 0 && cur.slice(0, k).join('\n') !== scanLines.slice(-k).join('\n')) k--;
      // No overlap found (the message window was redrawn): only what follows
      // the last line already seen is new; if that line is gone, nothing is
      // counted rather than everything twice.
      if (k === 0 && scanLines.length && cur.length) {
        const last = scanLines[scanLines.length - 1];
        const at = cur.lastIndexOf(last);
        k = at >= 0 ? at + 1 : cur.length;
      }
      const fresh = cur.slice(k).join('\n');
      if (fresh) { scan(fresh); log.kills += (fresh.match(/You (kill|destroy) /g) || []).length; for (const km of fresh.matchAll(/You (?:kill|destroy) (?:the |an? )?([^!.\n]+)/g)) log.killed[km[1]] = (log.killed[km[1]] || 0) + 1; }
      // Learned the hard way: what poisoned the crawler is avoided from now on.
      for (const mm of (fresh || '').matchAll(/The ([a-z ]+?) poisons you/g)) if (!learnedDanger.has(mm[1])) { learnedDanger.add(mm[1]); console.log('   learned to avoid: ' + mm[1]); }
      for (const mm of (fresh || '').matchAll(/The ([a-z ]+?) shoots (?:out a bolt of lightning|a bullet|a load of buckshot)/g)) if (!learnedDanger.has(mm[1])) { learnedDanger.add(mm[1]); console.log('   learned to avoid: ' + mm[1]); }
      // Shot at by something the crawler cannot reach (an eel under the water):
      // a player gets out of its line rather than stand there.
      if (/bolt of (electricity|lightning) hits you/.test(fresh || '')) zapped++;
      // A territorial warning: three turns to leave. A careful crawler does.
      if (fresh && /Turn back\.|bares its teeth at you|Toll's \d+ gold/.test(fresh) && (s.player?.xl ?? 1) <= 4) {
        const ow = (s.map?.monsters || []).filter((m) => m.att !== 0 && m.d <= 9).sort((a, b) => a.d - b.d)[0];
        if (ow && s.player?.pos && !/Toll's/.test(fresh)) { await exclude(s.player.pos, ow, Math.max(1, Math.min(5, ow.d - 1))); excluded++; }
        warned = 5; console.log('   warned off: ' + (/[^\n]*(Turn back|bares its teeth|Toll's)[^\n]*/.exec(fresh) || [''])[0].trim().slice(0, 120)); }
      // A defensive animal hisses at a crawler standing next to it: step away
      // from it rather than linger (it turns hostile on the third turn).
      if (fresh && /hisses and bristles\. Too close/.test(fresh) && s.player?.pos) {
        const p0 = s.player.pos;
        const near = (s.map?.monsters || []).filter((m) => m.d <= 1);
        const away = Object.entries({ h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] }).map(([k, [dx, dy]]) => ({ k, x: p0.x + dx, y: p0.y + dy }))
          .filter((c) => !(s.map?.monsters || []).some((m) => m.x === c.x && m.y === c.y))
          .map((c) => ({ ...c, md: Math.min(...near.map((m) => Math.max(Math.abs(m.x - c.x), Math.abs(m.y - c.y))), 9) }))
          .filter((c) => c.md >= 2).sort((a, b) => b.md - a.md);
        scanLines = cur;
        if (away.length) { console.log('   stepping away from a bristling animal'); await keys(away[0].k, 300); steps++; continue; }
      }
      scanLines = cur;
    }
    const ip = s.text.lastIndexOf('Increase (S)trength');
    if (s.context !== 'map' && ip >= 0 && !/You feel (stronger|clever|agile)/.test(s.text.slice(ip))) { await keys('S', 600); continue; }
    if (s.context !== 'map') { if (s.text) lastScreenText = s.text; await keys('Escape'); continue; }
    const ov = page.locator('[data-testid="wt-box-skip"]:visible, [data-testid="wt-box-done"]:visible, [data-testid="wt-cast-close"]:visible').first();
    if (await ov.count()) { overlays++; await tap(ov); await page.waitForTimeout(500); continue; }
    if (!inspected && s.map?.monsters?.length) { await inspectCreature(s.map.monsters[0]); continue; }
    {
      const unread = (s.player?.xl ?? 1) <= 4 && (s.map?.monsters || []).find((m) => m.att === 0 && m.d <= 8 && m.d >= 2 && !readKinds.has(m.name));
      if (unread) {
        readKinds.add(unread.name);
        const card = await readCreature(unread);
        if (/\+ (Strong )?poison|venomous|\+ Electric|Lightning Bolt|explodes|bursts|acid damage when struck|acidic/i.test(card) && !learnedDanger.has(unread.name)) {
          learnedDanger.add(unread.name); console.log('   read the card, keeping clear of: ' + unread.name);
        }
        continue;
      }
    }
    if (s.player.place !== lastPlace) { zapped = 0; handSteps = 0; triedItems.clear(); lastPlace = s.player.place; mapSteps = 0; weaponTries = 0; avoided = 0; armourTries = 0; tomeTries = 0; }

    const inv = await items();
    // Stationary growths and fixtures are walked past, not punched: they give
    // nothing, and some (sporangia) burst when struck.
    const STILL = /fungus|shroom|sporangium|ballistomycete$|plant|lichen|toadstool|mushroom|bush|briar|oklob|turret|statue|totem/i;
    const hostile = (s.map?.monsters || []).filter((m) => m.att === 0 && !STILL.test(m.name));
    const near = hostile.filter((m) => m.d <= 3).sort((a, b) => a.d - b.d)[0];
    // Withdraw from a warning: away from the creature that gave it, then on
    // to another way out of this map.
    // First, a word: pay a toll or ask for passage, as any player would try
    // before turning back (one try per warning).
    // A fighter turned back from the same territory twice with no other way
    // on decides to push through and take what comes (a player's choice);
    // not someone too frail to survive a clan's answer.
    if (warned === 5 && (STYLE === 'martial' || STYLE === 'unarmed') && (s.player.hp_max ?? 0) >= 18 && (withdrawals[districtOf(s.player.place)] || 0) >= 2
        && s.player.hp >= 0.7 * s.player.hp_max) {
      warned = 0; console.log('   pushing on through ' + districtOf(s.player.place) + ' despite the warning');
    }
    // Words only carry three squares: no talking to a warner further off.
    if (warned === 5 && !(s.map?.monsters || []).some((m) => m.att !== 0 && m.d <= 3)) warned = 4;
    if (warned === 5 && !hostile.some((m) => m.d <= 1)) {
      warned = 4;
      const tb = (await dbg(page)).text;
      await keys('a', 700);
      const am = /(?:^|\s)([a-zA-Z]) - Talk/.exec(await menuTitle());
      if (am) {
        await keys(am[1], 800);
        if (/Talk to whom/.test(((await dbg(page)).text || '').slice(-200)) || (await dbg(page)).context !== 'menu') await keys('.', 800);
        const opts = await menuTitle();
        const wants = STYLE === 'social' ? ['Haggle the toll', 'Negotiate passage', 'Pay the toll'] : ['Pay the toll', 'Negotiate passage', 'Haggle the toll'];
        const pick = wants.map((l) => new RegExp('(?:^|\\s)([a-z]) - ' + l).exec(opts)).find(Boolean);
        if (pick) {
          await keys(pick[1], 900); await backToMap();
          const said = (await newText(tb)).trim().slice(-160).replace(/\n/g, ' / ');
          console.log(`   asked for passage: ${pick[0].trim()} -> ${said}`);
          log.uses.push('talk: ' + pick[0].trim().slice(4));
          if (/steps aside|Pass, then|takes the \d+/.test(said)) { warned = 0; steps++; continue; }
        } else await backToMap();
      } else await backToMap();
    }
    if (warned > 0 && !hostile.some((m) => m.d <= 1)) {
      warned--;
      const pw = s.player?.pos;
      const owner = (s.map?.monsters || []).filter((m) => m.att !== 0 && m.d <= 9).sort((a, b) => a.d - b.d)[0];
      if (warned === 0) { log.avoided.push('territory (withdrew)'); const dk = districtOf(s.player.place); withdrawals[dk] = (withdrawals[dk] || 0) + 1; await chooseEntrance(true); continue; }
      if (pw && owner) {
        const dirs = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
        const away = Object.keys(dirs).filter((k) => !(s.map?.monsters || []).some((m) => m.x === pw.x + dirs[k][0] && m.y === pw.y + dirs[k][1]))
          .sort((a, b) => Math.max(Math.abs(pw.x + dirs[b][0] - owner.x), Math.abs(pw.y + dirs[b][1] - owner.y))
                        - Math.max(Math.abs(pw.x + dirs[a][0] - owner.x), Math.abs(pw.y + dirs[a][1] - owner.y)));
        let moved = false;
        for (const k of away.slice(0, 4)) {
          await keys(k, 250);
          const pa = (await dbg(page))?.player?.pos;
          if (pa && (pa.x !== pw.x || pa.y !== pw.y)) { moved = true; break; }
        }
        if (moved) { steps++; continue; }
      }
    }
    // A step that would bump into a creature attacks it: never when backing
    // off (a sporangium bursts when struck).
    const DIRS = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
    const occupied = (from, k) => !!from && (s.map?.monsters || []).some((m) => m.x === from.x + DIRS[k][0] && m.y === from.y + DIRS[k][1]);
    const lights = (s.player.status || []).map((x) => x.light || x.text || '').join(' ');
    const hpFrac = s.player.hp / Math.max(1, s.player.hp_max);
    if (process.env.DEBUG_LEAD && steps === 60) { await keys('Control+f', 600); await page.keyboard.type('leading'); await keys('Enter', 900); console.log('   search leading rows: ' + JSON.stringify(await menuRows())); await backToMap(); steps++; continue; }
    if (process.env.DEBUG_QUAFF && steps === 3) { await keys('q', 600); console.log('   quaff menu rows: ' + JSON.stringify(await menuRows())); await backToMap(); steps++; continue; }
    if (zapped >= 2 && (s.player.xl ?? 1) <= 5 && !hostile.some((m) => m.d <= 1)) {
      zapped = 0; log.avoided.push('lightning (left the map)');
      dangerDist[districtOf(s.player.place)] = s.player.xl ?? 1;
      console.log(`   shot by lightning in ${districtOf(s.player.place)}: leaving by another way`);
      // Back out of sight first (travel refuses with a shooter in view).
      const p0 = s.player.pos, sh = hostile[0];
      if (sh && p0) { const k = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${Math.sign(p0.x - sh.x)},${Math.sign(p0.y - sh.y)}`]; if (k) { await keys(k, 250); await keys(k, 250); } }
      await chooseEntrance(true); continue;
    }

    // Supplies, as the occupation or the dungeon provided them.
    const anti = letterOf(inv, /antidote/i);
    if (/Pois/i.test(lights) && anti) { await evoke(anti, 'antidote'); continue; }
    const dress = letterOf(inv, /medical dressing/i);
    if (dress && hpFrac < 0.5 && !near) { await evoke(dress, 'field dressing'); continue; }
    const ration = letterOf(inv, /cooked ration/i);
    if (ration && hpFrac < 0.6 && !near) { await evoke(ration, 'cooked ration'); continue; }
    // Magic: read any spell tome picked up; cast at range when a foe shows.
    const tome = inv.find((it) => /tome|book of|parchment of/i.test(it.name) && it.name !== lastTomeTry);
    if (tome && !near) { lastTomeTry = tome.name; const b = s.text; await keys('r', 400); await keys(tome.letter, 1000); await backToMap(); const a = await newText(b); const m = /You (?:learn|have learned|now know) ([^.!\n]+)/.exec(a); if (m) log.learned.push(m[1]); console.log('   read ' + tome.name + ': ' + a.trim().slice(-120)); continue; }
    if (STYLE === 'magic' && hostile.length && s.player.mp >= 1 && log.learned.length && hostile[0].d <= 6 && hpFrac > 0.3) {
      // Each known spell in turn until one goes off at this creature (a
      // spell that cannot affect it is refused at no cost).
      let cast = false;
      for (const sl of ['a', 'b', 'c', 'd']) {
        if (spellRefused.has(sl + '@' + hostile[0].name)) continue;
        const b = (await dbg(page)).text; await keys('z', 400); await keys(sl, 400); if ((await dbg(page)).context !== 'map') await keys('Enter', 600); await backToMap();
        const said = await newText(b);
        if (/You (cast|channel|conjure|summon)|You can't cast|don't have enough/.test(said) && !/would be affected|Okay, then/.test(said)) { cast = true; console.log(`   cast ${sl} at ${hostile[0].name}: ${said.trim().slice(-90).replace(/\n/g, ' / ')}`); break; }
        spellRefused.add(sl + '@' + hostile[0].name);
        if (/You don't know|no spells|Unknown/.test(said)) break;
      }
      if (cast) { steps++; continue; }
    }
    // A spell scroll (one cast of a named spell) at a creature in range: the
    // magic-minded crawler's first spells, before any tome is found.
    const sscroll = inv.find((it) => /scroll of [A-Z]/.test(it.name) && !/scroll of (Blink|Swiftness|Passwall|Apportation|Disjunction)/.test(it.name));
    if (STYLE === 'magic' && sscroll && hostile.length && hostile[0].d <= 5 && hpFrac > 0.25
        && !scrollRefused.has(sscroll.name.replace(/^[a-zA-Z] - /, '') + '@' + hostile[0].name)) {
      const b = s.text; await keys('r', 400); await keys(sscroll.letter, 800);
      if ((await dbg(page)).context !== 'map') await keys('Enter', 700);
      await backToMap();
      const said = await newText(b);
      // A spell that cannot touch this creature (Sting on the undead): the
      // game refuses and keeps the scroll; don't try it on that kind again.
      if (/would be affected|Okay, then/.test(said)) scrollRefused.add(sscroll.name.replace(/^[a-zA-Z] - /, '') + '@' + hostile[0].name);
      console.log('   read ' + sscroll.name.replace(/^[a-zA-Z] - /, '') + ' at ' + hostile[0].name + ': ' + said.trim().slice(-100).replace(/\n/g, ' / '));
      steps++; continue;
    }
    // Workshop notes (a recipe): study them.
    const notes = letterOf(inv, /workshop notes/i);
    if (notes && !near) { const b = s.text; await evoke(notes, 'workshop notes'); console.log('   studied notes: ' + (await newText(b)).trim().slice(-100).replace(/\n/g, ' / ')); continue; }
    // Knowledge seen on this map (a tome, notes, a spell scroll): every
    // crawler picks it up, as a player would; the magic-minded look sooner.
    // Autoexplore does not stop for books.
    // The game says so when knowledge comes into view ("Found a tome of X."):
    // go for it at once rather than after a while on the map.
    const knowSeen = /Found (a|an|\d+) [^.\n]*(tome of|workshop notes|scroll of [A-Z])/.test((s.text || '').slice(-1500)) && knowSeenAt !== s.player.place;
    if (knowSeen) { knowSeenAt = s.player.place; tomeTries = 0; }
    if (!hostile.length && tomeTries < 2 && (knowSeen || mapSteps >= (STYLE === 'magic' ? [20, 120] : [40, 200])[tomeTries]) && hpFrac > 0.5) {
      tomeTries++;
      if (await travelTo('tome|parchment|notes|scroll of', { test: (x) => /tome of|parchment of|workshop notes|scroll of [A-Z]/i.test(x) && !/shop|emporium|store|boutique|\d+ gold/i.test(x) }, 'knowledge')) {
        const b1 = (await dbg(page)).text;
        await keys('g', 700); if ((await dbg(page)).context !== 'map') { await keys(',', 300); await keys('Enter', 700); }
        await backToMap();
        console.log('   knowledge pick-up: ' + (await newText(b1)).trim().slice(-100).replace(/\n/g, ' / '));
      }
      continue;
    }
    // The magic-minded spend their gold on knowledge where it is sold: a
    // book shop seen on this map, a tome they can afford.
    if (STYLE === 'magic' && !hostile.length && (s.player.gold ?? 0) >= 20 && !bookShopTried.has(s.player.place) && hpFrac > 0.5) {
      bookShopTried.add(s.player.place);
      if (await travelTo('Book', { test: (x) => /Book (Shoppe|Boutique|Emporium|Shop)/.test(x) }, 'book shop')) {
        const b1 = (await dbg(page)).text;
        await keys('>', 900);
        const rows = await menuRows().catch(() => []);
        console.log('   knowledge merchant: ' + JSON.stringify(rows).slice(0, 300));
        const row = rows.find((r) => /tome of/i.test(r.text || r) && (+((/(\d+) gold/.exec(r.text || r) || [])[1] || 999)) <= (s.player.gold ?? 0));
        const letter = row && (/^([a-zA-Z]) [-+]/.exec((row.text || row).trim()) || [])[1];
        if (letter) { await keys(letter, 500); await keys('Enter', 800); if ((await dbg(page)).context !== 'map') await keys('y', 800); }
        await backToMap();
        console.log('   bought: ' + (await newText(b1)).trim().slice(-140).replace(/\n/g, ' / '));
      }
      continue;
    }
    // A weapon, unless the crawler fights bare-handed by choice.
    // What is equipped comes from the game's own list (inventory slots), not
    // from item names: wielding an item already in hand would put it away.
    const eqLetters = await page.evaluate(() => (window.__rogueArchive?.adapter.debug.ui?.equipped || []).map((i) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'[i])).catch(() => []);
    const WEAP = /\b(club|dagger|knife|cutter|hand axe|spear|short sword|whip|mace|baton|wrench|falchion|rapier|axe|sword|hammer|flail|staff)\b/i;
    lastGear = inv.filter((it) => eqLetters.includes(it.letter)).map((it) => it.name.replace(/^[a-zA-Z] - /, ''));
    const wielding = inv.some((it) => /\((weapon|in hand)\)/.test(it.name) || (eqLetters.includes(it.letter) && WEAP.test(it.name)));
    // A weapon was seen on this map but a creature in view stops travel: walk
    // to the nearest item in sight by hand, as a player would, while the
    // creature is still a few squares off.
    if (STYLE !== 'unarmed' && !wielding && weaponSeenHere === s.player.place && hostile.length && hostile[0].d >= 2 && handSteps < 14) {
      const pos = s.player.pos;
      const it = (s.map?.items || []).find((i) => i.d <= 8 && !triedItems.has(`${i.x},${i.y}`));
      if (pos && it) {
        handSteps++;
        const dx = Math.sign(it.x - pos.x), dy = Math.sign(it.y - pos.y);
        const key = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${dx},${dy}`];
        const bt = (await dbg(page)).text;
        if (key && !occupied(pos, key)) await keys(key, 300);
        else triedItems.add(`${it.x},${it.y}`);
        const p2 = (await dbg(page)).player?.pos;
        if (p2 && p2.x === it.x && p2.y === it.y) {
          triedItems.add(`${it.x},${it.y}`);
          const here = (await newText(bt)).slice(-300);
          if (WEAP.test(here)) {
            await keys('g', 700); if ((await dbg(page)).context !== 'map') { await keys(',', 300); await keys('Enter', 700); }
            await backToMap();
            const w3 = letterOf(await items(), WEAP);
            if (w3) { await keys('w', 400); await keys(w3, 900); await backToMap(); log.weapon = (await items()).find((i) => i.letter === w3)?.name || 'weapon'; console.log('   reached the weapon by hand: ' + log.weapon); }
          }
        }
        steps++; continue;
      }
    }
    if (STYLE !== 'unarmed' && !wielding && !hostile.length && weaponTries < 3 && mapSteps >= [0, 60, 200][weaponTries]) {
      weaponTries++;
      const w = letterOf(inv, /\b(club|dagger|knife|cutter|hand axe|spear|short sword|whip|mace|baton|wrench|falchion|rapier|axe|sword|hammer|flail|staff)\b/i);
      if (w) { await keys('w', 400); await keys(w, 900); await backToMap(); log.weapon = inv.find((i) => i.letter === w).name; continue; }
      // Find one seen on this map (the stash search), walk to it, pick it up.
      const b0 = (await dbg(page)).text;
      let ctx = '';
      // Travel can stop short (a creature comes into view, a door): search
      // and travel again until the crawler stands on it, as a player would.
      for (let leg = 0; leg < 9; leg++) {
        const bl = (await dbg(page)).text;
        await keys('Control+f', 600);
        await page.keyboard.type('weapon'); await keys('Enter', 900);
        ctx = (await dbg(page)).context;
        if (ctx !== 'map') { const mt = (await menuTitle()).replace(/\s+/g, ' '); if (leg === 0) console.log('   search menu: ' + mt.slice(0, 300)); const mm = [...mt.replace(/_/g, ' ').matchAll(/(?:^|\s)([a-zA-Z]) - \[[^\]]+\] ([^\[]*)/g)].find((e) => /\b(club|dagger|knife|hand axe|spear|short sword|whip|mace|falchion|rapier|axe|sword|hammer|flail|quarterstaff|staff|trident|halberd|scythe|morningstar|cutlass|sabre)\b/i.test(e[2]) && !/shop|emporium|store|boutique|bazaar|antique|market|for sale|\d+ gold/i.test(e[2])); if (!mm) { await backToMap(); break; } weaponSeenHere = s.player.place; await keys(mm[1], 900); if (process.env.DEBUG_WEAP) { console.log('   after pick: ctx ' + (await dbg(page)).context + ' menu ' + (await menuTitle().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200) + ' text ' + (await dbg(page)).text.slice(-160).replace(/\n/g, ' / ')); await shot('weap-' + leg); } await keys('.', 900); }
        await backToMap(); await settleTime();
        const said = await newText(bl);
        if (/You see here|Things that are here|There are several objects here/.test(said.slice(-300)) || ctx === 'map'
            || (await dbg(page)).map?.monsters?.some((m) => m.att === 0 && !STILL.test(m.name))) break;
        if (leg >= 1) console.log(`   weapon travel leg ${leg}: ${said.trim().slice(-100).replace(/\n/g, ' / ')}`);
      }
      console.log(`   weapon search: context ${ctx}; ${(await newText(b0)).trim().slice(-120).replace(/\n/g, ' / ')}`);
      if (!/You see here|Things that are here|There are several objects here/.test((await newText(b0)).slice(-400))) {
        if ((await dbg(page)).map?.monsters?.some((m) => m.att === 0 && !STILL.test(m.name))) weaponTries--;
        console.log('   weapon not reached yet: ' + (await newText(b0)).trim().slice(-120).replace(/\n/g, ' / '));
        continue;
      }
      const b1 = (await dbg(page)).text;
      await keys('g', 700); if ((await dbg(page)).context !== 'map') { await keys(',', 300); await keys('Enter', 700); }
      await backToMap();
      const got = (await newText(b1)).trim();
      console.log(`   pick-up: ${got.slice(-120).replace(/\n/g, ' / ')}`);
      // Wield it at once rather than carry it into the next fight.
      const w2 = letterOf(await items(), /\b(club|dagger|knife|cutter|hand axe|spear|short sword|whip|mace|baton|wrench|falchion|rapier|axe|sword|hammer|flail|staff)\b/i);
      if (w2) { await keys('w', 400); await keys(w2, 900); await backToMap(); log.weapon = (await items()).find((i) => i.letter === w2)?.name || 'weapon'; }
      continue;
    }
    // Armour lying about: a player puts it on (light pieces only; heavy
    // armour would slow a weak crawler's every swing and spell).
    const ARM = /\b(leather armour|ring mail|cloak|scarf|helmet|hat|cap|gloves|boots|buckler)\b/i;
    if (!hostile.length && armourTries < 2 && mapSteps >= [25, 150][armourTries] && hpFrac > 0.6) {
      armourTries++;
      const worn = (it) => /\((worn|being worn)\)/.test(it.name) || eqLetters.includes(it.letter);
      let a = inv.find((it) => ARM.test(it.name) && !worn(it))?.letter;
      if (!a) {
        const b0 = (await dbg(page)).text;
        await keys('Control+f', 600);
        await page.keyboard.type('armour'); await keys('Enter', 900);
        if ((await dbg(page)).context !== 'map') {
          const mt = (await menuTitle()).replace(/\s+/g, ' ');
          const mm = [...mt.matchAll(/(?:^|\s)([a-zA-Z]) - \[[^\]]+\] ([^\[]*)/g)].find((e) => ARM.test(e[2]) && !/shop|emporium|store|boutique|bazaar|antique|market|for sale|\d+ gold/i.test(e[2]));
          if (mm) { await keys(mm[1], 900); await keys('.', 900); }
        }
        await backToMap(); await settleTime();
        const said = await newText(b0);
        if (/You see here|Things that are here|There are several objects here/.test(said.slice(-300))) {
          await keys('g', 700); if ((await dbg(page)).context !== 'map') { await keys(',', 300); await keys('Enter', 700); }
          await backToMap();
          a = (await items()).find((it) => ARM.test(it.name) && !worn(it))?.letter;
        }
      }
      if (a) {
        const bw = (await dbg(page)).text;
        await keys('W', 500); await keys(a, 900);
        if (/\?\s*\(?[yY]\/[nN]/.test(((await dbg(page)).text || '').slice(-200))) await keys('Y', 900);
        await backToMap(); await settleTime();
        const nm = (await items()).find((it) => it.letter === a)?.name || '';
        console.log('   put on: ' + nm + ' :: ' + (await newText(bw)).trim().slice(-100).replace(/\n/g, ' / '));
        log.uses.push('wore ' + nm.replace(/ \(.*$/, ''));
      }
      continue;
    }
    // Close to death in a fight: drink something (healing is common early;
    // an unknown potion is a gamble a player takes).
    if (hpFrac < 0.3 && hostile.some((m) => m.d <= 2 || learnedDanger.has(m.name))) {
      const pots = inv.filter((it) => /potion/i.test(it.name) && !triedPots.has(it.letter + '@' + s.player.time));
      const potIt = pots.find((it) => /heal|curing/i.test(it.name)) || pots.find((it) => !/of [A-Z]/.test(it.name)) || pots[0]; const pot = potIt?.letter;
      if (pot) {
        triedPots.add(pot + '@' + s.player.time);
        // Choose from the drink menu the game shows (what the player sees),
        // not from a remembered inventory list that can lag behind.
        await keys('q', 500);
        const mt = (await menuRows().catch(() => [])).join(' | ');
        const opts = (await menuRows().catch(() => [])).map((r) => /^([a-zA-Z]) [-+#] (.*)$/.exec(r)).filter((m) => m && /potion/i.test(m[2])).map((m) => ({ k: m[1], n: m[2].replace(/_/g, '').trim() }));
        const pick = opts.find((o) => /heal|curing/i.test(o.n)) || opts.find((o) => !/of [a-z]/i.test(o.n)) || opts[0];
        if (!pick) { await backToMap(); console.log('   no potion to drink: ' + mt.slice(0, 120)); triedPots.add('none@' + s.player.time); }
        else { await keys(pick.k, 900); await backToMap(); log.uses.push(pick.n); console.log('   emergency drink: ' + pick.n); steps++; continue; }
      }
    }
    // Practical/social crawlers talk first: a parley with a speaking hostile
    // close by, then a bluff or a warning to back off (the ordinary Talk
    // ability; one try per creature and situation, as the game allows).
    if ((STYLE === 'practical' || STYLE === 'social') && (s.player.xl ?? 1) <= 4) {
      const SPEAKS = /goblin|hobgoblin|kobold|orc|gnoll|crawler|raider|guard|bandit|human|dwarf|elf|ogre|troll/i;
      const tgt = hostile.find((m) => m.d <= 3 && SPEAKS.test(m.name) && !talkTried.has(`${m.name}@${talkRound}`));
      if (tgt) {
        talkTried.add(`${tgt.name}@${talkRound}`);
        const talkOnce = async (labels) => {
          const tb = (await dbg(page)).text;
          await keys('a', 700);
          const am = /(?:^|\s)([a-zA-Z]) - Talk/.exec(await menuTitle());
          if (!am) { await backToMap(); return null; }
          await keys(am[1], 800);
          if (/Talk to whom/.test(((await dbg(page)).text || '').slice(-200)) || (await dbg(page)).context !== 'menu') await keys('.', 800);
          const opts = await menuTitle();
          const pick = labels.map((l) => [l, new RegExp('(?:^|\\s)([a-z]) - ' + l).exec(opts)]).find(([, m]) => m);
          if (!pick) { await backToMap(); return null; }
          await keys(pick[1][1], 900); await backToMap();
          const said = (await newText(tb)).trim().slice(-200).replace(/\n/g, ' / ');
          console.log(`   talk to ${tgt.name}: ${pick[0]} -> ${said}`);
          log.uses.push('talk: ' + pick[0]); steps++; socialTries++;
          return said;
        };
        const r1 = await talkOnce(['Call for a parley', 'Warn them reinforcements are coming', 'Tell them to clear off']);
        if (r1 && /lowers its weapon/.test(r1)) await talkOnce(['Warn them reinforcements are coming', 'Tell them to clear off']);
        if (r1) continue;
      }
    }
    // Rest when hurt and nothing hostile in view.
    // Lethal poison: resting is refused, so drink an unknown potion (a
    // gamble a player would take) or let the turns pass.
    if (!hostile.length && /lethal amount of poison/.test((s.text || '').slice(-200))) {
      const anti = letterOf(inv, /antidote/i);
      if (anti) { await evoke(anti, 'antidote'); continue; }
      const pot = letterOf(inv, /potion/i);
      if (pot && !triedPots.has(pot + s.player.time)) { triedPots.add(pot + s.player.time); await keys('q', 400); await keys(pot, 900); await backToMap(); log.uses.push((inv.find((i) => i.letter === pot) || {}).name || 'potion'); }
      else await keys('s', 300);
      steps++; continue;
    }
    // Something unseen is hitting the crawler: resting only takes the blows.
    // Leave by the nearest passage instead, as a player would.
    if (hpFrac < 0.98 && !hostile.length && /Something (hits|bites|touches|stabs|slashes) you|strange disturbance/.test((s.text || '').slice(-300))) {
      if (unseenFlee++ % 3 === 0) { console.log('   hit by something unseen: leaving the map'); log.avoided.push('unseen attacker (left the map)'); await chooseEntrance(true); continue; }
      const ks = ['h', 'j', 'k', 'l', 'y', 'u', 'b', 'n']; await keys(ks[Math.floor(Math.random() * 8)], 250); steps++; continue;
    }
    // Badly hurt with nothing in view: head for a safe room seen on this map
    // (its door is findable by name), then rest behind its protection.
    if (hpFrac < 0.5 && !hostile.length && safeTries[s.player.place + ':' + Math.floor((s.player.time ?? 0) / 2000)] !== 1) {
      const inSafe = await page.evaluate(() => !!window.__rogueArchive?.adapter.debug.ui?.crawler?.safe).catch(() => false);
      if (!inSafe) {
        safeTries[s.player.place + ':' + Math.floor((s.player.time ?? 0) / 2000)] = 1;
        if (await travelTo('safe room', { test: (x) => /safe room door/i.test(x) }, 'safe room')) {
          // Through the door and one step in.
          const p0 = (await dbg(page)).player?.pos;
          // Try each way from the door; a wrong step is walked back.
          const back = { k: 'j', j: 'k', h: 'l', l: 'h', y: 'n', n: 'y', u: 'b', b: 'u' };
          for (const k of ['k', 'j', 'h', 'l', 'y', 'u', 'b', 'n']) {
            const before = (await dbg(page)).player?.pos;
            await keys(k, 300);
            if (await page.evaluate(() => !!window.__rogueArchive?.adapter.debug.ui?.crawler?.safe).catch(() => false)) break;
            const after = (await dbg(page)).player?.pos;
            if (before && after && (before.x !== after.x || before.y !== after.y)) await keys(back[k], 300);
          }
          const ok = await page.evaluate(() => !!window.__rogueArchive?.adapter.debug.ui?.crawler?.safe).catch(() => false);
          console.log(`   retreated to a safe room at ${Math.round(hpFrac * 100)}% HP: ${ok ? 'inside' : 'at the door'} (${JSON.stringify(p0)})`);
          log.uses.push('safe-room retreat');
          for (let r = 0; r < 4; r++) await keys('5', 2500);
          steps++; continue;
        }
      }
    }
    if (hpFrac < 0.98 && !hostile.length) { await keys('5', 2500); steps++; continue; }
    // A tough creature in view at a distance while the crawler is still weak:
    // leave by another way rather than walk into it (a decision a player makes).
    const AVOID_MONS = new RegExp(process.env.AVOID_MONS || '^$', 'i');
    // Frail and empty-handed with a weapon known on this map: get it first.
    const frail = !wielding && STYLE !== 'unarmed' && (s.player.hp_max ?? 0) < 16 && weaponSeenHere === s.player.place;
    const tough = hostile.find((m) => (m.threat >= 3 || frail || AVOID_MONS.test(m.name) || ((s.player.xl ?? 1) <= 4 && learnedDanger.has(m.name))
                                       // Named creatures (bosses, uniques) are left alone while still weak.
                                       || ((s.player.xl ?? 1) <= 5 && /^[A-Z]/.test(m.name))) && m.d >= 3);
    // The game says this map is a neighborhood boss's own ground: a crawler
    // still finding their feet turns straight back and remembers the way.
    // The game says so once per map; the district map's id remembers it for
    // a second visit by another passage.
    const hereId = arrivedAt?.back && arrivedAt.place === s.player.place
      ? await page.evaluate(() => window.__rogueArchive?.adapter.debug.ui?.world?.here).catch(() => undefined) : undefined;
    if (arrivedAt?.back && arrivedAt.place === s.player.place && (s.player.xl ?? 1) < 5 && !bossWays.has(arrivedAt.via)
        && (/neighborhood boss's own ground/.test((s.text || '').slice(-600)) || (hereId !== undefined && bossMaps.has(`${districtOf(s.player.place)}#${hereId}`)))) {
      const p1 = s.player?.pos;
      if (p1 && arrivedAt.pos && p1.x === arrivedAt.pos.x && p1.y === arrivedAt.pos.y) {
        arrivedAt.back = false;
        bossWays.add(arrivedAt.via);
        if (hereId !== undefined) bossMaps.add(`${districtOf(s.player.place)}#${hereId}`);
        console.log(`   boss ground on arrival (${districtOf(s.player.place)}): back through the passage`);
        await keys('>', 1500); if ((await dbg(page)).context !== 'map') await keys('y', 1200); await backToMap();
        const pb = (await dbg(page)).player;
        if (pb.place !== s.player.place) { log.route.push(`${districtOf(s.player.place)} -> back to ${districtOf(pb.place)} (boss ground)`); arrivedAt = null; }
        text = (await dbg(page))?.text ?? text;
        continue;
      }
    }
    // Just came through a passage and something dangerous is already in view:
    // step straight back through it (the crawler is still standing on it).
    const p0 = s.player?.pos;
    const arrivalFoe = (s.player.xl ?? 1) <= 2 ? hostile.find((m) => m.d <= 7) : null;
    if ((tough || arrivalFoe) && arrivedAt?.back && arrivedAt.place === s.player.place && p0 && arrivedAt.pos
        && p0.x === arrivedAt.pos.x && p0.y === arrivedAt.pos.y && (s.player.xl ?? 1) <= 4 && !bossWays.has(arrivedAt.via)) {
      if (!tough) bossWays.add(arrivedAt.via);
      arrivedAt.back = false;
      const seenFoe = tough || arrivalFoe;
      console.log(`   ${seenFoe.name} in view on arrival: back through the passage`);
      log.avoided.push(seenFoe.name + ' (went back)');
      const before = (await dbg(page)).text;
      await keys('>', 1500); if ((await dbg(page)).context !== 'map') await keys('y', 1200); await backToMap();
      const pb = (await dbg(page)).player;
      if (pb.place !== s.player.place) { log.route.push(`${districtOf(s.player.place)} -> back to ${districtOf(pb.place)}`); arrivedAt = null; }
      text = (await dbg(page))?.text ?? text;
      continue;
    }
    const pos0 = s.player?.pos;
    if (tough && pos0 && (s.player.xl ?? 1) <= 4 && avoided < 8 && !near) {
      avoided++;
      if (avoided === 1) {
        const ek = `${s.player.place}|${tough.name}`;
        avoidEpisodes[ek] = (avoidEpisodes[ek] || 0) + 1;
        console.log(`   avoiding ${tough.name} (threat ${tough.threat}) at ${tough.d} tiles`);
        if (avoidEpisodes[ek] <= 2) log.avoided.push(tough.name);
        // The same danger keeps turning up here (an eel in the channels, a
        // sentry that never moves; a deadly one the second time): leave this
        // map another way.
        if (avoidEpisodes[ek] >= (/^[A-Z]/.test(tough.name) ? 1 : tough.threat >= 3 ? 2 : 4)) { console.log(`   ${tough.name} keeps blocking ${districtOf(s.player.place)}: leaving by another way`); avoidEpisodes[ek] = 0; await chooseEntrance(true); continue; }
      }
      // Out of its sight first (travel is refused with hostiles in view), then away.
      if (avoided <= 6) {
        const k = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${Math.sign(pos0.x - tough.x)},${Math.sign(pos0.y - tough.y)}`];
        if (k && !occupied(pos0, k)) { await keys(k, 250); steps++; continue; }
      }
      // Still in view after backing off: travel is refused while it watches,
      // so try once, then deal with it like any other foe.
      if (avoided === 7) { await chooseEntrance(true); text = (await dbg(page))?.text ?? ''; continue; }
      // A named or deadly creature is never taken on early: keep backing off.
      if (tough.threat >= 3 || /^[A-Z]/.test(tough.name)) {
        const away = [...'hjklyubn'].filter((k) => !occupied(pos0, k)).sort((a, b) => {
          const d = { h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0], y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1] };
          const da = Math.max(Math.abs(pos0.x + d[a][0] - tough.x), Math.abs(pos0.y + d[a][1] - tough.y));
          const db = Math.max(Math.abs(pos0.x + d[b][0] - tough.x), Math.abs(pos0.y + d[b][1] - tough.y));
          return db - da;
        });
        if (away.length) { await keys(away[Math.floor(Math.random() * Math.min(3, away.length))], 250); steps++; if (avoided >= 7) avoided = 5; continue; }
      }
    }
    if (!tough && avoided && !hostile.length) avoided = 0;
    if (!hostile.length) talkRound = steps;
    // Outnumbered not far from the passage just used: fall back through it,
    // as a player would, rather than fight a pack in the open.
    const crowd = hostile.filter((m) => m.d <= 5).length;
    const p1 = s.player?.pos;
    // A boss (named) close by and the fight going badly: fall back at any level.
    const bossNear = hostile.some((m) => /^[A-Z]/.test(m.name) && m.d <= 5) && hpFrac < 0.5;
    if (arrivedAt && arrivedAt.place === s.player.place && arrivedAt.pos && p1 && ((s.player.xl ?? 1) <= 3 || bossNear)
        && (crowd >= 3 || (crowd >= 2 && hpFrac < 0.6) || (crowd >= 1 && hpFrac < 0.35) || bossNear) && (arrivedAt.falls ?? 0) < 14) {
      const dx = arrivedAt.pos.x - p1.x, dy = arrivedAt.pos.y - p1.y;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      if (dist === 0) {
        console.log(`   outnumbered (${crowd}): back through the passage`);
        await keys('>', 1500); if ((await dbg(page)).context !== 'map') await keys('y', 1200); await backToMap();
        const pb = (await dbg(page)).player;
        if (pb.place !== s.player.place) { log.route.push(`${districtOf(s.player.place)} -> fell back to ${districtOf(pb.place)}`); bossWays.add(arrivedAt.via); log.avoided.push(`${crowd} hostiles (fell back)`); arrivedAt = null; }
        else arrivedAt.falls = 99;
        steps++; continue;
      }
      if (dist <= 10) {
        arrivedAt.falls = (arrivedAt.falls ?? 0) + 1;
        const sx = Math.sign(dx), sy = Math.sign(dy);
        const cand = [[sx, sy], [sx, 0], [0, sy], [sx, sy === 0 ? 1 : 0], [sx, sy === 0 ? -1 : 0], [sx === 0 ? 1 : 0, sy], [sx === 0 ? -1 : 0, sy]]
          .filter(([a, b]) => a || b).map(([a, b]) => Object.keys(DIRS).find((k) => DIRS[k][0] === a && DIRS[k][1] === b));
        let moved = false;
        for (const k of cand) {
          if (!k || occupied(p1, k)) continue;
          await keys(k, 250);
          const pa = (await dbg(page))?.player?.pos;
          if (pa && (pa.x !== p1.x || pa.y !== p1.y)) { moved = true; break; }
        }
        if (moved) { steps++; continue; }
        arrivedAt.falls = 99;
      }
    }
    // Hurt or outmatched with a hostile close: back off.
    const outnumbered = hostile.filter((m) => m.d <= 4).length >= 2 && (s.player.xl ?? 1) <= 2;
    const scary = near && (near.threat >= 2 || outnumbered) && (s.player.xl ?? 1) <= 3;
    const pos = s.player?.pos;
    // Turning away from an adjacent foe only gives it free hits (most are as
    // fast as a crawler): back off while there is still a gap.
    if (near && pos && near.d >= 2 && ((hpFrac < 0.5 && !(crowd <= 1 && (near.threat ?? 0) <= 1)) || scary) && stall < 2 && !/shallow water/.test(s.text.slice(-200))) {
      const sx = Math.sign(pos.x - near.x), sy = Math.sign(pos.y - near.y);
      const key = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${sx},${sy}`];
      if (key && !occupied(pos, key)) {
        await keys(key, 250); steps++;
        const after = (await dbg(page))?.player?.time;
        stall = after === s.player.time ? stall + 1 : 0;
        retreats++;
        continue;
      }
    }
    // A floating spore bursts on whoever is beside it: keep two squares off
    // and let it drift, rather than swat it point-blank.
    const spore = hostile.find((m) => /spore$/.test(m.name) && m.d <= 2);
    if (spore && pos && stall < 3) {
      const ways = [...'hjklyubn'].filter((k) => !occupied(pos, k))
        .sort((a, b) => Math.max(Math.abs(pos.x + DIRS[b][0] - spore.x), Math.abs(pos.y + DIRS[b][1] - spore.y))
                      - Math.max(Math.abs(pos.x + DIRS[a][0] - spore.x), Math.abs(pos.y + DIRS[a][1] - spore.y)));
      let moved = false;
      for (const k of ways.slice(0, 3)) {
        await keys(k, 250);
        const pa = (await dbg(page))?.player?.pos;
        if (pa && (pa.x !== pos.x || pa.y !== pos.y)) { moved = true; break; }
      }
      if (moved) { retreats++; steps++; mapSteps++; continue; }
    }
    // An adjacent foe: hit it by moving into it (auto-fight refuses when the
    // crawler is badly hurt, and standing still only takes the blows).
    const adj = hostile.find((m) => m.d === 1);
    if (adj && pos) {
      const key = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${Math.sign(adj.x - pos.x)},${Math.sign(adj.y - pos.y)}`];
      if (key) { await keys(key, 250); steps++; mapSteps++; const a2 = (await dbg(page))?.player?.time; stall = a2 === s.player.time ? stall + 1 : 0; if (stall < 3) continue; }
    }
    // Badly hurt with nothing adjacent (a shooter further off): get out of
    // its sight rather than stand and trade, as a player would.
    if (hpFrac < 0.4 && hostile.length && !adj && pos && stall < 3) {
      const score = (k) => Math.min(...hostile.map((m) => Math.max(Math.abs(pos.x + DIRS[k][0] - m.x), Math.abs(pos.y + DIRS[k][1] - m.y))));
      const ways = [...'hjklyubn'].filter((k) => !occupied(pos, k)).sort((a, b) => score(b) - score(a));
      let moved = false;
      for (const k of ways.slice(0, 4)) {
        await keys(k, 250);
        const pa = (await dbg(page))?.player?.pos;
        if (pa && (pa.x !== pos.x || pa.y !== pos.y)) { moved = true; break; }
      }
      if (moved) { retreats++; steps++; mapSteps++; continue; }
    }
    if (stall >= 2 || (hostile.length && /too injured to fight recklessly|No reachable target/.test(s.text.slice(-300)))) {
      const free = [...'hjklyubn'].filter((k) => !occupied(pos, k));
      if (free.length) await keys(free[Math.floor(Math.random() * free.length)], 250);
    } else if (hostile.length) {
      // Auto-fight picks the nearest hostile, growths included: with one close
      // by, close in on the real target by hand.
      const still = (s.map?.monsters || []).some((m) => m.att === 0 && STILL.test(m.name) && m.d <= hostile[0].d);
      const tk = pos && { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${Math.sign(hostile[0].x - pos.x)},${Math.sign(hostile[0].y - pos.y)}`];
      await keys(still && tk ? tk : 'Tab', 250);
    }
    else await keys('o', 500);
    steps++; mapSteps++;
    if (steps % 20 === 0) lastSkills = await page.evaluate(() => (window.__rogueArchive?.adapter.debug.ui?.crawler?.pskills || []).concat(window.__rogueArchive?.adapter.debug.ui?.crawler?.cskills || []).map((x) => ({ n: x.name, r: x.r ?? Math.floor((x.l ?? 0) / 10), p: x.prog })).filter((x) => x.r > 0 || (x.p && !/^0\//.test(x.p))).map((x) => `${x.n} ${x.r} (${x.p})`)).catch(() => lastSkills);
    const after = (await dbg(page))?.player?.time;
    stall = after === s.player.time ? stall + 1 : 0;
    const t = (await dbg(page))?.text ?? '';
    if (t !== text) text = t;
    while (fresh.length) await shot('mon-' + fresh.shift().replace(/ /g, '_'));
    if (!uiChecked && seen.ach.size && !hostile.length) { await uiCheck(); text = (await dbg(page))?.text ?? text; continue; }
    const lastIn = t.lastIndexOf('You can open your reward boxes here');
    if (uiChecked && !boxOpened && lastIn >= 0 && lastIn > t.lastIndexOf('You step out of the safe room')
        && lastIn > t.lastIndexOf('only open inside a safe room')) {
      await openBox(true); text = (await dbg(page))?.text ?? text; continue; }
    const done = /Done exploring|explored|Nothing left to explore|Could not explore|Partly explored/.test(t.slice(-400));
    // The same "explored" line again with nothing new since the last failed
    // attempt: explore or fight first rather than retry the same travel.
    if (((done && !hostile.length) || (mapSteps > 600 && mapSteps % 40 === 0)) && t !== lastEntranceFail) {
      const pl = s.player.place;
      await chooseEntrance(mapSteps > 1200);
      text = (await dbg(page))?.text ?? '';
      // Nowhere to go yet: explore before trying again.
      if ((await dbg(page))?.player?.place === pl) lastEntranceFail = text;
    }
  }
  const pf = dead ? lastP : ((await dbg(page))?.player ?? lastP);
  const skNow = await page.evaluate(() => (window.__rogueArchive?.adapter.debug.ui?.crawler?.pskills || []).concat(window.__rogueArchive?.adapter.debug.ui?.crawler?.cskills || []).map((x) => ({ n: x.name, r: x.r ?? Math.floor((x.l ?? 0) / 10), p: x.prog })).filter((x) => x.r > 0 || (x.p && !/^0\//.test(x.p))).map((x) => `${x.n} ${x.r} (${x.p})`)).catch(() => []);
  const sk = skNow.length ? skNow : lastSkills;
  console.log(`   style ${STYLE}; route ${log.route.join(' => ') || '-'}`);
  console.log(`   final: XL ${pf.xl}, HP ${pf.hp}/${pf.hp_max}, gold ${pf.gold}, place ${pf.place}; weapon ${log.weapon || '-'}; learned ${log.learned.join(', ') || '-'}`);
  console.log(`   equipped: ${lastGear.join('; ') || '-'}`);
  console.log(`   skills: ${sk.join(', ') || '-'}`);
  console.log(`   avoided: ${log.avoided.join(', ') || '-'}; supplies used: ${log.uses.join(', ') || '-'}; kills ${log.kills} (${Object.entries(log.killed).map(([k, n]) => n + ' ' + k).join(', ')}); descent ${log.descent ? JSON.stringify(log.descent) : 'no'}`);
  if (dead) console.log('   cause of death: ' + (log.deathCause || 'see last messages'));
  check('reached the Floor 1 stairwell and descended by ordinary play', log.descended, `districts ${[...dists].join(' | ')}`);
  console.log(`   retreated ${retreats} times, dismissed ${overlays} overlays, tried ${passages} passages`);
  console.log(`   played ${steps} steps, reached floor ${depth}, places: ${[...places].join(' | ')}, dead=${dead}`);
  console.log(`   achievements: ${[...seen.ach].join(' | ') || '-'}`);
  console.log(`   regions: ${[...seen.regions].join(' | ') || '-'}; new monsters seen: ${[...seen.mons].join(', ') || '-'}; distinct System lines: ${seen.sys.size}`);
  await shot('played');
  check('travelled to another district by ordinary play', places.size >= 2, [...places].join(' | '));
  check('district named on arrival', [...seen.regions].length >= 1, [...seen.regions].join(' | '));
  check('a box was opened in a safe room during play', boxOpened);

  if (!uiChecked && !dead) await uiCheck();
  // Death and restart: the start screen comes back, the dead crawler is not
  // offered to continue, and a new one begins on Floor 1 from scratch.
  if (dead) {
    const launcher = page.locator('.dcss-launcher');
    await launcher.waitFor({ timeout: 60000 }).catch(() => {});
    check('death returns to the start screen', await launcher.isVisible().catch(() => false));
    check('the dead crawler is not offered to continue', (await page.locator(`.dcss-launcher button[data-name="${name}"]`).count()) === 0);
    await launcher.getByLabel('New character').fill(name + 'Two');
    await launcher.getByRole('button', { name: 'Start' }).click();
    await until(page, (x) => x.context && x.context !== 'launcher', 240000, 'restart');
    for (let i = 0; i < 40; i++) {
      const x = await dbg(page);
      if (x?.context === 'map') break;
      const title = await menuTitle();
      const rows = frame().locator('.ui-popup .menu_contents li.selectable');
      if (/Before the dungeon took you/.test(title) && await rows.count()) { await page.waitForTimeout(800); await tap(rows.nth(Number(process.env.OCC ?? 0) % (await rows.count()))); }
      else if (/What were you good at/.test(title) && await rows.count()) await tap(rows.first());
      else if (/more attribute points? \(a-e add/.test(title)) await keys('z', 700);
      else if (/Enter or y: begin/.test(title)) await keys('y', 900);
      else if (x?.context === 'more') await keys('Enter', 500);
      await page.waitForTimeout(900);
    }
    const r = await until(page, (x) => x.context === 'map', 60000, 'restart map');
    check('a new crawler starts fresh on Floor 1', /Floor 1/.test(r.player.place) && r.player.xl === 1 && r.player.turn < 50, `${r.player.place} XL ${r.player.xl} turn ${r.player.turn}`);
  }
  check('no page errors', errors.length === 0, errors.join(' / ').slice(0, 300));
  await browser.close();
  const bad = results.filter((r) => !r[1]).length;
  console.log(`${results.length} checks, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
