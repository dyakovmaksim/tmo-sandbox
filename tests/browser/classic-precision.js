export default async (page) => {
  const q = (s) => page.locator(s),
    checks = [],
    check = (v, m) => {
      if (!v) throw Error(m);
      checks.push(m);
    };
  const wait = () => q('.metric-value').first().waitFor();
  await wait();
  check(!(await q('#lab-choice').count()), 'generic');
  check(
    !/практик|практическ|лаборатор|методич|курса|вариант 4/i.test(await q('body').textContent()),
    'neutral',
  );
  const sel = q('#result-precision'),
    set = (d) => sel.selectOption(String(d));
  const text = (k) => q('[data-metric=' + k + '] .metric-value').innerText();
  await q('#course-calculation summary').click();
  await q('#replay-range').evaluate((e) => {
    e.value = 3;
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await set(2);
  check((await text('meanSystem')) === '2,33', 'L 2');
  check((await text('utilization')) === '70,00 %', '% 2');
  check((await q('#replay-range').inputValue()) === '3', 'replay');
  check((await q('#course-calculation').innerText()).includes('2,33'), 'formula');
  check((await q('#theory').innerText()).includes('2,33'), 'table');
  await set(0);
  check((await text('meanSystem')) === '2', '0');
  await set(8);
  check((await text('meanSystem')) === '2,33333333', '8');
  await q('[data-method=sim]').click();
  await set(4);
  check((await q('#metrics').getAttribute('data-source')) === 'sim', 'method');
  await q('[data-method=exact]').click();
  await page.reload();
  await wait();
  check((await sel.inputValue()) === '4', 'persist');
  await q('.results-card').screenshot({ path: 'output/classic.png' });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await set(8);
    check(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'width ' + width,
    );
    if (width === 390) {
      await q('.results-card').screenshot({ path: 'output/mobile.png' });
      await sel.click();
      await page.waitForTimeout(200);
      await page.screenshot({ path: 'output/picker.png' });
      await page.keyboard.press('Escape');
    }
  }
  await set('auto');
  return { passed: checks.length, checks };
};
