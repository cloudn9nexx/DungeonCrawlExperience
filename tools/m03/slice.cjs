// M03 integrated slice on a phone (Pixel 7, taps only): character creation,
// skills training (no turn), inspection (no turn), drop + selective pickup,
// spell aiming with preview / cancel / confirm, look mode, save + reload + resume.
// Usage: slice.cjs BASE NAME OUT [landscape] [SPECIES] [BACKGROUND]
const { open, start, waitCtx, rpg, shot, until } = require('./lib.cjs');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

/** Page coordinates of the map cell at (dx, dy) from the player. */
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

async function tapCell(page, dx, dy) {
  const pt = await cellPoint(page, dx, dy);
  await page.touchscreen.tap(pt.x, pt.y);
}

async function dock(page, label) {
  const button = page.locator('.dock-button', { hasText: new RegExp(`^${label}`) }).first();
  await button.tap();
}

async function toMap(page) {
  for (let i = 0; i < 10; i++) {
    const s = await rpg(page);
    if (s.context === 'map') return s;
    const close = page.locator('.dock-button', { hasText: /^(Close|Cancel|Continue|Back|Skip)/ }).first();
    if (await close.count()) await close.tap();
    await page.waitForTimeout(500);
  }
  return waitCtx(page, 'map', 5000);
}

