export default async (page) => {
  const q = (s) => page.locator(s),
    checks = [],
    check = (v, m) => {
      if (!v) throw Error(m);
      checks.push(m);
    };
  await q('.graph-node').first().waitFor();
  await q('#network-fast').click();
  await q('.net-kpi').first().waitFor();
  const sel = q('#result-precision'),
    set = (d) => sel.selectOption(String(d));
  await set(2);
  const value = () => q('.net-kpi strong').nth(4).innerText();
  check(/,\d{2}$/.test(await value()), '2 digits ' + (await value()));
  await set(0);
  check(!/[,]/.test(await value()), '0');
  await set(8);
  check(/,\d{8}$/.test(await value()), '8');
  await q('#network-metrics').screenshot({ path: 'output/network.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await sel.scrollIntoViewIfNeeded();
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile');
  await sel.click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'output/network-picker.png' });
  await page.keyboard.press('Escape');
  await set(3);
  await page.reload();
  await sel.waitFor({ state: 'attached' });
  check((await sel.inputValue()) === '3', 'persist');
  return { passed: checks.length, checks };
};
