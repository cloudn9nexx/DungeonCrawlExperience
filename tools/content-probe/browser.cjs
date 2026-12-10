// Browser probe of the content fixtures (engineering test, not a design).
// usage: NODE_PATH=$(npm root -g) node browser.cjs BASE_URL NAME OUTDIR [phone]
// Creates Probe Synth / Probe Gunner, explores D:1 until the test vault is seen,
// screenshots, saves, reloads the page, continues, and checks the character.
const { chromium, devices } = require('playwright');
const fs = require('fs');

const [base, name, out, phone] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`); };
const dbg = (page) => page.evaluate(() => {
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
  throw new Error('timeout ' + re);
}
const frameOf = (page) => page.frameLocator('iframe.dcss-client');
async function key(page, k, wait = 300) { await frameOf(page).locator('body').press(k); await page.waitForTimeout(wait); }

async function launch(page, newName) {
  await page.goto(base + '?debug=1#/play/dcss');
  const launcher = page.locator('.dcss-launcher');
  await launcher.waitFor({ timeout: 180000 });
  await page.waitForTimeout(1000);
  const cont = launcher.getByRole('button', { name: new RegExp('^Continue ' + name + ',') });
  if (!newName && await cont.count()) await cont.click();
  else {
    await launcher.getByLabel('New character').fill(name);
    await launcher.getByRole('button', { name: 'Start' }).click();
  }
  return waitCtx(page, /start|map/);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1366, height: 850 } });
  // Test-only: fixed game seed (same as the native probe) so D:1 is reproducible.
  await ctx.addInitScript(() => {
    const orig = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (msg, ...rest) {
      if (msg && msg.type === 'start' && Array.isArray(msg.args))
        msg = { ...msg, args: [...msg.args, '-extra-opt-last', 'game_seed=7'] };
      return orig.call(this, msg, ...rest);
    };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    let d = await launch(page, true);
    const frame = frameOf(page);
    const choice = (t) => frame.locator('.ui-popup .newgame-choice .button', { hasText: new RegExp(t) }).first();
    if (d.context === 'start') {
      const sp = choice('Probe Synth');
      check('species listed on new-game screen', await sp.count() > 0);
      await page.screenshot({ path: `${out}/1-species.png` });
      await key(page, await sp.getAttribute('data-hotkey'), 1500);
      await page.waitForTimeout(1500);
      const bg = choice('Probe Gunner');
      check('background listed on new-game screen', await bg.count() > 0);
      await page.screenshot({ path: `${out}/2-background.png` });
      await key(page, await bg.getAttribute('data-hotkey'), 1500);
    }
    d = await waitCtx(page, /^map$/);
    await page.waitForTimeout(1500);
    d = await dbg(page);
    console.log('player', JSON.stringify(d.player).slice(0, 400));
    check('character created', /Probe Synth/.test(JSON.stringify(d.player)) || /Probe Synth/.test(d.text), JSON.stringify(d.player).slice(0, 120));
    await page.screenshot({ path: `${out}/3-start.png` });
    await key(page, 'i', 800);
    const inv = (await dbg(page)).text;
    check('kit: probe pistol in inventory', /probe pistol/.test(inv));
    await page.screenshot({ path: `${out}/4-inventory.png` });
    await key(page, 'Escape');
    // Explore until the test vault's monsters are in view.
    let seen = '';
    for (let i = 0; i < 100 && !seen; i++) {
      await key(page, 'o', 1200);
      d = await dbg(page);
      const all = JSON.stringify(d.map) + d.text;
      if (/probe drone/.test(all)) seen = 'probe drone';
      else {
        if (/--more--/.test(d.text)) await key(page, 'Enter');
        if (/Increase \(S\)trength/.test(d.text)) await key(page, 'd');
        for (let j = 0; j < 3; j++) await key(page, 'Tab', 500);   // auto-fight anything in the way
        await key(page, 'Escape', 200);
      }
    }
    check('test vault reached (probe drone seen)', !!seen, seen);
    // Tile indices the client received for monsters in view, vs. the fixture tiles.
    const cf = await (await page.locator('iframe.dcss-client').elementHandle()).contentFrame();
    const tiles = await cf.evaluate(() => {
      const mk = window.require('game/map_knowledge'); const tp = window.require('game/tileinfo-player');
      const out = { MONS_PROBE_DRONE: tp.MONS_PROBE_DRONE, monsters: [] };
      for (let x = 0; x < 80; x++) for (let y = 0; y < 70; y++) {
        const c = mk.get(x, y);
        if (c && c.mon) out.monsters.push({ name: c.mon.name, fg: c.t && c.t.fg && (c.t.fg.value ?? c.t.fg) });
      }
      return out;
    });
    console.log('TILES', JSON.stringify(tiles));
    fs.writeFileSync(`${out}/tiles.json`, JSON.stringify(tiles, null, 2));
    await page.screenshot({ path: `${out}/5-vault.png` });
    // Save, reload the page, continue.
    await key(page, 'Escape');
    await key(page, 'S', 800); await key(page, 'y', 3000);
    d = await launch(page, false);
    d = await waitCtx(page, /^map$/);
    await page.waitForTimeout(1500);
    d = await dbg(page);
    check('reload: welcome back as Probe Synth Probe Gunner', /Welcome back, .*Probe Synth Probe Gunner/.test(d.text), d.text.split('\n').find((l) => /Welcome back/.test(l)) ?? '');
    await key(page, 'i', 800);
    check('reload: probe pistol still in inventory', /probe pistol/.test((await dbg(page)).text));
    await page.screenshot({ path: `${out}/6-reloaded.png` });
    await key(page, 'Escape');
  } catch (e) {
    check('script completed', false, String(e));
    await page.screenshot({ path: `${out}/error.png` }).catch(() => {});
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
  fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
  await browser.close();
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