(async () => {
  const [baseUrl, name, out, orient, species = 'Human', background = 'Conjurer'] = process.argv.slice(2);
  const { ctx, browser, page, errors } = await open(baseUrl, { phone: true });
  if (orient === 'landscape') await page.setViewportSize({ width: 915, height: 412 });
  try {
    await start(page, name);
    const frame = page.frameLocator('iframe.dcss-client');
    const pick = async (text) => {
      const option = frame.locator('.ui-popup .newgame-choice .button', { hasText: new RegExp(`^\\s*\\S\\s*-?\\s*${text}`) }).first();
      await option.tap();
      await page.waitForTimeout(250);
      await option.tap();
      await page.waitForTimeout(1200);
    };
    if ((await rpg(page)).context === 'start') {
      await pick(species);
      await pick(background);
      for (let i = 0; i < 6 && (await rpg(page)).context !== 'map'; i++) {
        // weapon choice etc.: first option
        const option = frame.locator('.ui-popup .newgame-choice .button').first();
        if (await option.isVisible().catch(() => false)) {
          await option.tap();
          await page.waitForTimeout(250);
          await option.tap();
        }
        await page.waitForTimeout(1200);
      }
    }
    let s = await waitCtx(page, 'map');
    await page.waitForTimeout(1000);
    s = await rpg(page);
    console.log('character', s.player.species, s.player.title, 'items', s.items.map((i) => i.name).join(', '));
    console.log('spells', s.ui.spells.map((sp) => `${sp.key}:${sp.name}`).join(', '));
    const turn0 = s.player.turn;

    // ---- Skills: change training and a target by taps; no turn passes.
    await page.locator('.rpg-btn[data-sheet=skills]').tap();
    await until(page, (x) => x.sheet === 'skills', 5000, 'skills open');
    const row = page.locator('[data-skill]').filter({ has: page.locator('.rpg-train:not([disabled])') }).first();
    const skillName = await row.getAttribute('data-skill');
    const before = (await rpg(page)).ui.skills.find((k) => k.name === skillName);
    await row.locator('.rpg-train').tap();
    const after = await until(page, (x) => x.ui.skills.find((k) => k.name === skillName).train !== before.train, 5000, 'train changed');
    check('Skills: tap cycles training', true, `${skillName} ${before.train} → ${after.ui.skills.find((k) => k.name === skillName).train}`);
    await row.locator('.rpg-target').tap();
    await page.locator('.rpg-stepper button[aria-label="Raise target"]').tap();
    await page.locator('.rpg-stepper button', { hasText: 'Set' }).tap();
    const targeted = await until(page, (x) => x.ui.skills.find((k) => k.name === skillName).target > 0, 5000, 'target set');
    const target = targeted.ui.skills.find((k) => k.name === skillName).target;
    check('Skills: training target set by taps', target > 0, `${skillName} target ${target / 10}`);
    const autoBefore = targeted.ui.auto_training;
    await page.locator(`.rpg-seg button[data-mode=${autoBefore ? 'manual' : 'auto'}]`).tap();
    await until(page, (x) => x.ui.auto_training !== autoBefore, 5000, 'mode switched');
    await page.locator(`.rpg-seg button[data-mode=${autoBefore ? 'auto' : 'manual'}]`).tap();
    await until(page, (x) => x.ui.auto_training === autoBefore, 5000, 'mode restored');
    check('Skills: training mode switch and back', true);
    await shot(page, `${out}/slice-skills.png`);
    await page.locator('.rpg-close').tap();
    s = await until(page, (x) => x.sheet === null, 5000, 'closed');
    check('Skills: no turn spent', s.player.turn === turn0, `turn ${turn0} → ${s.player.turn}`);

    // ---- Inspect an item without a turn: Bag → item → Details → close.
    await page.locator('.rpg-btn[data-sheet=bag]').tap();
    await until(page, (x) => x.sheet === 'bag', 5000, 'bag');
    await page.locator('.rpg-row[data-item]').first().tap();
    await page.locator('[data-testid=item-card] [data-action=describe]').tap();
    await until(page, (x) => x.context === 'popup', 5000, 'description popup');
    await shot(page, `${out}/slice-describe.png`);
    s = await toMap(page);
    check('Bag: item description, no turn', s.player.turn === turn0, `turn ${s.player.turn}`);

    // ---- Drop two items (each a turn), then pick up only one of them.
    let droppable = s.items.filter((i) => !s.ui.equipped.includes(i.slot)).slice(0, 2);
    if (droppable.length < 2) {
      // Take off a worn item first (Bag → item → Take off / Remove), so two can be dropped.
      const worn = s.items.find((i) => s.ui.equipped.includes(i.slot) && (s.ui.item_actions[i.slot] ?? []).some((a) => /take off|remove/.test(a[1])));
      await page.locator('.rpg-btn[data-sheet=bag]').tap();
      await until(page, (x) => x.sheet === 'bag', 5000, 'bag');
      await page.locator(`.rpg-row[data-item="${worn.letter}"]`).tap();
      await page.locator('[data-testid=item-card] [data-action="take off"], [data-testid=item-card] [data-action=remove]').first().tap();
      s = await until(page, (x) => !x.ui.equipped.includes(worn.slot) && x.context === 'map', 15000, 'took off');
      check('Bag: take off worn item', true, worn.name);
      droppable = s.items.filter((i) => !s.ui.equipped.includes(i.slot)).slice(0, 2);
    }
    for (const item of droppable) {
      await page.locator('.rpg-btn[data-sheet=bag]').tap();
      await until(page, (x) => x.sheet === 'bag', 5000, 'bag');
      await page.locator(`.rpg-row[data-item="${item.letter}"]`).tap();
      await page.locator('[data-testid=item-card] [data-action=drop]').tap();
      await until(page, (x) => !x.items.some((i) => i.slot === item.slot), 8000, `dropped ${item.name}`);
      await toMap(page);
    }
    s = await rpg(page);
    check('Drop from Bag (2 items)', s.ui.floor.length >= 2, `floor: ${s.ui.floor.map((f) => f.name).join(' | ')}`);
    await shot(page, `${out}/slice-floor.png`);
    const hereVisible = await page.locator('.rpg-btn[data-sheet=ground]').isVisible();
    const dockPick = await page.locator('.dock-button', { hasText: /^Pick up/ }).count();
    check('Ground items visible (Here button, dock Pick up)', hereVisible && dockPick > 0);
    const turnBeforePick = s.player.turn;
    await page.locator('.rpg-btn[data-sheet=ground]').tap();
    await until(page, (x) => x.sheet === 'ground', 5000, 'ground');
    await shot(page, `${out}/slice-ground.png`);
    const wanted = s.ui.floor[s.ui.floor.length - 1].name;
    await page.locator(`.rpg-row[data-floor="${s.ui.floor.length - 1}"]`).tap();
    await page.locator('[data-testid=item-card] [data-action="pick up"]').tap();
    s = await until(page, (x) => x.ui.floor.length === droppable.length - 1 && x.context === 'map', 8000, 'picked one');
    const got = s.items.some((i) => i.name.replace(/^\d+ /, '') && wanted.includes(i.name.replace(/^(an?|the|\d+) /, '')));
    check('Selective pickup of one item', got && s.ui.floor.length === 1, `took "${wanted}", left "${s.ui.floor.map((f) => f.name)}", turn ${turnBeforePick} → ${s.player.turn}`);
    // Pick up the rest with the dock's Pick up (opens Here) → item → Pick up.
    await dock(page, 'Pick up');
    await until(page, (x) => x.sheet === 'ground', 5000, 'ground via dock');
    await page.locator('.rpg-row[data-floor="0"]').tap();
    await page.locator('[data-testid=item-card] [data-action="pick up"]').tap();
    s = await until(page, (x) => x.ui.floor.length === 0 && x.context === 'map', 8000, 'picked rest');
    check('Pickup via dock button', s.ui.floor.length === 0);

    // ---- Aiming a spell: preview tap, cancel; then confirm.
    const spell = s.ui.spells.find((sp) => sp.key);
    if (!spell) {
      check('Aiming (spell)', false, 'no usable spell for this character');
    } else {
      const mp0 = s.player.mp;
      const t0 = s.player.turn;
      await page.locator(`.rpg-slot[data-slot="spell:${spell.name}"]`).tap();
      s = await until(page, (x) => x.context === 'aim', 5000, 'aiming');
      const banner = await page.locator('.rpg-aim').innerText();
      check('Quick slot starts aiming, banner shown', true, banner.split('\n')[0]);
      await tapCell(page, 2, 0);
      await page.waitForTimeout(800);
      s = await rpg(page);
      // The engine holds the spell's MP while aiming (spl-cast.cc pay_mp) and
      // refunds it on cancel, so the preview check is: still aiming, no turn.
      check('One tap on the map while aiming only previews', s.context === 'aim' && s.player.turn === t0, `context ${s.context}, turn ${t0} → ${s.player.turn}, MP held ${mp0} → ${s.player.mp}`);
      await shot(page, `${out}/slice-aim.png`);
      await dock(page, 'Cancel');
      s = await until(page, (x) => x.context === 'map', 5000, 'cancelled');
      check('Cancel aiming: no turn, no MP', s.player.turn === t0 && s.player.mp === mp0, `turn ${t0}→${s.player.turn} MP ${mp0}→${s.player.mp}`);
      // Confirm by tapping the previewed cell again.
      await page.locator(`.rpg-slot[data-slot="spell:${spell.name}"]`).tap();
      await until(page, (x) => x.context === 'aim', 5000, 'aiming again');
      await tapCell(page, 2, 0);
      await page.waitForTimeout(600);
      await tapCell(page, 2, 0);
      s = await until(page, (x) => x.context !== 'aim', 6000, 'fired');
      await page.waitForTimeout(800);
      s = await toMap(page);
      check('Second tap on the same cell confirms (spell cast)', s.player.mp < mp0 || s.player.turn > t0, `MP ${mp0}→${s.player.mp}, turn ${t0}→${s.player.turn}`);
    }

    // ---- Look mode: a tap shows, does not end looking.
    const tl = s.player.turn;
    await dock(page, 'Look');
    await until(page, (x) => x.context === 'look', 5000, 'look');
    await tapCell(page, 1, 1);
    await page.waitForTimeout(700);
    s = await rpg(page);
    check('Look: tap previews, stays in look mode', s.context === 'look');
    s = await toMap(page);
    check('Look: no turn', s.player.turn === tl);

    // ---- Save from the shell menu, reload, resume; skill target kept.
    const keep = { turn: s.player.turn, hp: s.player.hp, items: s.items.length, target };
    await dock(page, 'More');
    await page.locator('dialog.shell-menu').getByRole('button', { name: /^Save and exit S?$/ }).first().tap();
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(1200);
      if ((await rpg(page))?.context === 'yesno') await dock(page, 'Yes');
    }
    await page.waitForTimeout(2500);
    await page.reload();
    await start(page, name);
    s = await waitCtx(page, 'map');
    await page.waitForTimeout(1500);
    s = await rpg(page);
    const kept = s.ui.skills.find((k) => k.name === skillName)?.target;
    check('Save, reload, resume', s.player.turn === keep.turn && s.items.length === keep.items && kept === keep.target,
      `turn ${keep.turn}→${s.player.turn}, items ${keep.items}→${s.items.length}, target ${keep.target}→${kept}`);
    await shot(page, `${out}/slice-resumed.png`);
  } catch (e) {
    check('script', false, e.message);
    await shot(page, `${out}/slice-fail.png`).catch(() => {});
  } finally {
    check('No page errors', errors.length === 0, errors.join(' | '));
    console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
    if (results.some((r) => !r.ok)) process.exitCode = 1;
    await (browser ?? ctx).close();
  }
})();
