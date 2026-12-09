// M03 first look: new character on a phone (Pixel 7, taps only), the RPG bar and
// each panel; screenshots to OUT. Usage: explore.cjs BASE NAME OUT [landscape]
const { open, start, waitCtx, rpg, shot, until } = require('./lib.cjs');
const { devices } = require('playwright');

(async () => {
  const [baseUrl, name, out, orient] = process.argv.slice(2);
  const { ctx, browser, page, errors } = await open(baseUrl, { phone: true });
  if (orient === 'landscape') await page.setViewportSize({ width: 915, height: 412 });
  try {
    await start(page, name);
    // Character creation by taps: first option of each step.
    const frame = page.frameLocator('iframe.dcss-client');
    const option = frame.locator('.ui-popup .newgame-choice .button').first();
    for (let i = 0; i < 14; i++) {
      const s = await rpg(page);
      if (s.context === 'map') break;
      if (s.context === 'start' && (await option.isVisible().catch(() => false))) {
        await option.tap();
        await page.waitForTimeout(250);
        await option.tap();
      } else if (s.context === 'more' || s.context === 'popup') {
        await page.locator('.dock-button').first().tap();
      }
      await page.waitForTimeout(1000);
    }
    await waitCtx(page, 'map');
    await page.waitForTimeout(1500);
    const s0 = await rpg(page);
    console.log('player', s0.player.species, s0.player.title, 'hp', s0.player.hp);
    console.log('ui spells', s0.ui.spells.length, 'abilities', s0.ui.abilities.length, 'skills', s0.ui.skills.length,
      'equipped', JSON.stringify(s0.ui.equipped), 'floor', s0.ui.floor.length, 'items', s0.items.length);
    console.log('item actions', JSON.stringify(s0.ui.item_actions));
    await shot(page, `${out}/01-map.png`);
    for (const sheet of ['bag', 'magic', 'skills', 'hero']) {
      await page.locator(`.rpg-btn[data-sheet=${sheet}]`).tap();
      await until(page, (s) => s.sheet === sheet, 5000, sheet);
      await page.waitForTimeout(300);
      await shot(page, `${out}/02-${sheet}.png`);
      if (sheet === 'bag') {
        await page.locator('.rpg-row').first().tap();
        await page.waitForTimeout(300);
        await shot(page, `${out}/03-bag-item.png`);
      }
      await page.locator('.rpg-close').tap();
      await until(page, (s) => s.sheet === null, 5000, 'closed');
    }
    const s1 = await rpg(page);
    console.log('turn after browsing', s0.player.turn, '->', s1.player.turn);
    console.log('errors', errors.length ? errors : 'none');
  } catch (e) {
    console.error('FAIL', e.message);
    await shot(page, `${out}/fail.png`).catch(() => {});
    process.exitCode = 1;
  } finally {
    await (browser ?? ctx).close();
  }
})();
