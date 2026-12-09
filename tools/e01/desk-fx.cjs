const L = require('./lib.cjs'); const B = require('./bot.cjs');
const [base, name, letter = 'g', profile = 'prof-desk', mode = 'melee'] = process.argv.slice(2);
const t0 = Date.now(); const log = (...m) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...m);
const res = {};
const snap = async (page) => { const d = await L.dbg(page); return { ctx: d.context, place: (d.player.place ?? '') + ':' + d.player.depth, time: d.player.time, pos: JSON.stringify(d.player.pos), hp: d.player.hp, hpmax: d.player.hp_max, xl: d.player.xl, hostiles: d.map.hostiles, inGame: d.inGame }; };
const msgs = async (page, n = 6) => (await L.text(page)).split('\n').slice(0, n).join(' | ');
const history = async (page) => { await L.key(page, 'Control+p', 1000); const t = await page.frameLocator('iframe.dcss-client').locator('body').innerText(); await L.key(page, 'Escape', 500); return t; };
async function cont(g) { const launcher = g.page.locator('.dcss-launcher'); await launcher.waitFor({ timeout: 120000 }); await g.page.waitForTimeout(1000); await launcher.getByRole('button', { name: new RegExp('^Continue ' + name) }).click(); await L.waitCtx(g.page, 'map', 180000); await g.page.waitForTimeout(1200); }
(async () => {
  let g = await L.open(base, { extraOpts: ['autofight_stop=0'], profile: (process.env.E01_PROFILES || require('os').tmpdir() + '/') + profile });
  await cont(g); let page = g.page;
  let a = await snap(page); log('resumed', JSON.stringify(a));
  await L.key(page, 'V', 700); res.resourceLine = ((await page.frameLocator('iframe.dcss-client').locator('body').innerText()).match(/[^\n]* - [^\n]*(mirror|rod|phial|tin|box|sack|vane|gravitam)[^\n]*/i) || [])[0]; await L.key(page, 'Escape', 500); log('resource', res.resourceLine);
  res.char = ((await L.text(page)).match(/[^\n]*(Minotaur|Deep Elf|Spriggan)[^\n]*/) || [])[0];
  // 1. Evoke at default target
  await L.key(page, 'V', 700); await L.key(page, letter, 900);
  const ctx = (await L.dbg(page)).context; const aimMsg = await msgs(page, 3);
  await L.key(page, 'Enter', 1200);
  if ((await L.dbg(page)).context === 'yesno') await L.key(page, 'y', 900);
  let b = await snap(page);
  res.evoke = { aimCtx: ctx, aimMsg, ok: b.time > a.time, msgs: await msgs(page, 4) }; log('evoke', JSON.stringify(res.evoke));
  await page.screenshot({ path: `dk-${name}-evoke.png` });
  // 2. Retreat at once: interlevel travel up (fight only when cornered)
  a = await snap(page);
  const tr = Date.now() + 120000; let fightsOnWay = 0;
  while (Date.now() < tr) {
    const dd = await B.clearScreens(page, () => {});
    if (!dd?.inGame || dd.player.depth !== 3) break;
    await L.key(page, 'G', 400); await L.key(page, '<', 400); if ((await L.dbg(page))?.context !== 'map') await L.key(page, 'Enter', 400);
    await page.waitForTimeout(1500);
    const d2 = await L.dbg(page);
    if (d2?.inGame && d2.player.depth === 3 && d2.map.adjacent > 0) { await L.key(page, 'Tab', 350); fightsOnWay++; }
    else if (d2?.inGame && d2.player.depth === 3 && d2.player.time === dd.player.time) { await L.key(page, 'k', 300); }
  }
  let d = await L.dbg(page);
  if (!d?.inGame) { res.retreat = { result: 'died', fightsOnWay }; log('retreat', JSON.stringify(res.retreat)); }
  else {
    const up = await snap(page); const h0 = await history(page);
    res.retreat = { from: a.place, to: up.place, ok: up.place.endsWith(':2'), fightsOnWay, hp: up.hp + '/' + up.hpmax, followed: up.hostiles, msgs: (h0.match(/[^\n]*(follow|climb|stairs)[^\n]*/gi) || []).slice(-3) };
    log('retreat', JSON.stringify(res.retreat));
    await page.screenshot({ path: `dk-${name}-retreat.png` });
    // 3. Save, reload, resume
    a = await snap(page); await L.key(page, 'S', 900); if ((await L.dbg(page))?.context === 'yesno') await L.key(page, 'y', 1500);
    await page.waitForTimeout(1500); await page.reload(); await cont(g);
    b = await snap(page); res.resume = { ok: a.time === b.time && a.place === b.place && a.hp === b.hp, before: a, after: b }; log('resume', JSON.stringify(res.resume));
    // 4. Rest, return, fight to the end (or 5 min)
    await L.key(page, '5', 3000);
    const end = Date.now() + 300000; let rounds = 0;
    while (Date.now() < end) {
      const dd = await B.clearScreens(page, () => {});
      if (!dd?.inGame) break;
      if (dd.map.hostiles === 0) {
        if (dd.player.hp < dd.player.hp_max * 0.9) { await L.key(page, '5', 1500); continue; }
        if (dd.player.depth < 3) { await L.key(page, 'G', 400); await L.key(page, '>', 400); if ((await L.dbg(page))?.context !== 'map') await L.key(page, 'Enter', 400); await page.waitForTimeout(1500); continue; }
        await L.key(page, 'o', 900); continue;
      }
      const t = dd.player.time; rounds++;
      if (mode === 'cast' && dd.player.mp > 0) { await L.key(page, 'z', 400); await L.key(page, 'a', 500); if (/aim|look|direction/.test((await L.dbg(page)).context)) await L.key(page, 'Enter', 400); else await L.key(page, 'Escape', 300); }
      else await L.key(page, 'Tab', 350);
      if ((await L.dbg(page))?.player?.time === t) await L.key(page, 'hjklyubn'[Math.floor(Math.random() * 8)], 350);
    }
    d = await L.dbg(page);
    if (!d?.inGame) res.fight = { result: 'died', rounds };
    else {
      const h = await history(page); b = await snap(page);
      res.fight = { result: 'alive', rounds, after: b, kills: (h.match(/You kill|You destroy/g) || []).length, recharge: (h.match(/[^\n]*(inert|readiness|recharg|ready)[^\n]*/gi) || []).slice(-3) };
      await L.key(page, 'V', 700); res.mirrorState = ((await page.frameLocator('iframe.dcss-client').locator('body').innerText()).match(/[^\n]* - [^\n]*(mirror|rod|phial|tin|box|sack|vane|gravitam)[^\n]*/i) || [])[0]; await L.key(page, 'Escape', 500);
      await L.key(page, 'S', 900); if ((await L.dbg(page))?.context === 'yesno') await L.key(page, 'y', 1500);
    }
    log('fight', JSON.stringify(res.fight), res.mirrorState);
  }
  console.log('RES', JSON.stringify(res)); await g.ctx.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 300)); console.log('RES', JSON.stringify(res)); process.exit(1); });
