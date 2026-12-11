// Crash screen names the game's own reason (regression for the Android "Aborted()" report).
// A save made in a native WIZARD build after entering wizard mode makes the browser build (built
// without wizard mode) fail an ASSERT while loading (tags.cc: ability 10000 out of range): an
// inherited, wizard-only crash used here as a reliable trigger. Before the fix the screen said only
// "Aborted(). Build with -sASSERTIONS for more info."; now it also shows "ERROR in '<file>' at line N: ...".
// usage: node crash-report.cjs BASE_URL WIZARD_SAVE.cs OUTDIR
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const [base, file, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['Pixel 7'] });
  const p = await c.newPage();
  const name = path.basename(file, '.cs');
  await p.goto(base + '#/play/dcss');
  await p.locator('.dcss-launcher').waitFor({ timeout: 180000 });
  await p.getByRole('button', { name: 'Menu' }).click();
  const dlg = p.locator('dialog.shell-menu');
  await dlg.locator('input[type=file]').setInputFiles(file);
  await p.waitForTimeout(800);
  const imp = dlg.getByRole('button', { name: 'Import', exact: true });
  if (await imp.count()) await imp.click();
  await p.waitForTimeout(2000);
  await p.reload();
  const l = p.locator('.dcss-launcher');
  await l.waitFor({ timeout: 180000 });
  await l.getByRole('button', { name: new RegExp('^Continue ' + name + ',') }).click();
  let text = '';
  for (let i = 0; i < 60 && !/stopped unexpectedly|Aborted/.test(text); i++) {
    await p.waitForTimeout(500);
    text = await p.locator('body').innerText();
  }
  await p.screenshot({ path: `${out}/crash-screen.png` });
  const ok = /ERROR in '[^']+' at line \d+/.test(text);
  console.log(`${ok ? 'PASS' : 'FAIL'} crash screen names the game's error — ` + (text.match(/[^\n]*(Aborted|ERROR in)[^\n]*/g) || []).join(' | ').slice(0, 400));
  await b.close();
  process.exit(ok ? 0 : 1);
})();
