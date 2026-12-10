// Old-save compatibility in the browser (engineering test): create a character on an
// unmodified build (OLD_URL), save, export; import into the fixture build (NEW_URL), continue.
// usage: NODE_PATH=$(npm root -g) node browser-compat.cjs OLD_URL NEW_URL NAME OUTDIR
const { chromium } = require('playwright');
const fs = require('fs');
const [oldUrl, newUrl, name, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const dbg = (p) => p.evaluate(() => { const d = window.__rogueArchive?.adapter.debug; return d ? { context: d.context, player: d.player, text: d.text() } : null; });
async function waitCtx(p, re, t = 180000) { const t0 = Date.now(); while (Date.now() - t0 < t) { const d = await dbg(p); if (d && re.test(d.context ?? '')) return d; await p.waitForTimeout(300); } throw new Error('timeout ' + re); }
const key = async (p, k, w = 400) => { await p.frameLocator('iframe.dcss-client').locator('body').press(k); await p.waitForTimeout(w); };
(async () => {
  const browser = await chromium.launch();
  const results = [];
  const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`); };
  // 1. Old build: new Human Hunter, save, export.
  const a = await browser.newContext({ viewport: { width: 1366, height: 850 }, acceptDownloads: true });
  const pa = await a.newPage();
  await pa.goto(oldUrl + '?debug=1#/play/dcss');
  let l = pa.locator('.dcss-launcher'); await l.waitFor({ timeout: 180000 }); await pa.waitForTimeout(1000);
  await l.getByLabel('New character').fill(name); await l.getByRole('button', { name: 'Start' }).click();
  await waitCtx(pa, /start|map/);
  const f = pa.frameLocator('iframe.dcss-client');
  const pick = async (t) => { const o = f.locator('.ui-popup .newgame-choice .button', { hasText: new RegExp(`- ${t}$`) }).first(); await key(pa, await o.getAttribute('data-hotkey'), 1500); };
  await pick('Human'); await pick('Hunter');
  let d = await waitCtx(pa, /^map$/); await pa.waitForTimeout(1500);
  for (const k of ['o', 'o']) await key(pa, k, 1500);
  d = await dbg(pa);
  const before = { species: d.player.species, title: d.player.title, xl: d.player.xl, turn: d.player.turn, place: d.player.place, depth: d.player.depth };
  console.log('old build', JSON.stringify(before));
  await pa.screenshot({ path: `${out}/old-build.png` });
  await key(pa, 'S', 800); await key(pa, 'y', 3000);
  await pa.locator('.dcss-launcher').waitFor({ timeout: 60000 });
  await pa.getByRole('button', { name: 'Menu' }).click();
  const [dl] = await Promise.all([pa.waitForEvent('download'), pa.locator('dialog.shell-menu').getByRole('button', { name: 'Export saves' }).click()]);
  const file = `${out}/${dl.suggestedFilename()}`; await dl.saveAs(file);
  check('exported from old build', fs.existsSync(file), file);
  await a.close();
  // 2. Fixture build: import, continue.
  const b = await browser.newContext({ viewport: { width: 1366, height: 850 } });
  const pb = await b.newPage(); const errors = []; pb.on('pageerror', (e) => errors.push(String(e)));
  await pb.goto(newUrl + '?debug=1#/play/dcss');
  l = pb.locator('.dcss-launcher'); await l.waitFor({ timeout: 180000 }); await pb.waitForTimeout(1000);
  await pb.getByRole('button', { name: 'Menu' }).click();
  const dlg = pb.locator('dialog.shell-menu');
  await dlg.locator('input[type=file]').setInputFiles(file);
  await pb.waitForTimeout(500);
  const imp = dlg.getByRole('button', { name: 'Import', exact: true });
  if (await imp.count()) await imp.click();
  await pb.waitForTimeout(2000);
  console.log('import message', ((await dlg.innerText()).match(/[^\n]*(Imported|import)[^\n]*/gi) || []).join(' | '));
  await pb.reload();
  l = pb.locator('.dcss-launcher'); await l.waitFor({ timeout: 180000 }); await pb.waitForTimeout(1000);
  const cont = l.getByRole('button', { name: new RegExp('^Continue ' + name + ',') });
  check('imported save listed in fixture build', await cont.count() > 0);
  await cont.click();
  d = await waitCtx(pb, /^map$/); await pb.waitForTimeout(2000); d = await dbg(pb);
  const after = { species: d.player.species, title: d.player.title, xl: d.player.xl, turn: d.player.turn, place: d.player.place, depth: d.player.depth };
  console.log('fixture build', JSON.stringify(after));
  check('old save continues in fixture build (same character state)', JSON.stringify(before) === JSON.stringify(after));
  check('welcome back message', /Welcome back/.test(d.text));
  await pb.screenshot({ path: `${out}/fixture-build.png` });
  check('no page errors', errors.length === 0, errors.join(' | '));
  fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
  await browser.close();
})().catch((e) => { console.log('FAIL script', String(e)); process.exit(1); });
