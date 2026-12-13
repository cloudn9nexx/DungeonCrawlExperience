// Save persistence check on the real browser build: play a little by
// ordinary keys, save, export the saves from the shell menu, import them into
// a fresh browser profile (another device), continue, and compare.
// Usage: node tools/playtest/saves.cjs BASE_URL OUT_DIR [desktop|phone]
const { chromium, devices } = require('playwright');
const path = require('path');

const [base, out, mode = 'desktop'] = process.argv.slice(2);
const results = [];
const check = (n, ok, d = '') => { results.push([n, ok]); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d && !ok ? ' -- ' + d : ''}`); };
const NAME = 'Porter' + Math.floor(Math.random() * 1000);

const dbg = (page) => page.evaluate(() => {
  const d = window.__rogueArchive?.adapter.debug;
  return d ? { context: d.context, player: d.player, map: d.map, text: d.text(), world: d.ui?.world ?? null } : null;
});
async function until(page, fn, timeout, label) {
  const t0 = Date.now(); let s;
  while (Date.now() - t0 < timeout) { s = await dbg(page); if (s && fn(s)) return s; await page.waitForTimeout(250); }
  throw new Error('timeout ' + label + ' ctx=' + s?.context);
}

async function openContext(browser) {
  const ctx = await browser.newContext({
    acceptDownloads: true,
    ...(mode === 'phone' ? { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } : { viewport: { width: 1440, height: 900 } }),
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '?debug=1#/play/dcss');
  await page.locator('.dcss-launcher').waitFor({ timeout: 120000 });
  return { ctx, page, errors };
}

const keys = async (page, k, wait = 350) => { await page.keyboard.press(k); await page.waitForTimeout(wait); };
const tap = async (page, loc) => (mode === 'phone' ? loc.tap() : loc.click());

async function create(page) {
  const launcher = page.locator('.dcss-launcher');
  await launcher.getByLabel('New character').fill(NAME);
  await launcher.getByRole('button', { name: 'Start' }).click();
  await until(page, (s) => s.context && s.context !== 'launcher', 240000, 'creation');
  const frame = page.frameLocator('iframe.dcss-client');
  const title = () => page.evaluate(() => {
    const d = document.querySelector('iframe.dcss-client')?.contentDocument;
    const pops = d?.querySelectorAll('.ui-popup'); return pops?.length ? pops[pops.length - 1].textContent : '';
  });
  for (let i = 0; i < 40; i++) {
    const s = await dbg(page);
    if (s?.context === 'map') break;
    const t = await title();
    const rows = frame.locator('.ui-popup .menu_contents li.selectable');
    if (/Before the dungeon took you/.test(t) && await rows.count()) { await page.waitForTimeout(800); await tap(page, rows.nth(10)); }
    else if (/more attribute points? \(a-e add/.test(t)) await keys(page, 'z', 700);
    else if (/Enter or y: begin/.test(t)) await keys(page, 'y', 900);
    else if (s?.context === 'more') await keys(page, 'Enter', 500);
    await page.waitForTimeout(900);
  }
  await until(page, (x) => x.context === 'map', 60000, 'map');
  await page.waitForTimeout(2000);
}

const backToMap = async (page) => { for (let i = 0; i < 8 && (await dbg(page)).context !== 'map'; i++) await keys(page, 'Escape', 300); };

(async () => {
  const browser = await chromium.launch();
  // --- First device: play, save, export.
  let { ctx, page, errors } = await openContext(browser);
  await create(page);
  for (let i = 0; i < 25; i++) {
    const s = await dbg(page);
    if (s.context === 'launcher') break;
    if (s.context !== 'map') { await keys(page, 'Escape'); continue; }
    const ov = page.locator('[data-testid="wt-box-skip"]:visible, [data-testid="wt-box-done"]:visible, [data-testid="wt-cast-close"]:visible').first();
    if (await ov.count()) { await tap(page, ov); continue; }
    if (s.map?.hostiles) break;   // this check is about saves, not fights
    await keys(page, 'o', 500);
  }
  await backToMap(page);
  if ((await dbg(page)).context === 'launcher') throw new Error('the character died before the save step; rerun');
  const before = await until(page, (x) => x.context === 'map' && x.player.pos, 20000, 'before save');
  const known = (before.world?.maps || []).length;
  console.log(`   before save: ${before.player.place} at ${before.player.pos.x},${before.player.pos.y}, turn ${before.player.turn}, XL ${before.player.xl}, HP ${before.player.hp}/${before.player.hp_max}, gold ${before.player.gold}, known maps ${known}`);
  await keys(page, 'S', 800);
  if ((await dbg(page)).context !== 'launcher') await keys(page, 'y', 1500);
  await until(page, (s) => s.context === 'launcher', 60000, 'saved');
  check('save and exit returns to the start screen', true);

  await tap(page, page.getByRole('button', { name: 'Saves and settings' }).first());
  const dl = page.waitForEvent('download', { timeout: 30000 });
  await tap(page, page.getByRole('button', { name: 'Export saves' }));
  const download = await dl;
  const file = path.join(out, `${mode}-saves${download.suggestedFilename().replace(/^.*?(\.[\w.]+)$/, '$1')}`);
  await download.saveAs(file);
  check('saves export as a file', true);
  console.log('   exported ' + path.basename(file));
  check('no page errors on the first device', errors.length === 0, errors.join(' / ').slice(0, 300));
  await ctx.close();

  // --- Second device (fresh browser storage): import and continue.
  ({ ctx, page, errors } = await openContext(browser));
  const listed0 = await page.locator(`.dcss-launcher button[data-name="${NAME}"]`).count();
  check('a fresh browser has no copy of the character', listed0 === 0);
  await tap(page, page.getByRole('button', { name: 'Saves and settings' }).first());
  await page.locator('.shell-menu input[type=file]').setInputFiles(file);
  await tap(page, page.locator('.shell-menu').getByRole('button', { name: 'Import', exact: true }));
  await page.locator('.shell-menu').getByText(/Imported \d+ file/).waitFor({ timeout: 30000 });
  check('saves import into a fresh browser', true);
  await page.reload();
  await page.locator('.dcss-launcher').waitFor({ timeout: 120000 });
  const btn = page.locator(`.dcss-launcher button[data-name="${NAME}"]`);
  await btn.waitFor({ timeout: 20000 });
  await tap(page, btn);
  await until(page, (s) => s.context === 'map' || s.context === 'more', 240000, 'loaded');
  await backToMap(page);
  // The map and position arrive just after the game reports it is ready.
  // (WebTiles positions are relative to each connection's origin, so the
  // spot itself is compared by the console reload check, in map cells.)
  const a = await until(page, (s) => s.context === 'map' && s.player.turn > 0, 30000, 'loaded map');
  console.log(`   after import: ${a.player.place} at ${a.player.pos.x},${a.player.pos.y}, turn ${a.player.turn}, XL ${a.player.xl}, HP ${a.player.hp}/${a.player.hp_max}, gold ${a.player.gold}, known maps ${(a.world?.maps || []).length}`);
  check('imported game continues in the same district, turn, health and gold',
        a.player.place === before.player.place && a.player.turn === before.player.turn
        && a.player.hp === before.player.hp && a.player.hp_max === before.player.hp_max,
        JSON.stringify({ before: [before.player.place, before.player.pos, before.player.turn], after: [a.player.place, a.player.pos, a.player.turn] }));
  check('character progress and district knowledge kept',
        a.player.xl === before.player.xl && a.player.gold === before.player.gold && (a.world?.maps || []).length === known);
  check('no native skill-training menu on load', !/enable at least one skill/.test(a.text.slice(-2000)));
  // Keep playing a few turns to show the game is live.
  for (let i = 0; i < 3; i++) { await keys(page, 's', 500); await backToMap(page); }
  const b = await dbg(page);
  check('the imported game plays on', b.player.turn > a.player.turn || b.context !== 'map', `${a.player.turn} -> ${b.player.turn}`);
  check('no page errors on the second device', errors.length === 0, errors.join(' / ').slice(0, 300));
  await ctx.close();
  await browser.close();
  const bad = results.filter((r) => !r[1]).length;
  console.log(`${results.length} checks, ${bad} failed`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
