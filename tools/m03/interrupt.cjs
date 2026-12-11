// M03 interruption recovery (phone, taps): play a few turns, open a panel,
// reload the page without saving (as when a phone browser drops the tab), then
// continue the character and check the interface comes back consistent.
// Usage: interrupt.cjs BASE NAME OUT
const { open, start, rpg, shot, until } = require('./lib.cjs');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

(async () => {
  const [baseUrl, name, out] = process.argv.slice(2);
  const { ctx, browser, page, errors } = await open(baseUrl, { phone: true });
  try {
    await start(page, name);
    const frame = page.frameLocator('iframe.dcss-client');
    for (let i = 0; i < 8 && (await rpg(page)).context !== 'map'; i++) {
      const option = frame.locator('.ui-popup .newgame-choice .button').first();
      await option.tap();
      await page.waitForTimeout(250);
      if (await option.isVisible().catch(() => false)) await option.tap();
      await page.waitForTimeout(1200);
    }
    let s = await until(page, (x) => x.context === 'map', 30000, 'map');
    // A few turns: rest with the pad's centre (wait) button.
    for (let i = 0; i < 3; i++) {
      await page.locator('.thumb-pad__center').first().tap();
      await page.waitForTimeout(400);
    }
    s = await rpg(page);
    const before = { turn: s.player.turn, items: s.items.length, skills: s.ui.skills.length, name: s.player.name };
    await page.locator('.rpg-nav [data-sheet="skills"]').tap();
    await page.waitForTimeout(500);
    check('Panel open before the interruption', (await rpg(page)).sheet === 'skills');

    await page.reload();
    s = await start(page, name);
    s = await until(page, (x) => x.context === 'map' && x.ui.skills.length > 0, 60000, 'resumed');
    check('Character resumes after reload', s.player.name === before.name, `turn ${before.turn} → ${s.player.turn} (rolls back to the last save point)`);
    check('Interface state rebuilt from the game', s.sheet === null && s.items.length === before.items && s.ui.skills.length === before.skills, `items ${before.items} → ${s.items.length}, skills ${before.skills} → ${s.ui.skills.length}`);
    await page.locator('.rpg-nav [data-sheet="bag"]').tap();
    await page.waitForTimeout(400);
    const bagRows = await page.locator('.rpg-row[data-item]').count();
    check('Bag works after resume', (await rpg(page)).sheet === 'bag' && bagRows === before.items, `${bagRows} rows`);
    await shot(page, `${out}/interrupt-bag.png`);
  } catch (error) {
    check('script', false, error.message);
    await shot(page, `${out}/interrupt-fail.png`).catch(() => undefined);
  }
  check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
  await ctx.close();
  if (browser) await browser.close();
})();
