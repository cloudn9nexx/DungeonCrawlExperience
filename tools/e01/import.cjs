const L = require('./lib.cjs');
(async () => {
  const [base, profile, file, phone] = process.argv.slice(2);
  const { page, ctx } = await L.open(base, { profile: (process.env.E01_PROFILES || require('os').tmpdir() + '/') + profile, phone: phone === 'phone' });
  await page.locator('.dcss-launcher').waitFor({ timeout: 120000 });
  await page.getByRole('button', { name: 'Menu' }).click();
  const dlg = page.locator('dialog.shell-menu');
  await dlg.locator('input[type=file]').setInputFiles(file);
  await dlg.getByRole('button', { name: 'Import', exact: true }).click();
  await page.waitForTimeout(1500);
  console.log((await dlg.innerText()).match(/[^\n]*(Imported|import)[^\n]*/gi));
  await page.reload();
  await page.locator('.dcss-launcher').waitFor({ timeout: 120000 });
  await page.waitForTimeout(1500);
  console.log(await page.locator('.dcss-launcher').innerText());
  await ctx.close();
})();
