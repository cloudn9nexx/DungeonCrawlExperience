// Phone soak test (engineering; regression for the Android "Aborted()" report, 2026-12-11).
// Pixel 7 emulation, repeated games of SPECIES BG until TOTAL actions with ordinary touch play: dock
// Fight/Explore/Rest/stairs, Throw at distant monsters, map taps and long-presses (right clicks) near
// the player, and rapid bursts of Fight/Throw/Quaff taps when "too injured to fight recklessly".
// Logs the game's own stderr (ERROR lines) and exits 1 on any crash or page error.
// usage: node phone-soak.cjs BASE_URL OUTDIR NAMEPREFIX BG TOTAL_ACTIONS [SPECIES]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const [base, out, prefix, bg, total = '1500', sp = 'Human'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const log = (...a) => { const s = new Date().toISOString().slice(11, 19) + ' ' + a.join(' '); console.log(s); fs.appendFileSync(`${out}/log.txt`, s + '\n'); };
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['Pixel 7'] });
  await c.addInitScript(() => {
    const W = window.Worker;
    window.Worker = function (...a) { const w = new W(...a); w.addEventListener('message', (e) => { const m = e.data;
      if (m && ((m.type === 'log' && m.level !== 'info' && m.text) || m.type === 'error' || m.type === 'exit')) console.log('DCSSMSG ' + JSON.stringify(m).slice(0, 1500)); }); return w; };
    window.Worker.prototype = W.prototype;
  });
  const p = await c.newPage();
  let crashed = false;
  p.on('console', (m) => { const t = m.text(); if (/DCSSMSG/.test(t)) { log(t.slice(0, 1200)); if (/"type":"error"/.test(t)) crashed = true; } });
  p.on('pageerror', (e) => { pageErrors++; log('PAGEERR', String(e)); });
  const dbg = () => p.evaluate(() => { const d = window.__rogueArchive?.adapter.debug; return d ? { context: d.context, player: d.player, map: d.map, text: d.text() } : null; }).catch(() => null);
  const frame = p.frameLocator('iframe.dcss-client');
  const dock = p.getByRole('group', { name: 'Actions' });
  const key = async (k, w = 400) => { await frame.locator('body').press(k).catch(() => {}); await p.waitForTimeout(w); };
  const tap = async (re, k, w = 600) => { const bt = dock.getByRole('button', { name: re }).first(); if (await bt.count()) { await bt.tap().catch(() => {}); await p.waitForTimeout(w); return true; } await key(k, w); return false; };
  const DIRS = ['h','j','k','l','y','u','b','n']; let di = 0;
  await p.goto(base + '?debug=1#/play/dcss');
  const results = [];
  let actions = 0, games = 0, bursts = 0, throws = 0, taps = 0, pageErrors = 0;
  while (actions < Number(total) && !crashed) {
    const l = p.locator('.dcss-launcher'); await l.waitFor({ timeout: 180000 }); await p.waitForTimeout(800);
    games++;
    const name = `${prefix}${games}`;
    await l.getByLabel('New character').fill(name);
    await l.getByRole('button', { name: 'Start' }).click();
    const choice = (t) => frame.locator('.ui-popup .newgame-choice .button', { hasText: new RegExp(`- ${t}$`) }).first();
    for (const t of [sp, bg]) { const o = choice(t); await o.waitFor({ timeout: 90000 }); await o.tap(); await p.waitForTimeout(300); await o.tap(); await p.waitForTimeout(1500); }
    for (let i = 0; i < 5; i++) { const d = await dbg(); if (d && d.context !== 'map') { await key('a', 700); await key('Enter', 700); } }
    log('GAME', name, 'started');
    let lastTurn = -1, same = 0, seen = {};
    while (actions < Number(total) && !crashed) {
      actions++;
      if (await l.isVisible().catch(() => false)) { const died = /has died/.test(await l.innerText()); log('GAME', name, died ? 'died' : 'ended', JSON.stringify(seen)); results.push({ name, died, ...seen }); break; }
      const d = await dbg();
      if (!d || !d.player) { await p.waitForTimeout(500); continue; }
      if (d.player.xl) seen = { xl: d.player.xl, depth: d.player.depth, place: d.player.place, turn: d.player.turn, hp_max: d.player.hp_max };
      if (d.context === 'more') { await tap(/^Continue/, 'Enter', 400); continue; }
      if (d.context === 'prompt' && /Increase \(S\)trength/.test(d.text)) { await key('D', 600); continue; }
      if (d.context === 'menu' && /Select the skills/.test(d.text)) { await key('Enter', 600); continue; }
      if (d.context === 'yesno') { await tap(/^Yes/, 'y', 600); continue; }
      if (d.context !== 'map') { await tap(/^Close|^Cancel/, 'Escape', 400); continue; }
      if (Number(d.player.turn) === lastTurn) same++; else { same = 0; lastTurn = Number(d.player.turn); }
      const last = d.text.split('\n').filter((x) => x.trim()).slice(-2).join(' ');
      if (same > 6) { await key(DIRS[di++ % 8], 400); if (same > 14) { await tap(/^Explore/, 'o', 800); } continue; }
      if (d.map.hostiles > 0) {
        if (/too injured to fight/.test(last)) {
          bursts++; log('BURST', bursts, 'hp', d.player.hp + '/' + d.player.hp_max, 'adjacent', d.map.adjacent);
          const f = dock.getByRole('button', { name: /^Fight/ }).first();
          for (let k = 0; k < 25; k++) { await f.tap({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(40); }
          const th = dock.getByRole('button', { name: /^Throw|^Fire/ }).first();
          for (let k = 0; k < 10; k++) { await th.tap({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(40); }
          const q = dock.getByRole('button', { name: /^Quaff/ }).first();
          for (let k = 0; k < 5; k++) { await q.tap({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(40); }
          await p.waitForTimeout(1500);
          if (d.map.adjacent > 0) for (let k = 0; k < 8; k++) { await frame.locator('body').press(DIRS[di++ % 8]).catch(() => {}); await p.waitForTimeout(60); }
          await p.waitForTimeout(800);
          continue;
        }
        if (/No reachable target/.test(last)) { await tap(/^Explore/, 'o', 1000); continue; }
        if (d.map.adjacent === 0 && Math.random() < 0.6) {
          const th = dock.getByRole('button', { name: /^Throw|^Fire/ }).first();
          if (await th.count()) { await th.tap().catch(() => {}); await p.waitForTimeout(700); throws++;
            if ((await dbg())?.context !== 'map') await key('Enter', 600);
            continue; }
        }
        if (Math.random() < 0.3) {
          const bb = await frame.locator('#dungeon').boundingBox().catch(() => null);
          if (bb) {
            const x = bb.x + bb.width / 2 + (Math.floor(Math.random() * 5) - 2) * 32, y = bb.y + bb.height / 2 + (Math.floor(Math.random() * 5) - 2) * 32;
            if (taps++ % 2) await p.mouse.click(x, y, { button: 'right' }); else await p.touchscreen.tap(x, y);
            await p.waitForTimeout(600);
            for (let j = 0; j < 3 && (await dbg())?.context !== 'map'; j++) await key('Escape', 400);
            continue;
          }
        }
        await tap(/^Fight/, 'Tab', 500); continue;
      }
      if (d.player.hp < d.player.hp_max * 0.6 && Math.random() < 0.7) { await tap(/^Rest/, '5', 1200); continue; }
      if (/Done exploring|explored|nothing left/.test(last)) {
        if (d.map.underfoot === 'down') await tap(/^Down/, '>', 1500);
        else { await key('G', 500); await key('>', 500); await key('Enter', 1500); }
        continue;
      }
      await tap(/^Explore/, 'o', 1000);
    }
  }
  const d = await dbg();
  log('END crashed', crashed, 'pageErrors', pageErrors, 'games', games, 'actions', actions, 'throws', throws, 'taps', taps, 'bursts', bursts, 'ctx', d?.context, 'turn', d?.player?.turn, 'place', d?.player?.place, 'xl', d?.player?.xl);
  await p.screenshot({ path: `${out}/end.png` }).catch(() => {});
  await b.close();
  fs.writeFileSync(`${out}/games.json`, JSON.stringify({ bg, sp, crashed, pageErrors, actions, throws, taps, bursts, games: results }, null, 1));
  process.exit(crashed || pageErrors ? 1 : 0);
})();
