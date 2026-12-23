export default async (page) => {
  const q = (s) => page.locator(s),
    checks = [],
    check = (v, m) => {
      if (!v) throw Error(m);
      checks.push(m);
    };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await q('.graph-node').first().waitFor();
  const tab = (id) => q('[data-results-tab=' + id + ']').click();
  const shot = async (name, sel = '.network-results') => {
    await page.evaluate(
      (s) => document.querySelector(s).scrollIntoView({ behavior: 'instant', block: 'start' }),
      sel,
    );
    await page.waitForTimeout(170);
    await page.screenshot({ path: 'output/' + name + '.png' });
  };
  await q('.net-kpi').first().waitFor();
  await q('#network-duration').fill('320');
  await q('#network-duration').press('Tab');
  await q('#network-metrics .report-empty').waitFor();
  await q('#network-metrics .report-empty button').click();
  await q('.net-kpi').first().waitFor();
  check((await q('.net-kpi').count()) === 10, 'metrics');
  check((await q('.stat-details>.net-section-title').count()) === 0, 'no duplicate title');
  for (const key of ['system', 'busy', 'queue']) {
    await q('[data-key=' + key + '].subtle-button').click();
    check(
      (await q('.trend-switch [aria-pressed=true]').getAttribute('data-key')) === key,
      'curve ' + key,
    );
  }
  await q('[data-results-tab=statistics]').focus();
  await page.keyboard.press('ArrowRight');
  check(await q('#network-chart').isVisible(), 'keyboard');
  await tab('log');
  const rows = q('#network-log tbody tr');
  check((await rows.count()) === 50, 'page size');
  await q('.journal-pages button').last().click();
  check((await q('.journal-pages span').textContent()).startsWith('51'), 'pagination');
  const id = await rows.first().locator('td').nth(3).textContent();
  await q('#network-log input').fill(id);
  check(
    (await rows.count()) > 0 &&
      (await rows.evaluateAll((rs, id) => rs.every((r) => r.cells[3].textContent === id), id)),
    'job filter',
  );
  await q('#network-log input').fill('zzzz');
  check((await rows.count()) === 0, 'empty search');
  await q('.journal-filters button').click();
  check((await rows.count()) === 50, 'clear search');
  await tab('experiments');
  check((await q('#network-experiments .net-control-grid label:visible').count()) === 3, 'no sweep');
  await q('#network-experiments select').nth(1).selectOption({ index: 1 });
  check((await q('#network-experiments .net-control-grid label:visible').count()) === 8, 'sweep');
  await tab('distributions');
  const number = q('#network-distributions .spec-fields input').first();
  await number.fill('2.5');
  check(
    JSON.parse(await q('#network-distributions textarea').inputValue()).rate === 2.5,
    'numeric to json',
  );
  await q('#network-distributions .net-control-grid button').click();
  check(await q('#network-distributions textarea').isVisible(), 'advanced');
  await q('#network-distributions .net-control-grid button').click();
  await q('#network-distributions .net-action-row button').first().click();
  check((await q('#network-distributions canvas').count()) > 0, 'preview');
  await page.setViewportSize({ width: 1280, height: 850 });
  await shot('forms');
  await q('#network-theme').click();
  await tab('statistics');
  await shot('light');
  await shot('table', '.stat-details');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('mobile');
  for (const width of [320, 390, 768, 1024, 1100, 1221, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    for (const name of ['statistics', 'charts', 'log', 'warnings', 'experiments', 'distributions']) {
      await tab(name);
      if (width === 390 && ['log', 'charts'].includes(name)) await shot('mobile-' + name);
      check(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        width + ' ' + name,
      );
    }
  }
  return { checks, passed: checks.length };
};
