// Descend to a target depth by explore / auto-fight / interlevel travel.
const L = require('./lib.cjs');
const place = (d) => (d?.player?.place ?? '') + ':' + (d?.player?.depth ?? '');
async function clearScreens(page, log) {
  for (let i = 0; i < 6; i++) {
    const d = await L.dbg(page);
    if (!d) return d;
    if (d.context === 'map') return d;
    if (d.context === 'more') { await L.key(page, 'Enter', 200); continue; }
    if (d.context === 'prompt' && /Increase \(S\)trength/.test(await L.text(page))) { log('stat prompt'); await L.key(page, 'S', 400); continue; }
    if (d.context === 'death' || !d.inGame) return d;
    log?.('closing ' + d.context + ' :: ' + (await L.text(page)).split('\n').slice(0, 4).join(' | ').slice(0, 300));
    if (d.context === 'game-over') await page.screenshot({ path: 'gameover-' + Date.now() + '.png' });
    await L.key(page, 'Escape', 300);
  }
  return L.dbg(page);
}
async function descendTo(page, depth, { maxSteps = 600, log = () => {}, lowHp = 0.3 } = {}) {
  let exploredOut = 0, lastTime = -1;
  for (let step = 0; step < maxSteps; step++) {
    let d = await clearScreens(page, log);
    if (!d || !d.inGame) return { result: 'ended', d };
    const p = d.player;
    if (step % 25 === 0) { log(`step ${step} ${place(d)} hp ${p.hp}/${p.hp_max} xl ${p.xl} t ${p.time} hostiles ${d.map.hostiles} :: ` + (await L.text(page)).split('\n').slice(0, 3).join(' | ')); await page.screenshot({ path: `step-${step}.png` }); }
    if (p.depth >= depth && p.place === 'Dungeon') return { result: 'arrived', d };
    const hp = p.hp / (p.hp_max || 1);
    if (d.map.hostiles > 0) {
      if (hp < lowHp && d.map.adjacent === 0) { await L.key(page, 'o', 600); }
      await L.key(page, 'Tab', 350);
      const d2 = await L.dbg(page);
      if (d2?.player?.time === p.time) {
        // Autofight did nothing (caught, no path...): struggle / step.
        await L.key(page, 'hjklyubn'[Math.floor(Math.random() * 8)], 350);
      }
      continue;
    }
    if (hp < 0.95) { await L.key(page, '5', 1500); continue; }
    const before = JSON.stringify(p.pos) + p.time;
    await L.key(page, 'o', 900);
    d = await L.dbg(page);
    const after = JSON.stringify(d.player.pos) + d.player.time;
    const txt = (await L.text(page)).slice(-400);
    if (before === after || /Done exploring|explored|Partly explored/.test(txt)) {
      exploredOut++;
      if (d.context !== 'map') await clearScreens(page, log);
      log(`travel down from ${place(d)} (explore stalled ${exploredOut}) ctx=${d.context} :: ` + txt.split('\n').slice(0, 4).join(' | '));
      if (exploredOut % 10 === 0) await page.screenshot({ path: `stall-${exploredOut}.png` });
      await L.key(page, 'G', 500); await L.key(page, '>', 500);
      let dd = await L.dbg(page);
      if (dd.context !== 'map') await L.key(page, 'Enter', 500);
      for (let w = 0; w < 40; w++) { await page.waitForTimeout(500); dd = await L.dbg(page); if (dd.context !== 'map' || dd.map.hostiles) break; if (dd.player.depth !== d.player.depth) break; }
    }
  }
  return { result: 'steps', d: await L.dbg(page) };
}
module.exports = { descendTo, clearScreens, place };
