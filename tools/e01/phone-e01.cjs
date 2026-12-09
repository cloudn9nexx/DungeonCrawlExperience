const L = require('./lib.cjs');
const [base, name, itemRe] = process.argv.slice(2);
const ITEM = new RegExp(itemRe || 'condenser vane', 'i');
const t0 = Date.now(); const log = (...m) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...m);
const res = {};
const snap = async (page) => { const d = await L.dbg(page); return { ctx: d.context, place: (d.player.place ?? '') + ':' + d.player.depth, time: d.player.time, pos: JSON.stringify(d.player.pos), hp: d.player.hp, hostiles: d.map.hostiles }; };
const same = (a, b) => a.time === b.time && a.pos === b.pos && a.place === b.place;
async function chooseFromFan(page, button, option) {
  const dock = page.getByRole('group', { name: 'Actions' });
  const selector = `.dock-button[aria-label="${button}"]`;
  const box = (await dock.getByRole('button', { name: button, exact: true }).boundingBox());
  const ptr = (x, y, extra) => ({ pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, ...extra });
  await page.dispatchEvent(selector, 'pointerdown', ptr(box.x + box.width / 2, box.y + box.height / 2, { button: 0, buttons: 1 }));
  const fan = page.getByRole('menu', { name: `${button.replace(/ \([^)]*\)$/, '')} options` });
  await fan.waitFor();
  const labels = await fan.getByRole('menuitem').allInnerTexts();
  const choice = await fan.getByRole('menuitem', { name: option }).boundingBox();
  const target = { x: choice.x + Math.min(24, choice.width / 4), y: choice.y + choice.height / 2 };
  await page.dispatchEvent(selector, 'pointermove', ptr(target.x, target.y, { buttons: 1 }));
  await page.dispatchEvent(selector, 'pointerup', ptr(target.x, target.y, { button: 0 }));
  await page.waitForTimeout(800);
  return labels;
}
const dockButtons = (page) => page.getByRole('group', { name: 'Actions' }).getByRole('button').allInnerTexts().then((a) => a.map((s) => s.replace(/\s+/g, ' ').trim()));
const tapDock = async (page, re) => { await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: re }).first().tap(); await page.waitForTimeout(900); };
async function tapItem(page) { const li = page.frameLocator('iframe.dcss-client').locator('li', { hasText: ITEM }).first(); const bx = await li.boundingBox(); await page.touchscreen.tap(bx.x + 40, bx.y + bx.height / 2); }
async function backToMap(page) { for (let i = 0; i < 4 && (await L.dbg(page)).context !== 'map'; i++) { const b = page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: /Cancel|Close|Continue/ }); if (await b.count()) await b.first().tap(); else await L.key(page, 'Escape'); await page.waitForTimeout(700); } }

