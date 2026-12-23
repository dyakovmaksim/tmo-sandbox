export default async (page) => {
  const q = (s) => page.locator(s),
    errors = [],
    requests = [],
    checks = [];
  const check = (v, m) => {
    if (!v) throw Error(m);
    checks.push(m);
  };
  page.setDefaultTimeout(7500);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const path = page.url().split('?')[0];
  await page.context().setOffline(true);
  await page.goto(path);
  await q('.metric-card').first().waitFor();
  check((await q('.metric-card').count()) === 8, 'Классические показатели');
  check(
    await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].some((f) => f.status === 'loaded');
    }),
    'Шрифт',
  );
  await q('[data-preset=loss]').click();
  await page.waitForFunction(() => !document.querySelector('#run-btn').disabled);
  check((await q('#status').getAttribute('data-state')) !== 'error', 'Расчёт с отказами');
  await q('#save-scenario').click();
  await q('[data-view=compare]').click();
  check((await q('.scenario-row').count()) > 0, 'Сравнение');
  await q('[data-view=course]').click();
  check(await q('[data-panel=course]').isVisible(), 'Материалы курса');
  await q('a[href="?view=network"]').click();
  await q('.graph-node').first().waitFor();
  check((await q('.block-info-button').count()) === 18, 'Компоненты');
  await q('#network-preset-select').selectOption('fork');
  await q('#network-fast').click();
  await q('.net-kpi').first().waitFor();
  check((await q('#network-status').getAttribute('data-state')) === 'success', 'Расчёт Fork–Join');
  await q('[data-results-tab=charts]').click();
  check((await q('#network-chart canvas').count()) >= 6, 'Графики сети');
  const download = page.waitForEvent('download');
  await q('#file-toggle').click();
  await q('#network-export').click();
  check((await download).suggestedFilename().endsWith('.json'), 'Экспорт JSON');
  await page.reload();
  await q('.graph-node').first().waitFor();
  check((await q('.graph-node').count()) === 6, 'Автосохранение');
  await q('a[href="?view=classic"]').click();
  await q('.metric-card').first().waitFor();
  check(
    (await q('.metric-label').allTextContents()).some((t) => t.includes('ρ')),
    'Обратно в песочницу',
  );
  await q('[data-view=compare]').click();
  check((await q('.scenario-row').count()) > 0, 'Сохранение сценария после перехода');
  check(!requests.length, 'Нет HTTP-запросов');
  check(!errors.length, 'Нет исключений');
  return { passed: checks.length, checks, errors, requests };
};
