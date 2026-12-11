// Browser checks for the Archaeologist background (engineering test).
// usage: node browser-ac.cjs BASE_URL OUTDIR phone|desktop [SAVE_CS]
//   Part 1: new Human Archaeologist through the normal new-game screens (taps on phone),
//           kit, tome description, explore/fight, descend, save, page reload, continue.
//   Part 2 (SAVE_CS given: a native save of an XL4 Archaeologist carrying the tome and
//           potions of experience): import, continue, quaff to XL5, tome becomes a scroll
//           of acquirement, read/cancel/read (same choices), save + reload (same choices),
//           acquire, pick up, inspect, equip.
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
    check('description shown on first tap', /led to the Dungeon by an ancient tome/.test(t));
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
  check('tome description (level 5 hint)', /An Archaeologist with more experience \(level 5\)/.test(d.text));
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
    if (d.map.hostiles > 0) { how = await act(page, /^Fight/, 'Tab', 500); fights++; }
    else if (d.player.hp < d.player.hp_max * 0.5) how = await act(page, /^Rest/, '5', 1500);
    else {
      how = await act(page, /^Explore/, 'o', 1200); explores++;
      if (/Done exploring|explored/.test(d.text.split('\n').slice(-3).join('\n')) && i > 30) break;
    }
    if (how === 'tap') taps++;
  }
  d = await dbg(page);
  const t1 = d.player;
  check('explored and fought (turns advanced)', Number(t1.turn) > Number(t0.turn), `turn ${t0.turn}→${t1.turn}, fight actions ${fights}, explore actions ${explores}, taps ${taps}`);
  const kills = (d.text.match(/You (kill|destroy) /g) || []).length;
  console.log('player after exploring', JSON.stringify(t1).slice(0, 400), 'kill messages visible', kills);
  await page.screenshot({ path: `${out}/4-explored.png` });
  // Down a level by interlevel travel (G >), then the stairs.
  const depth0 = t1.depth;
  await act(page, /^Travel/, 'G', 800);
  if ((await dbg(page)).context !== 'map') {
    await act(page, /^Down >/, '>', 800);
    await settle(page);
  }
  for (let i = 0; i < 25; i++) {
    await settle(page);
    d = await dbg(page);
    if (d.context !== 'map') { await key(page, 'Enter', 800); continue; }
    if (d.map.underfoot === 'down') { await act(page, /^Down >/, '>', 1500); break; }
    if (d.map.hostiles > 0) await act(page, /^Fight/, 'Tab', 500);
    else { await key(page, 'G', 600); await key(page, '>', 600); await key(page, 'Enter', 1500); }
  }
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
  const pl = letterOf(inv, /potions? of experience/);
  check('carrying the tome and potions before XL5', /dusty tome/.test(inv) && pl, pl);
  // Quaff one potion of experience: XL5.
  await act(page, /^Quaff/, 'q', 900);
  await key(page, pl, 1500);
  const seen = [];
  for (let i = 0; i < 30; i++) {
    d = await dbg(page);
    seen.push(d.text);
    if (d.context === 'map') break;
    await settle(page);
    await page.waitForTimeout(300);
  }
  d = await dbg(page);
  const all = seen.join('\n') + d.text;
  check('reached XL5', d.player.xl == 5, `xl ${d.player.xl}`);
  check('unlock message shown', /You're now able to understand the dusty tome/.test(all));
  await page.screenshot({ path: `${out}/7-unlocked.png` });
  inv = await inventoryText(page);
  const sl = letterOf(inv, /scroll of acquirement/);
  check('tome replaced by a scroll of acquirement', sl && !/dusty tome/.test(inv), sl);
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
  check('scroll used up, tome gone', !/scroll of acquirement/.test(inv) && !/dusty tome/.test(inv));
  const gotName = m1[0].replace(/^[a-z] [-+] /, '').replace(/ \(you have.*$/, '');
  console.log('acquired', gotName);
  fs.writeFileSync(`${out}/inventory-after.txt`, inv);
  await page.screenshot({ path: `${out}/10-acquired.png` });
  // One more level: no second reward.
  await act(page, /^Quaff/, 'q', 900);
  await key(page, pl, 1500);
  for (let i = 0; i < 20 && (await dbg(page)).context !== 'map'; i++) await settle(page);
  inv = await inventoryText(page);
  d = await dbg(page);
  check('XL6: no second reward', d.player.xl == 6 && !/scroll of acquirement/.test(inv) && !/dusty tome/.test(inv), `xl ${d.player.xl}`);
  return gotName;
}

(async () => {
  const browser = await chromium.launch();
  const ctxOpts = phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1366, height: 850 } };
  const errors = [];
  try {
    const c1 = await browser.newContext(ctxOpts);
    const p1 = await c1.newPage();
    p1.on('pageerror', (e) => errors.push(String(e)));
    await part1(p1, phone ? 'Digphone' : 'Digdesk').catch(async (e) => {
      check('part 1 completed', false, String(e));
      await p1.screenshot({ path: `${out}/error-part1.png` }).catch(() => {});
    });
    await c1.close();
    if (saveFile) {
      const c2 = await browser.newContext(ctxOpts);
      const p2 = await c2.newPage();
      p2.on('pageerror', (e) => errors.push(String(e)));
      await part2(p2, path.basename(saveFile, '.cs'), saveFile).catch(async (e) => {
        check('part 2 completed', false, String(e));
        await p2.screenshot({ path: `${out}/error-part2.png` }).catch(() => {});
      });
      await c2.close();
    }
  } finally {
    check('no page errors', errors.length === 0, errors.join(' | '));
    fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
    await browser.close();
  }
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