(async () => {
  let { page, ctx } = await L.open(base, { phone: true, profile: (process.env.E01_PROFILES || require('os').tmpdir()) + '/prof-phone' });
  const launcher = page.locator('.dcss-launcher'); await launcher.waitFor({ timeout: 120000 }); await page.waitForTimeout(1000);
  await launcher.getByRole('button', { name: new RegExp('^Continue ' + name) }).tap();
  await L.waitCtx(page, 'map', 180000); await page.waitForTimeout(1500);
  const frame = page.frameLocator('iframe.dcss-client');
  let a = await snap(page); log('resumed', JSON.stringify(a)); res.resumed = a;
  await page.screenshot({ path: `ph-${name}-0.png` });
  log('dock', await dockButtons(page));
  // 1. Inventory + item description by taps
  if (await page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: /^Pack/ }).count()) await tapDock(page, /^Pack/);
  else { const labels = await chooseFromFan(page, 'Quaff (q)', /Inventory|Pack/).catch(async (e) => { log('quaff fan fail'); await L.key(page, 'Escape'); return 'fail'; }); log('quaff fan', labels); if ((await L.dbg(page)).context !== 'menu') { res.packViaKey = true; await L.key(page, 'i', 900); } }
  log('ctx', (await L.dbg(page)).context);
  await page.screenshot({ path: `ph-${name}-1-pack.png` });
  let how = 'visible';
  if (!(await frame.getByText(ITEM).count())) {
    how = 'tap-header';
    await frame.getByText(/switch category/).first().tap().catch(() => {}); await page.waitForTimeout(900);
  }
  if (!(await frame.getByText(ITEM).count())) {
    how = 'typed-letter';
    const letter = process.argv[5] || 'g';
    await L.key(page, letter, 1200);
  } else await tapItem(page);
  await page.waitForTimeout(1200);
  res.inspectHow = how; log('inspect via', how);
  const descText = (await L.text(page)).match(/[^\n]*(recharg|evok)[^\n]*/i)?.[0];
  log('describe ctx', (await L.dbg(page)).context, descText); log('dock', await dockButtons(page));
  await page.screenshot({ path: `ph-${name}-2-describe.png` });
  await backToMap(page);
  let b = await snap(page); res.inspect = { ok: same(a, b), descText, ctx: b.ctx }; log('inspect', JSON.stringify(res.inspect));
  // 1b. Phone route to the resource's description: Evoke menu -> Describe (?) -> tap the item
  a = await snap(page);
  await chooseFromFan(page, 'Cast (z)', /Evoke/);
  await tapDock(page, /^Describe/);
  await page.screenshot({ path: `ph-${name}-2a-describemode.png` });
  { const bx = await frame.getByText(ITEM).first().boundingBox(); log('item box', JSON.stringify(bx)); await page.touchscreen.tap(bx.x + 40, bx.y + bx.height / 2); }
  await page.waitForTimeout(1400);
  const desc2 = (await L.text(page)).match(/[^\n]*(recharg|evok|mirror|reflect)[^\n]*/i)?.[0];
  await page.screenshot({ path: `ph-${name}-2b-describe.png` });
  log('describe2 ctx', (await L.dbg(page)).context, desc2, await dockButtons(page));
  await backToMap(page); b = await snap(page);
  res.inspect2 = { ok: same(a, b), desc: desc2 }; log('inspect2', JSON.stringify(res.inspect2));
  // 2. Look: tap a map cell, info, cancel
  a = await snap(page);
  await tapDock(page, /^Look/); const lookCtx = (await L.dbg(page)).context; log('dock look', await dockButtons(page));
  const cv = page.locator('iframe.dcss-client'); const bb = await cv.boundingBox();
  await page.touchscreen.tap(bb.x + bb.width * 0.5 + 64, bb.y + bb.height * 0.35); await page.waitForTimeout(800);
  const afterTapCtx = (await L.dbg(page)).context;
  await page.screenshot({ path: `ph-${name}-3-look.png` });
  await backToMap(page); b = await snap(page);
  res.look = { lookCtx, afterTapCtx, ok: same(a, b) }; log('look', JSON.stringify(res.look));
  // 3. Evoke, choose the item, aim, cancel
  a = await snap(page);
  const fanLabels = await chooseFromFan(page, 'Cast (z)', /Evoke/); log('pack fan', fanLabels);
  log('ctx after evoke', (await L.dbg(page)).context); await page.screenshot({ path: `ph-${name}-4-evokemenu.png` });
  log('evoke menu dock', await dockButtons(page));
  if ((await L.dbg(page)).context === 'menu') { await tapItem(page); await page.waitForTimeout(1200); }
  const aimCtx = (await L.dbg(page)).context; const aimDock = await dockButtons(page); log('aim', aimCtx, aimDock);
  await page.screenshot({ path: `ph-${name}-5-aim.png` });
  await tapDock(page, /^Cancel/); await backToMap(page);
  b = await snap(page); res.cancel = { aimCtx, aimDock, ok: same(a, b) }; log('cancel', JSON.stringify(res.cancel));
  // 3b. In aim mode, one tap on the map: what happens?
  a = await snap(page);
  await chooseFromFan(page, 'Cast (z)', /Evoke/);
  if ((await L.dbg(page)).context === 'menu') { await tapItem(page); await page.waitForTimeout(1200); }
  const aim2 = (await L.dbg(page)).context;
  { const bb2 = await page.locator('iframe.dcss-client').boundingBox(); await page.touchscreen.tap(bb2.x + bb2.width * 0.5 + 32, bb2.y + bb2.height * 0.3); }
  await page.waitForTimeout(1200);
  const afterAimTap = await snap(page);
  await page.screenshot({ path: `ph-${name}-5b-aimtap.png` });
  res.aimTap = { aimCtx: aim2, ctxAfterTap: afterAimTap.ctx, timePassed: afterAimTap.time !== a.time, moved: afterAimTap.pos !== a.pos, msgs: (await L.text(page)).split('\n').slice(0, 3).join(' | ') };
  log('aimTap', JSON.stringify(res.aimTap));
  await backToMap(page);
  // 4. Evoke for real via taps: pick target with the dock's select/fire button
  a = await snap(page);
  await chooseFromFan(page, 'Cast (z)', /Evoke/);
  if ((await L.dbg(page)).context === 'menu') { await tapItem(page); await page.waitForTimeout(1200); }
  const ctx2 = (await L.dbg(page)).context;
  const fire = page.getByRole('group', { name: 'Actions' }).getByRole('button', { name: /Fire|Select|Target|Enter/ });
  if (await fire.count()) await fire.first().tap(); await page.waitForTimeout(1500);
  if ((await L.dbg(page)).context === 'yesno') await tapDock(page, /^Yes/);
  await page.waitForTimeout(800);
  b = await snap(page); const msgs = (await L.text(page)).split('\n').slice(0, 5).join(' | ');
  res.evoke = { ctx: ctx2, ok: b.time > a.time, before: a, after: b, msgs }; log('evoke', JSON.stringify(res.evoke));
  await page.screenshot({ path: `ph-${name}-6-evoked.png` });
  await backToMap(page);
  // 5. Save (More → Save) and reload, resume
  a = await snap(page);
  await tapDock(page, /^More/); log('more ctx', (await L.dbg(page)).context, await dockButtons(page));
  await page.screenshot({ path: `ph-${name}-7-more.png` });
  const sv = page.locator('dialog.shell-menu').getByRole('button', { name: /^Save and exit S?$/ });
  log('save buttons', await page.locator('dialog.shell-menu').getByRole('button', { name: /Save/ }).allInnerTexts());
  await sv.first().tap(); await page.waitForTimeout(1200);
  log('after save cmd ctx', (await L.dbg(page))?.context, await dockButtons(page).catch(() => []));
  if ((await L.dbg(page))?.context === 'yesno') await tapDock(page, /^Yes/);
  await page.waitForTimeout(1200); log('after save tap ctx', (await L.dbg(page))?.context);
  if ((await L.dbg(page))?.context === 'yesno') await tapDock(page, /^Yes/);
  await page.waitForTimeout(2500);
  log('after save ctx', (await L.dbg(page))?.context);
  await page.reload(); await launcher.waitFor({ timeout: 120000 }); await page.waitForTimeout(1000);
  await launcher.getByRole('button', { name: new RegExp('^Continue ' + name) }).tap();
  await L.waitCtx(page, 'map', 180000); await page.waitForTimeout(1500);
  b = await snap(page); res.resume = { ok: same(a, b), before: a, after: b }; log('resume', JSON.stringify(res.resume));
  console.log('RES', JSON.stringify(res));
  await ctx.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 400)); console.log('RES', JSON.stringify(res)); process.exit(1); });
