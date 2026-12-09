// E01 end-to-end on the preview (desktop keyboard). Usage:
//   node run-e01.cjs <base> <name> <speciesKey> <jobKey> [phase...]
const L = require('./lib.cjs'); const B = require('./bot.cjs');
const RES = 'phial|lightning|tremor|mirror|beasts|spiders|vane|gravitam';
const RES_RE = /(phial of floods|lightning rod|tin of tremorstones|phantom mirror|box of beasts|sack of spiders|condenser vane|gravitambourine)/i;
const [base, name, sp, job, weapon = 'c'] = process.argv.slice(2);
const PROFILE = (process.env.E01_PROFILES || require('os').tmpdir() + '/') + (process.env.PROF || 'prof-' + name);
const t0 = Date.now();
const log = (...m) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...m);
const out = { name, steps: {} };
const snap = async (page) => { const d = await L.dbg(page); return { ctx: d.context, place: B.place(d), time: d.player.time, pos: JSON.stringify(d.player.pos), hp: d.player.hp, hpmax: d.player.hp_max, xl: d.player.xl, hostiles: d.map.hostiles, inGame: d.inGame }; };
const msgs = async (page, n = 6) => (await L.text(page)).split('\n').slice(0, n).join(' | ');

async function openGame(opts = {}) {
  const g = await L.open(base, { extraOpts: ['autofight_stop=0', ...(process.env.SEED ? ['-seed ' + process.env.SEED] : [])], profile: PROFILE, ...opts });
  await L.start(g.page, name);
  await g.page.waitForTimeout(2000);
  if ((await L.dbg(g.page)).context === 'start') {
    await L.key(g.page, sp, 800); await L.key(g.page, job, 1500);
    for (let i = 0; i < 3 && (await L.dbg(g.page)).context !== 'map'; i++) await L.key(g.page, weapon, 1500);
  }
  await L.waitCtx(g.page, 'map');
  return g;
}

