// Browser checks for the Archaeologist background (engineering test).
// usage: node browser-ac.cjs BASE_URL OUTDIR phone|desktop [SAVE_CS]
//   Part 1: new Human Archaeologist through the normal new-game screens (taps on phone),
//           kit, tome description, explore/fight, descend, save, page reload, continue.
//   Part 2 (SAVE_CS given: a native save, made without wizard mode, of an XL4
//           Archaeologist carrying the tome, e.g. from bot.py ... 4 70): import, continue,
//           play (explore/fight/rest/descend) to XL5, tome becomes a scroll of acquirement,
//           read/cancel/read (same choices), save + reload (same choices), acquire, pick up,
//           inspect, play on: no second reward.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const [base, out, mode, saveFile] = process.argv.slice(2);
const phone = mode === 'phone';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (n, ok, d = '') => {
  results.push({ n, ok: !!ok, d });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${mode}] ${n}${d ? ' — ' + String(d).slice(0, 300) : ''}`);
};
const dbg = (page) =>
  page.evaluate(() => {
    const d = window.__rogueArchive?.adapter.debug;
    return d ? { context: d.context, player: d.player, map: d.map, menus: d.menus, text: d.text() } : null;
  });
async function waitCtx(page, re, timeout = 180000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const d = await dbg(page);
    if (d && re.test(d.context ?? '')) return d;
    await page.waitForTimeout(300);
  }
  throw new Error('timeout waiting for context ' + re + ' (last ' + (await dbg(page))?.context + ')');
}
const frameOf = (page) => page.frameLocator('iframe.dcss-client');
const dock = (page) => page.getByRole('group', { name: 'Actions' });
async function key(page, k, wait = 400) {
  await frameOf(page).locator('body').press(k);
  await page.waitForTimeout(wait);
}
/** Phone: tap a dock button (by accessible name); desktop: press the key. */
async function act(page, dockName, k, wait = 600) {
  if (phone) {
    const b = dock(page).getByRole('button', { name: dockName }).first();
    if (await b.count()) {
      await b.tap();
      await page.waitForTimeout(wait);
      return 'tap';
    }
  }
  await key(page, k, wait);
  return 'key';
}
/** Clear --more--, the stat prompt, the skill menu after a level and yes/no questions. */
async function settle(page) {
  for (let i = 0; i < 30; i++) {
    const d = await dbg(page);
    if (!d) return;
    if (d.context === 'more') await act(page, /^Continue/, 'Enter', 400);
    else if (d.context === 'prompt' && /Increase \(S\)trength/.test(d.text)) await act(page, /^Dex/, 'D', 600);
    else if (d.context === 'menu' && /Select the skills to train/.test(d.text)) await act(page, /^Select|^OK|^Accept/, 'Enter', 600);
    else return;
  }
}

/** Hostile monsters the game client knows of, relative to the player (its own map data). */
async function hostilesNear(page) {
  const f = page.frames().find((x) => /\/runtime\/dcss\/.*\/client/.test(x.url()));
  if (!f) { if (process.env.AC_DEBUG) console.log('no client frame:', page.frames().map((x) => x.url()).join(' | ')); return []; }
  return f.evaluate(() => {
    const mk = window.require('game/map_knowledge');
    const pos = window.require('game/player').pos;
    const out = [];
    for (let dy = -8; dy <= 8; dy++)
      for (let dx = -8; dx <= 8; dx++) {
        const m = mk.get(pos.x + dx, pos.y + dy).mon;
        if (m && !m.att && (dx || dy)) out.push({ dx, dy, name: m.name });
      }
    return out;
  }).catch((e) => { if (process.env.AC_DEBUG) console.log('hostilesNear failed:', e.message); return []; });
}
const VI = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' };
/** Fight with the dock's Fight (auto-fight). Auto-fight keeps its low-HP guard ("too injured to fight
 *  recklessly"); then the player attacks an adjacent monster by moving into it, or waits for it. */
let waits = 0;
async function fight(page) {
  const t0 = Number((await dbg(page)).player.turn);
  const how = await act(page, /^Fight/, 'Tab', 500);
  const d = await dbg(page);
  if (Number(d.player.turn) !== t0 || d.context !== 'map') return how;
  // No turn passed: either nothing reachable, or auto-fight's low-HP guard refused.
  const all = await hostilesNear(page);
  const near = all.filter((m) => Math.abs(m.dx) <= 1 && Math.abs(m.dy) <= 1);
  if (process.env.AC_DEBUG) console.log('fight: no turn; hostiles', JSON.stringify(all), 'turn', t0, 'hp', d.player.hp);
  if (near.length) { waits = 0; await key(page, VI[`${near[0].dx},${near[0].dy}`], 500); } // attack by moving into it
  else if (all.length && ++waits <= 6) await key(page, 's', 500); // let it come (guard refused, or out of reach)
  else if (all.length) {
    // Still not adjacent after waiting: step toward the nearest one.
    waits = 0;
    const m = all.sort((a, b) => Math.max(Math.abs(a.dx), Math.abs(a.dy)) - Math.max(Math.abs(b.dx), Math.abs(b.dy)))[0];
    await key(page, VI[`${Math.sign(m.dx)},${Math.sign(m.dy)}`], 500);
  } else await act(page, /^Explore/, 'o', 1000);
  if ((await dbg(page)).context === 'yesno') await act(page, /^Yes/, 'y', 500);
  return how;
}
/** Ordinary play: fight what is in view, rest when hurt, explore, travel to the stairs down
 *  once a level is explored (reading the scroll of revelation if travel finds no way down).
 *  Stops when until(dbg) is true or after max actions. */
async function play(page, until, max) {
  let d, n = { fight: 0, explore: 0, rest: 0, down: 0, travelFail: 0 };
  for (let i = 0; i < max; i++) {
    await settle(page);
    d = await dbg(page);
    if (!d?.player?.xl && (await page.locator('.dcss-launcher').isVisible().catch(() => false)))
      return { done: false, died: true, n, d: { player: {} } };
    if (until(d)) return { done: true, n, d };
    if (d.context !== 'map') { await act(page, /^Close|^Cancel/, 'Escape', 400); continue; }
    if (d.map.hostiles > 0) { await fight(page); n.fight++; continue; }
    if (d.player.hp < d.player.hp_max * 0.7) { await act(page, /^Rest/, '5', 1500); n.rest++; continue; }
    await act(page, /^Explore/, 'o', 1200); n.explore++;
    const x = await dbg(page);
    const tail = x.text.split('\n').filter((l) => l.trim()).slice(-12).join('\n');
    // Explored: auto-explore passes no turn with nothing hostile in view (or says so).
    const explored = x.context === 'map' && !x.map.hostiles &&
      (Number(x.player.turn) === Number(d.player.turn) || /Done exploring|explored|nothing left/.test(tail));
    if (process.env.AC_DEBUG && explored) console.log('explored at turn', x.player.turn, JSON.stringify(tail.slice(-120)));
    if (explored) {
      const depth = Number(d.player.depth);
      if ((await dbg(page)).map.underfoot === 'down') await act(page, /^Down >/, '>', 1500);
      else { await key(page, 'G', 600); await key(page, '>', 600); await key(page, 'Enter', 2000); }
      await settle(page);
      const e = await dbg(page);
      if (Number(e.player.depth) > depth) n.down++;
      else if (++n.travelFail === 3) {
        // Read the scroll of revelation (starting kit) to map the level, then travel again.
        await key(page, 'r', 800);
        const row = frameOf(page).locator('.menu_contents_inner li', { hasText: 'revelation' }).first();
        if (await row.count()) { await row.click(); await page.waitForTimeout(1200); }
        for (let j = 0; j < 3 && (await dbg(page)).context !== 'map'; j++) await key(page, 'Escape', 400);
      }
    }
  }
  d = await dbg(page);
  return { done: until(d), n, d };
}

async function openLauncher(page) {
  await page.goto(base + '?debug=1#/play/dcss');
  const launcher = page.locator('.dcss-launcher');
  await launcher.waitFor({ timeout: 180000 });
  await page.waitForTimeout(1000);
  return launcher;
}
async function continueChar(page, name) {
  const launcher = await openLauncher(page);
  const cont = launcher.getByRole('button', { name: new RegExp('^Continue ' + name + ',') });
  if (!(await cont.count())) throw new Error('no Continue button for ' + name);
  await cont.click();
  await waitCtx(page, /^map$|more/);
  await page.waitForTimeout(1500);
  await settle(page);
}
async function inventoryText(page) {
  // All categories: the client's inventory menu shows one category at a time.
  let text = '';
  await act(page, /^Pack/, 'i', 900);
  for (let i = 0; i < 4; i++) {
    text += '\n' + (await dbg(page)).text;
    await key(page, 'ArrowRight', 500);
  }
  await act(page, /^Close/, 'Escape', 500);
  await waitCtx(page, /^map$/, 10000).catch(() => {});
  return text;
}
const letterOf = (text, re) => {
  const m = text.match(new RegExp('(?:^|\\n)\\s*([a-zA-Z]) [-+] [^\\n]*' + re.source));
  return m ? m[1] : null;
};
async function saveAndReload(page, name) {
  await key(page, 'S', 800);
  await settle(page);
  if ((await dbg(page)).context === 'yesno') await act(page, /^Yes/, 'y', 2000);
  await page.locator('.dcss-launcher').waitFor({ timeout: 60000 });
  await page.reload();
  await continueChar(page, name);
}
async function menuItems(page) {
  return (await frameOf(page).locator('.menu_contents_inner li.selectable').allInnerTexts()).map((s) => s.trim());
}

async function part1(page, name) {
  const launcher = await openLauncher(page);
  await launcher.getByLabel('New character').fill(name);
  await launcher.getByRole('button', { name: 'Start' }).click();
  await waitCtx(page, /start|map/);
  const frame = frameOf(page);
  const choice = (t) => frame.locator('.ui-popup .newgame-choice .button', { hasText: new RegExp(`- ${t}$`) }).first();
  const choose = async (t) => {
    const o = choice(t);
    await o.waitFor({ timeout: 60000 });
    if (phone) {
      await o.tap();
      await page.waitForTimeout(300);
      await o.tap();
    } else await o.click();
    await page.waitForTimeout(1500);
  };
  await choose('Human');
  const ac = choice('Archaeologist');
  await ac.waitFor({ timeout: 60000 });
  check('Archaeologist listed on the background screen', await ac.count());
  await page.screenshot({ path: `${out}/1-background-menu.png` });
  if (phone) {
    await ac.tap(); // first tap shows the description
    await page.waitForTimeout(600);
    const t = (await dbg(page)).text;
    check('description shown on first tap', /forced into the Dungeon/.test(t));
    await page.screenshot({ path: `${out}/1b-background-described.png` });
    await ac.tap();
    await page.waitForTimeout(1500);
  } else await choose('Archaeologist');
  let d = await waitCtx(page, /^map$/);
  await page.waitForTimeout(1500);
  d = await dbg(page);
  check('character created as Human Archaeologist', /Human Archaeologist/.test(d.text), d.text.split('\n').find((l) => /Welcome/.test(l)));
  await page.screenshot({ path: `${out}/2-start.png` });
  const inv = await inventoryText(page);
  for (const it of ['\\+0 whip', '6 curare-tipped darts', '\\+1 robe', '\\+1 hat', '\\+1 pair of boots', 'scroll of revelation', 'dusty tome'])
    check('starting kit: ' + it.replace(/\\/g, ''), new RegExp(it).test(inv));
  // Describe the tome from the inventory.
  await act(page, /^Pack/, 'i', 900);
  for (let i = 0; i < 4 && !/dusty tome/.test((await dbg(page)).text); i++) await key(page, 'ArrowRight', 500);
  const tomeRow = frame.locator('.menu_contents_inner li', { hasText: 'dusty tome' }).first();
  if (phone) await tomeRow.tap();
  else await tomeRow.click();
  await page.waitForTimeout(1200);
  d = await dbg(page);
  check('tome description (level 5 hint)', /Your archaeological training may eventually allow you[\s\S]*experience level 5/.test(d.text));
  await page.screenshot({ path: `${out}/3-tome-description.png` });
  for (let i = 0; i < 3 && (await dbg(page)).context !== 'map'; i++) await act(page, /^Close|^Cancel/, 'Escape', 600);
  // Explore and fight, then go down.
  const t0 = (await dbg(page)).player;
  let fights = 0, explores = 0, taps = 0;
  for (let i = 0; i < 80; i++) {
    await settle(page);
    d = await dbg(page);
    if (d.context !== 'map') { await act(page, /^Close|^Cancel/, 'Escape', 400); continue; }
    let how;
    if (d.map.hostiles > 0) { how = await fight(page); fights++; }
    else if (d.player.hp < d.player.hp_max * 0.5) how = await act(page, /^Rest/, '5', 1500);
    else {
      how = await act(page, /^Explore/, 'o', 1200); explores++;
      if (/Done exploring|explored/.test(d.text.split('\n').slice(-3).join('\n')) && i > 30) break;
    }
    if (how === 'tap') taps++;
  }
  if (await page.locator('.dcss-launcher').isVisible().catch(() => false)) throw new Error('DIED');
  d = await dbg(page);
  const t1 = d.player;
  check('explored and fought (turns advanced)', Number(t1.turn) > Number(t0.turn), `turn ${t0.turn}→${t1.turn}, fight actions ${fights}, explore actions ${explores}, taps ${taps}`);
  const kills = (d.text.match(/You (kill|destroy) /g) || []).length;
  console.log('player after exploring', JSON.stringify(t1).slice(0, 400), 'kill messages visible', kills);
  await page.screenshot({ path: `${out}/4-explored.png` });
  // Down a level: ordinary play (fight, rest, explore, stairs) until the depth changes.
  const depth0 = t1.depth;
  const r1 = await play(page, (x) => Number(x.player.depth) > Number(depth0), 800);
  console.log('descent play', JSON.stringify(r1.n), 'turn', r1.d.player.turn);
  if (await page.locator('.dcss-launcher').isVisible().catch(() => false)) throw new Error('DIED');
  await settle(page);
  d = await dbg(page);
  check('descended a level', Number(d.player.depth) > Number(depth0), `${t1.place} → ${d.player.place}`);
  await page.screenshot({ path: `${out}/5-descended.png` });
  const before = { title: d.player.title, xl: d.player.xl, turn: d.player.turn, place: d.player.place };
  await saveAndReload(page, name);
  d = await dbg(page);
  const after = { title: d.player.title, xl: d.player.xl, turn: d.player.turn, place: d.player.place };
  check('save, page reload, continue: same state', JSON.stringify(before) === JSON.stringify(after), JSON.stringify(after));
  check('welcome back message', /Welcome back, .*Human Archaeologist/.test(d.text));
  const inv2 = await inventoryText(page);
  check('tome still carried after reload', /dusty tome/.test(inv2));
  await page.screenshot({ path: `${out}/6-reloaded.png` });
}

async function importSave(page, file) {
  await openLauncher(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  const dlg = page.locator('dialog.shell-menu');
  await dlg.locator('input[type=file]').setInputFiles(file);
  await page.waitForTimeout(800);
  const imp = dlg.getByRole('button', { name: 'Import', exact: true });
  if (await imp.count()) await imp.click();
  await page.waitForTimeout(2000);
  const msg = ((await dlg.innerText()).match(/[^\n]*(Imported|import)[^\n]*/gi) || []).join(' | ');
  console.log('import message', msg);
  await page.reload();
}

async function part2(page, name, file) {
  await importSave(page, file);
  await continueChar(page, name);
  let d = await dbg(page);
  check('imported XL4 Archaeologist continues', d.player.xl == 4 && /Archaeologist/.test(d.text), `xl ${d.player.xl}`);
  let inv = await inventoryText(page);
  check('carrying the tome before XL5', /dusty tome/.test(inv));
  // Play on (explore, fight, rest, descend) until XL5.
  const seen = [];
  const r = await play(page, (x) => { seen.push(x.text); return Number(x.player.xl) >= 5 && x.context === 'map'; }, 1500);
  if (r.died) throw new Error('DIED before XL5');
  d = r.d;
  console.log('play to XL5', JSON.stringify(r.n), d.player.place, 'turn', d.player.turn);
  const all = seen.join('\n') + d.text;
  check('reached XL5', d.player.xl == 5, `xl ${d.player.xl}`);
  check('unlock message shown', /You're now able to understand the dusty tome/.test(all));
  await page.screenshot({ path: `${out}/7-unlocked.png` });
  inv = await inventoryText(page);
  const sl = letterOf(inv, /scroll of acquirement/);
  check('tome replaced by a scroll of acquirement', sl && !/(^|\n)\s*[a-zA-Z] - a dusty tome/.test(inv), sl);
  // Read, look, cancel.
  const readScroll = async () => {
    await act(page, /^Read/, 'r', 900);
    if (phone) {
      const row = frameOf(page).locator('.menu_contents_inner li', { hasText: 'scroll of acquirement' }).first();
      await row.tap();
      await page.waitForTimeout(400);
      if (!/Choose an item to acquire/.test((await dbg(page)).text)) await act(page, /^Select/, 'Enter', 1200);
    } else await key(page, sl, 1500);
    await page.waitForTimeout(800);
    return menuItems(page);
  };
  const m1 = await readScroll();
  check('acquirement menu lists choices', m1.length >= 2, m1.join(' / '));
  await page.screenshot({ path: `${out}/8-acquirement-menu.png` });
  await act(page, /^Close|^Cancel/, 'Escape', 1000);
  await waitCtx(page, /^map$/, 10000).catch(() => {});
  inv = await inventoryText(page);
  check('cancel keeps the scroll', /scroll of acquirement/.test(inv));
  const m2 = await readScroll();
  check('same choices after cancel', JSON.stringify(m1) === JSON.stringify(m2));
  await act(page, /^Close|^Cancel/, 'Escape', 1000);
  await waitCtx(page, /^map$/, 10000).catch(() => {});
  await saveAndReload(page, name);
  const m3 = await readScroll();
  check('same choices after save + page reload', JSON.stringify(m1) === JSON.stringify(m3), m3.join(' / '));
  // Acquire the first choice.
  const first = frameOf(page).locator('.menu_contents_inner li.selectable').first();
  if (phone) await first.tap();
  else await first.click();
  await page.waitForTimeout(800);
  d = await dbg(page);
  check('confirmation asked', /Acquire .*\?/.test(d.text) || d.context === 'yesno', d.context);
  await page.screenshot({ path: `${out}/9-confirm.png` });
  await act(page, /^Yes/, 'y', 1500);
  await settle(page);
  await waitCtx(page, /^map$/, 15000).catch(() => {});
  d = await dbg(page);
  check('item appears', /appears at your feet|You now have .* gold/.test(d.text));
  await act(page, /^Pick up/, 'g', 1200);
  await settle(page);
  if ((await dbg(page)).context === 'menu') await act(page, /^Accept/, 'Enter', 1000);
  inv = await inventoryText(page);
  check('scroll used up, tome gone', !/(^|\n)\s*[a-zA-Z] - (a|\d+) scrolls? of acquirement/.test(inv) && !/(^|\n)\s*[a-zA-Z] - a dusty tome/.test(inv));
  const gotName = m1[0].replace(/^[a-z] [-+] /, '').replace(/ \(you have.*$/, '');
  console.log('acquired', gotName);
  fs.writeFileSync(`${out}/inventory-after.txt`, inv);
  await page.screenshot({ path: `${out}/10-acquired.png` });
  // Inspect the acquired item from the inventory.
  await act(page, /^Pack/, 'i', 900);
  for (let i = 0; i < 4 && !(await dbg(page)).text.includes(gotName.slice(0, 12)); i++) await key(page, 'ArrowRight', 500);
  const row = frameOf(page).locator('.menu_contents_inner li', { hasText: gotName.slice(0, 12) }).first();
  if (await row.count()) { if (phone) await row.tap(); else await row.click(); await page.waitForTimeout(1200); }
  d = await dbg(page);
  check('acquired item can be inspected', d.text.includes(gotName.slice(0, 12)) && d.context !== 'map', d.text.split('\n').slice(0, 3).join(' / '));
  await page.screenshot({ path: `${out}/11-inspect.png` });
  // Use it from its description: the listed (w)ield / (W)ear / (P)ut on / (r)ead action.
  const use = d.text.match(/\((w|W|P|r)\)(ield|ear|ut on|ead)/);
  if (use) {
    await key(page, use[1], 1500);
    for (let i = 0; i < 10 && (await dbg(page)).context !== 'map'; i++) {
      const e = await dbg(page);
      if (e.context === 'yesno') await act(page, /^Yes/, 'y', 1000); else await settle(page);
      if ((await dbg(page)).context !== 'map') await act(page, /^Close|^Cancel/, 'Escape', 600);
    }
    // Armour takes a few turns to put on.
    for (let i = 0; i < 25; i++) await key(page, 's', 300);
    await settle(page);
    d = await dbg(page);
    inv = await inventoryText(page);
    const rows = inv.split('\n').filter((l) => /^\s*[a-zA-Z] - /.test(l) && l.includes(gotName.slice(0, 12)));
    const usedRow = rows.find((l) => /\((weapon|worn|left hand|right hand|neck|ring)/.test(l)) || rows[0] || '';
    check('acquired item used (' + use[0] + ')', /\((weapon|worn|left hand|right hand|neck|ring)/.test(usedRow) || /You (begin|start|finish) (reading|learning)|You read|already|you learn/i.test(d.text), usedRow || d.text.split('\n').slice(-3).join(' / '));
  } else check('acquired item has a use action', false, d.text.slice(0, 300));
  for (let i = 0; i < 4 && (await dbg(page)).context !== 'map'; i++) await act(page, /^Close|^Cancel/, 'Escape', 600);
  // Play on: no second reward (and still none after save + reload).
  const r2 = await play(page, (x) => Number(x.player.xl) >= 6 && x.context === 'map', 2000);
  if (r2.died) throw new Error('DIED before XL6');
  check('reached XL6 by ordinary play', r2.done && Number(r2.d.player.xl) >= 6, r2.died ? `character died first, ${JSON.stringify(r2.n)}` : `xl ${r2.d.player.xl}, ${r2.d.player.place}:${r2.d.player.depth}, ${JSON.stringify(r2.n)}`);
  await saveAndReload(page, name);
  inv = await inventoryText(page);
  d = await dbg(page);
  check('at XL6+, saved, reloaded: no second reward', Number(d.player.xl) >= 6 && !/(^|\n)\s*[a-zA-Z] - (a|\d+) scrolls? of acquirement/.test(inv) && !/(^|\n)\s*[a-zA-Z] - a dusty tome/.test(inv), `xl ${d.player.xl}`);
  return gotName;
}

(async () => {
  const browser = await chromium.launch();
  const ctxOpts = phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1366, height: 850 } };
  const errors = [];
  try {
    // A character can die while exploring (ordinary play); then start another one (up to 3).
    let c1;
    for (let attempt = 1; attempt <= 3; attempt++) {
      c1 = await browser.newContext(ctxOpts);
      const p1 = await c1.newPage();
      p1.on('pageerror', (e) => errors.push(String(e)));
      const mark = results.length;
      const err = await part1(p1, (phone ? 'Digphone' : 'Digdesk') + (attempt > 1 ? attempt : '')).then(() => null, (e) => e);
      if (err && /DIED/.test(String(err)) && attempt < 3) {
        console.log(`character died during part 1 (attempt ${attempt}); starting another`);
        results.length = mark;
        await c1.close();
        continue;
      }
      if (err) {
        check('part 1 completed', false, String(err));
        await p1.screenshot({ path: `${out}/error-part1.png` }).catch(() => {});
      }
      break;
    }
    await c1.close();
    if (saveFile) {
      // The imported character can die while playing to XL5 or on to XL6 (ordinary play): import it again (up to 3).
      for (let attempt = 1; attempt <= 3; attempt++) {
        const c2 = await browser.newContext(ctxOpts);
        const p2 = await c2.newPage();
        p2.on('pageerror', (e) => errors.push(String(e)));
        const mark = results.length;
        const err = await part2(p2, path.basename(saveFile, '.cs'), saveFile).then(() => null, (e) => e);
        if (err && /DIED/.test(String(err)) && attempt < 3) {
          console.log(`imported character died (${err.message}, attempt ${attempt}); importing again`);
          results.length = mark;
          await c2.close();
          continue;
        }
        if (err) {
          check('part 2 completed', false, String(err));
          await p2.screenshot({ path: `${out}/error-part2.png` }).catch(() => {});
        }
        await c2.close();
        break;
      }
    }
  } finally {
    check('no page errors', errors.length === 0, errors.join(' | '));
    fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
    await browser.close();
  }
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
