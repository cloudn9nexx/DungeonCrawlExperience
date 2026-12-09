const { chromium, devices } = require('playwright');
const dbg = (page) => page.evaluate(() => {
  const d = window.__rogueArchive?.adapter.debug;
  return d ? { context: d.context, inGame: d.inGame, player: d.player, popups: d.popups, menus: d.menus, map: d.map, latch: d.latch } : null;
});
const text = (page) => page.evaluate(() => window.__rogueArchive?.adapter.debug.text() ?? '');
async function waitCtx(page, ctx, timeout = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const d = await dbg(page);
    if (d && (ctx instanceof RegExp ? ctx.test(d.context ?? '') : d.context === ctx)) return d;
    await page.waitForTimeout(300);
  }
  throw new Error('timeout waiting for ' + ctx + ' last=' + JSON.stringify((await dbg(page))?.context));
}
async function open(base, { phone = false, profile, extraOpts = [] } = {}) {
  const opts = phone ? { ...devices['Pixel 7'] } : { viewport: { width: 1366, height: 850 } };
  let ctx, browser;
  if (profile) { ctx = await chromium.launchPersistentContext(profile, opts); }
  else { browser = await chromium.launch(); ctx = await browser.newContext(opts); }
  // Test-only: extra game options appended to the worker's start arguments.
  if (extraOpts.length) await ctx.addInitScript((opts) => {
    const orig = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (msg, ...rest) {
      if (msg && msg.type === 'start' && Array.isArray(msg.args))
        msg = { ...msg, args: [...msg.args, ...opts.flatMap((o) => o.startsWith('-') ? o.split(' ') : ['-extra-opt-last', o])] };
      return orig.call(this, msg, ...rest);
    };
  }, extraOpts);
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '?debug=1#/play/dcss');
  return { ctx, browser, page, errors };
}
async function start(page, name) {
  const launcher = page.locator('.dcss-launcher');
  await launcher.waitFor({ timeout: 120000 });
  await page.waitForTimeout(1000);
  const cont = launcher.getByRole('button', { name: new RegExp('^Continue ' + name.replace(/[-.]/g, '\\$&') + ',') });
  if (await cont.count()) await cont.click();
  else {
    await launcher.getByLabel('New character').fill(name);
    await launcher.getByRole('button', { name: 'Start' }).click();
  }
  return waitCtx(page, /start|map/, 180000);
}
// Key into the game's client iframe.
async function key(page, k, wait = 250) {
  const frame = page.frameLocator('iframe.dcss-client');
  await frame.locator('body').press(k);
  await page.waitForTimeout(wait);
}
async function type(page, s, wait = 150) { for (const ch of s) await key(page, ch === ' ' ? 'Space' : ch, wait); }
module.exports = { dbg, text, waitCtx, open, start, key, type };