async function invLetter(page) {
  await L.key(page, 'i', 900);
  const txt = await L.text(page);
  await L.key(page, 'Escape', 400);
  const m = txt.match(/\b([a-zA-Z]) - (?:an? |the )?(?:Gell's )?[^\n]*?(phial of floods|lightning rod|tin of tremorstones|phantom mirror|box of beasts|sack of spiders|condenser vane|gravitambourine)/i);
  return m ? { letter: m[1], item: m[2] } : null;
}

async function seekResource(page, budgetMs) {
  const end = Date.now() + budgetMs;
  let step = 0;
  while (Date.now() < end) {
    step++;
    let d = await B.clearScreens(page, log);
    if (!d?.inGame) return { result: 'ended' };
    const have = step % 5 === 1 ? await invLetter(page) : null;
    if (have) return { result: 'have', ...have };
    d = await L.dbg(page);
    if (d.map.hostiles > 0) {
      const t = d.player.time;
      await L.key(page, 'Tab', 350);
      if ((await L.dbg(page)).player.time === t) await L.key(page, 'hjklyubn'[Math.floor(Math.random() * 8)], 350);
      continue;
    }
    if (d.player.hp / d.player.hp_max < 0.95) { await L.key(page, '5', 1500); continue; }
    // Known on the map? Travel to it.
    await L.key(page, 'Control+f', 500); await L.type(page, RES, 25); await L.key(page, 'Enter', 900);
    const c = (await L.dbg(page)).context;
    if (c === 'menu') {
      log('search found:', (await L.text(page)).match(RES_RE)?.[0]);
      await L.key(page, 'a', 900);
      if ((await L.dbg(page)).context !== 'map') await L.key(page, 'Enter', 600);
      for (let w = 0; w < 30; w++) { await page.waitForTimeout(500); const dd = await L.dbg(page); if (dd.context !== 'map' || dd.map.hostiles) break; }
      // On the square? pick up
      const here = await msgs(page, 6);
      if (RES_RE.test(here) && /You see here|Things that are here/.test(here)) {
        await L.key(page, ',', 900);
        if ((await L.dbg(page)).context === 'menu') {
          const m = (await L.text(page)).match(/\b([a-zA-Z]) - [^\n]*?(phial of floods|lightning rod|tin of tremorstones|phantom mirror|box of beasts|sack of spiders|condenser vane|gravitambourine)/i);
          if (m) { await L.key(page, m[1], 300); await L.key(page, 'Enter', 800); }
        }
        log('pickup:', await msgs(page, 2));
      }
      continue;
    }
    if (c !== 'map') await L.key(page, 'Escape', 300);
    await L.key(page, 'o', 900);
    if (step % 20 === 0) log('seek', JSON.stringify(await snap(page)), await msgs(page, 2));
  }
  return { result: 'timeout' };
}

(async () => {
  let g = await openGame();
  let { page } = g;
  log('start', JSON.stringify(await snap(page)));
  // 1. Descend
  const r = await B.descendTo(page, 3, { log });
  out.steps.descend = { result: r.result, ...(await snap(page)) };
  log('descend', JSON.stringify(out.steps.descend));
  if (r.result !== 'arrived') { console.log('OUT', JSON.stringify(out)); await g.ctx.close(); return; }
  // 2. Find and take the resource
  const s = await seekResource(page, 25 * 60 * 1000);
  out.steps.seek = { ...s, ...(await snap(page)) };
  log('seek', JSON.stringify(out.steps.seek));
  await page.screenshot({ path: `e01-${name}-seek.png` });
  if (s.result !== 'have') { console.log('OUT', JSON.stringify(out)); await g.ctx.close(); return; }
  // 3. Inspect item: no time passes
  let a = await snap(page);
  await L.key(page, 'i', 800); await L.key(page, s.letter, 900);
  const desc = (await L.text(page)).match(/[^\n]*(evok|charge|recharg)[^\n]*/i)?.[0];
  await page.screenshot({ path: `e01-${name}-describe.png` });
  for (let i = 0; i < 3 && (await L.dbg(page)).context !== 'map'; i++) await L.key(page, 'Escape', 400);
  let b = await snap(page);
  out.steps.inspect = { ok: a.time === b.time && a.pos === b.pos, desc, before: a, after: b };
  // 4. Evoke then cancel: no time, no movement
  a = await snap(page);
  await L.key(page, 'V', 800); const c1 = (await L.dbg(page)).context;
  await L.key(page, s.letter, 900); const c2 = (await L.dbg(page)).context;
  await page.screenshot({ path: `e01-${name}-target.png` });
  const prompt = await msgs(page, 3);
  for (let i = 0; i < 3 && (await L.dbg(page)).context !== 'map'; i++) await L.key(page, 'Escape', 400);
  b = await snap(page);
  out.steps.cancel = { ctxMenu: c1, ctxAfterItem: c2, prompt, ok: a.time === b.time && a.pos === b.pos, before: a, after: b };
  // 5. Save, reload, resume
  a = await snap(page);
  await L.key(page, 'S', 900);
  if ((await L.dbg(page))?.context === 'yesno') await L.key(page, 'y', 1500);
  await page.waitForTimeout(2000);
  await g.ctx.close();
  g = await openGame(); page = g.page;
  b = await snap(page);
  const again = await invLetter(page);
  out.steps.resume = { ok: a.time === b.time && a.pos === b.pos && a.place === b.place && !!again, before: a, after: b, inv: again };
  // 6. Evoke for real (target: Enter = default/nearest, else '.')
  a = await snap(page);
  await L.key(page, 'V', 700); await L.key(page, s.letter, 900);
  const ctx = (await L.dbg(page)).context;
  if (ctx === 'aim' || ctx === 'look' || ctx === 'direction') {
    await L.key(page, ctx === 'direction' ? 'l' : 'Enter', 900);
    if ((await L.dbg(page)).context !== 'map') await L.key(page, '.', 900);
  }
  if ((await L.dbg(page)).context === 'yesno') await L.key(page, 'y', 900);
  await page.waitForTimeout(800);
  b = await snap(page);
  out.steps.evoke = { ctx, ok: b.time > a.time, msgs: await msgs(page, 5), before: a, after: b };
  await page.screenshot({ path: `e01-${name}-evoke.png` });
  // 7. Retreat: up the stairs and back
  for (let i = 0; i < 3 && (await L.dbg(page)).context !== 'map'; i++) await L.key(page, 'Escape', 400);
  a = await snap(page);
  await L.key(page, 'G', 500); await L.key(page, '<', 500);
  if ((await L.dbg(page)).context !== 'map') await L.key(page, 'Enter', 500);
  for (let w = 0; w < 60; w++) { await page.waitForTimeout(500); const dd = await L.dbg(page); if (dd.player.depth !== 3 || dd.context !== 'map' || dd.map.hostiles) break; }
  const up = await snap(page);
  out.steps.retreat = { before: a, after: up, msgs: await msgs(page, 3), ok: up.place !== a.place };
  // 8. Keep playing until death or budget (fights the area)
  const r2 = await B.descendTo(page, 6, { log, maxSteps: 900 });
  out.steps.after = { result: r2.result, ...(await snap(page)), msgs: await msgs(page, 6) };
  await page.screenshot({ path: `e01-${name}-end.png` });
  console.log('OUT', JSON.stringify(out));
  await g.ctx.close();
})().catch((e) => { console.log('ERR', e.message); console.log('OUT', JSON.stringify(out)); process.exit(1); });
