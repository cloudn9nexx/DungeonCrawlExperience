// Test helpers for M03 (RPG interface): Playwright, global install.
// NODE_PATH=$(npm root -g) node tools/m03/<script>.cjs BASE ...
const base = require('../e01/lib.cjs');

/** The adapter's debug state plus the RPG interface's view of the game. */
async function rpg(page) {
  return page.evaluate(() => {
    const d = window.__rogueArchive?.adapter.debug;
    if (!d) return null;
    return {
      context: d.context,
      player: d.player,
      menus: d.menus,
      ui: d.ui,
      items: d.items,
      sheet: document.querySelector('.rpg-sheet:not([hidden])')?.getAttribute('data-sheet') ?? null,
    };
  });
}

async function shot(page, file) {
  await page.screenshot({ path: file });
  console.log('screenshot', file);
}

/** Waits until fn(state) is true. */
async function until(page, fn, timeout = 15000, label = 'condition') {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    last = await rpg(page);
    if (last && fn(last)) return last;
    await page.waitForTimeout(200);
  }
  throw new Error(`timeout: ${label}; context=${last?.context} sheet=${last?.sheet}`);
}

module.exports = { ...base, rpg, shot, until };
