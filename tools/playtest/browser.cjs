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
      await page.waitForTimeout(1500);
      let t = await dbg(page);
      if (/Open all/.test(t.text.slice(-200))) { await keys('y', 1500); t = await dbg(page); }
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
  let inspected = false;
  const inspectCreature = async (mon) => {
    inspected = true;
    const r = await page.evaluate(([x, y]) => window.__rogueArchive?.adapter.debug.cellRect(x, y), [mon.x, mon.y]);
    if (!r) { inspected = false; return; }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (mode === 'phone') await page.touchscreen.tap(cx, cy); else await page.mouse.click(cx, cy);
    const card = page.locator('[data-testid="wt-inspect"]');
    await card.waitFor({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(800);
    const ok = await card.isVisible().catch(() => false);
    const name = ok ? await page.locator('[data-testid="wt-inspect-name"]').first().textContent().catch(() => '') : '';
    const disp = ok ? await page.locator('[data-testid="wt-inspect"] [data-testid="wt-disposition"]').first().textContent().catch(() => '') : '';
    await shot('inspect');
    check('tapping a creature on the map opens its inspection card', ok && !!name, `mon ${mon.name}`);
    check('inspection names its attitude in words', /hostile|wary|neutral|friendly|allied|surrender|unknown/i.test(disp || ''), disp);
    console.log(`   inspected: ${name} -- ${disp}`);
    await keys('Escape', 500);
  };
  const t0 = Date.now();
  while (Date.now() - t0 < Number(process.env.PLAY_MIN || 9) * 60000 && !dead) {
    s = await dbg(page);
    if (!s) break;
    if (s.context === 'launcher' || s.context === 'start') {
      dead = true;
      console.log('   last messages before death:\n     ' + text.trim().split('\n').slice(-14).join('\n     '));
      break;
    }
    // Level-up stat prompt wants an uppercase letter. Only while the prompt
    // is up (on the map, Shift+S would save and quit).
    const ip = s.text.lastIndexOf('Increase (S)trength');
    if (s.context !== 'map' && ip >= 0 && !/You feel (stronger|clever|agile)/.test(s.text.slice(ip))) {
      await keys('S', 600); continue; }
    if (s.context !== 'map') { await keys('Escape'); continue; }
    // Broadcast overlays (reward delivery, announcements) hold the keys
    // until collected or dismissed, as for a player.
    const ov = page.locator('[data-testid="wt-box-skip"]:visible, [data-testid="wt-box-done"]:visible, [data-testid="wt-cast-close"]:visible').first();
    if (await ov.count()) { overlays++; await tap(ov); await page.waitForTimeout(500); continue; }
    if (!inspected && s.map?.monsters?.length) { await inspectCreature(s.map.monsters[0]); continue; }
    if (s.player.hp && s.player.hp_max && s.player.hp < s.player.hp_max * 0.8 && !(s.map?.hostiles)) { await keys('5', 2500); steps++; continue; }
    // Badly hurt with a hostile close: back away from it, as a player would,
    // instead of trading blows (auto-fight refuses at low health anyway).
    const near = (s.map?.monsters || []).filter((m) => m.att === 0 && m.d <= 3).sort((a, b) => a.d - b.d)[0];
    const pos = s.player?.pos;
    // Also keep away from dangerous creatures while still weak (low level).
    const scary = near && near.threat >= 2 && (s.player.xl ?? 1) <= 3;
    if (near && pos && (s.player.hp < s.player.hp_max * 0.5 || scary) && stall < 2) {
      const sx = Math.sign(pos.x - near.x), sy = Math.sign(pos.y - near.y);
      const key = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${sx},${sy}`];
      if (key) {
        await keys(key, 250); steps++;
        const after = (await dbg(page))?.player?.time;
        stall = after === s.player.time ? stall + 1 : 0;
        retreats++;
        continue;
      }
    }
    if (stall >= 2 || (s.map?.hostiles && /too injured to fight recklessly|No reachable target/.test(s.text.slice(-300)))) {
      // Auto-fight/explore refuse (low health, no path, a stationary hostile
      // in view): move by hand, as a player would.
      await keys('hjklyubn'[Math.floor(Math.random() * 8)], 250);
    } else if (s.map?.hostiles) await keys('Tab', 250);
    else await keys('o', 500);
    steps++;
    const after = (await dbg(page))?.player?.time;
    stall = after === s.player.time ? stall + 1 : 0;
    const t = (await dbg(page))?.text ?? '';
    const added = t !== text ? t.replace(text, '') : '';
    if (added) { scan(added); text = t; }
    while (fresh.length) await shot('mon-' + fresh.shift().replace(/ /g, '_'));
    if (!uiChecked && seen.ach.size && !s.map?.hostiles) { await uiCheck(); text = (await dbg(page))?.text ?? text; continue; }
    // Only while still inside: the newest safe-room message must be the
    // arrival one, not a later "step out" (the log window slides, so diffing
    // text is unreliable).
    const lastIn = t.lastIndexOf('You can open your reward boxes here');
    if (uiChecked && !boxOpened && lastIn >= 0 && lastIn > t.lastIndexOf('You step out of the safe room')
        && lastIn > t.lastIndexOf('only open inside a safe room')) {
      await openBox(true); text = (await dbg(page))?.text ?? text; continue; }
    if (/Done exploring|explored|Nothing left to explore|Could not explore/.test(t.slice(-400))) {
      // District passages and stairwells are '>' features. The level map's
      // '>' cycles through the known ones; '.' travels there; '>' takes it.
      // Cycle a varying number of times so runs take different routes.
      await keys('X', 700);
      const hops = 1 + (passages++ % 3);
      for (let i = 0; i < hops; i++) await keys('>', 300);
      await keys('.', 600);
      for (let i = 0; i < 60 && (await dbg(page)).context !== 'map'; i++) await keys('Escape', 300);
      for (let i = 0; i < 40; i++) {
        const before = (await dbg(page)).player?.time;
        await page.waitForTimeout(400);
        if ((await dbg(page)).player?.time === before) break;
      }
      await keys('>', 1500);
      if ((await dbg(page)).context !== 'map') await keys('y', 1200);
      if ((await dbg(page)).context !== 'map') await keys('Escape');
      const p = (await dbg(page)).player;
      // Districts show "Floor N · Name" and no depth number.
      const fl = Number(/Floor (\d+)/.exec(p.place || '')?.[1] || p.depth || depth);
      if (p.place && !places.has(p.place)) { places.add(p.place); await shot('place' + places.size); }
      if (fl > depth) depth = fl;
      text = '';
    }
  }
  console.log(`   retreated ${retreats} times, dismissed ${overlays} overlays, tried ${passages} passages`);
  console.log(`   played ${steps} steps, reached floor ${depth}, places: ${[...places].join(' | ')}, dead=${dead}`);
  console.log(`   achievements: ${[...seen.ach].join(' | ') || '-'}`);
  console.log(`   regions: ${[...seen.regions].join(' | ') || '-'}; new monsters seen: ${[...seen.mons].join(', ') || '-'}; distinct System lines: ${seen.sys.size}`);
  await shot('played');
  check('travelled to another district by ordinary play', places.size >= 2, [...places].join(' | '));
  check('district named on arrival', [...seen.regions].length >= 1, [...seen.regions].join(' | '));
  check('a box was opened in a safe room during play', boxOpened);

  if (!uiChecked && !dead) await uiCheck();
  check('no page errors', errors.length === 0, errors.join(' / ').slice(0, 300));
  await browser.close();
  const bad = results.filter((r) => !r[1]).length;
  console.log(`${results.length} checks, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
