// M03 desktop check (1366×850, mouse + keyboard): layout, keyboard play still
// works, panels by click, Escape closes panels, quick-slot aiming by click,
// cancel by Escape, cast by clicking the target twice.
// Usage: desk.cjs BASE NAME OUT
const { open, start, key, rpg, shot, until } = require('./lib.cjs');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function cellPoint(page, dx, dy) {
  const frame = await (await page.locator('iframe.dcss-client').elementHandle()).contentFrame();
  const inner = await frame.evaluate(
    ([dx, dy]) => {
      const r = window.require('game/dungeon_renderer');
      const p = window.require('game/player');
      const rect = document.getElementById('dungeon').getBoundingClientRect();
      return {
        x: rect.left + (p.pos.x + dx - r.view.x + 0.5) * r.cell_width,
        y: rect.top + (p.pos.y + dy - r.view.y + 0.5) * r.cell_height,
      };
    },
    [dx, dy],
  );
  const box = await page.locator('iframe.dcss-client').boundingBox();
  return { x: box.x + inner.x, y: box.y + inner.y };
}

(async () => {
  const [baseUrl, name, out] = process.argv.slice(2);
  const { ctx, browser, page, errors } = await open(baseUrl);
  try {
    await start(page, name);
    const frame = page.frameLocator('iframe.dcss-client');
    const pick = async (text) => {
      await frame.locator('.ui-popup .newgame-choice .button', { hasText: new RegExp(`^\\s*\\S\\s*-?\\s*${text}`) }).first().click();
      await page.waitForTimeout(1200);
    };
    if ((await rpg(page)).context === 'start') {
      await pick('Human');
      await pick('Conjurer');
    }
    let s = await until(page, (x) => x.context === 'map', 30000, 'map');

    // Layout: bar at the bottom, game frame above it, nothing overlapping.
    const bar = await page.locator('.rpg-bar').boundingBox();
    const game = await page.locator('iframe.dcss-client').boundingBox();
    const vp = page.viewportSize();
    check('Layout: bar under the game, full width', bar && Math.abs(bar.y + bar.height - vp.height) <= 2 && game.y + game.height <= bar.y + 1, `bar y=${bar?.y} h=${bar?.height}, game bottom=${game.y + game.height}`);
    await shot(page, `${out}/desk-map.png`);

    // Keyboard: the game's own inventory opens and closes.
    const t0 = s.player.turn;
    await key(page, 'i', 800);
    s = await rpg(page);
    const invOpen = s.context === 'menu';
    await key(page, 'Escape', 600);
    s = await rpg(page);
    check('Keyboard: i opens inventory, Escape closes', invOpen && s.context === 'map');

    // Panels by click; Escape closes them without reaching the game.
    for (const sheet of ['bag', 'magic', 'skills', 'hero']) {
      await page.locator(`.rpg-nav [data-sheet="${sheet}"]`).click();
      await page.waitForTimeout(400);
      const opened = (await rpg(page)).sheet === sheet;
      if (sheet === 'skills') await shot(page, `${out}/desk-skills.png`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      s = await rpg(page);
      check(`Panel ${sheet}: click opens, Escape closes`, opened && s.sheet === null && s.context === 'map');
    }
    // Bag item card and details popup; no turn.
    await page.locator('.rpg-nav [data-sheet="bag"]').click();
    await page.locator('.rpg-row[data-item]').first().click();
    await page.locator('[data-testid="item-card"]').waitFor({ timeout: 3000 });
    await shot(page, `${out}/desk-bag.png`);
    await page.locator('[data-testid="item-card"] [data-action="describe"]').click();
    await page.waitForTimeout(900);
    s = await rpg(page);
    const described = s.context !== 'map';
    await key(page, 'Escape', 600);
    s = await until(page, (x) => x.context === 'map', 5000, 'map after details');
    check('Bag: item card, Details popup, no turn', described && s.player.turn === t0, `turn ${t0} → ${s.player.turn}`);

    // Keyboard movement still works.
    let moved = false;
    for (const k of ['h', 'l', 'j', 'k', 'y', 'u', 'b', 'n']) {
      const before = JSON.stringify((await rpg(page)).player.pos);
      await key(page, k, 500);
      s = await rpg(page);
      if (JSON.stringify(s.player.pos) !== before) { moved = true; break; }
    }
    check('Keyboard: movement', moved, `turn ${s.player.turn}`);

    // Quick slot by click → aiming; Escape cancels, nothing spent.
    const spell = s.ui.spells.find((x) => x.key);
    const mp0 = s.player.mp;
    const t1 = s.player.turn;
    await page.locator(`.rpg-slot[data-slot="spell:${spell.name}"]`).click();
    await until(page, (x) => x.context === 'aim', 5000, 'aiming');
    const banner = (await page.locator('.rpg-aim').innerText()).split('\n')[0];
    await key(page, 'Escape', 700);
    s = await until(page, (x) => x.context === 'map', 5000, 'cancelled');
    check('Quick slot click aims; Escape cancels, nothing spent', s.player.turn === t1 && s.player.mp === mp0, banner);

    // Click the target twice: first previews, second casts.
    await page.locator(`.rpg-slot[data-slot="spell:${spell.name}"]`).click();
    await until(page, (x) => x.context === 'aim', 5000, 'aiming again');
    let pt = await cellPoint(page, 1, 0);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(700);
    const stillAiming = (await rpg(page)).context === 'aim';
    pt = await cellPoint(page, 1, 0);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(1200);
    for (let i = 0; i < 3 && (await rpg(page)).context !== 'map'; i++) await key(page, 'Escape', 500);
    s = await rpg(page);
    check('Click previews, second click casts', stillAiming && (s.player.turn > t1 || s.player.mp < mp0), `turn ${t1} → ${s.player.turn}, MP ${mp0} → ${s.player.mp}`);
  } catch (error) {
    check('script', false, error.message);
    await shot(page, `${out}/desk-fail.png`).catch(() => undefined);
  }
  check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
  await ctx.close();
  if (browser) await browser.close();
})();
