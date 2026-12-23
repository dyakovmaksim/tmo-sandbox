export default async (page) => {
  const checks = [],
    errors = [],
    failed = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(r.status() + ' ' + r.url());
  });
  const check = (ok, msg) => {
    if (!ok) throw Error(msg);
    checks.push(msg);
  };
  const fast = async () => {
    await page.locator('#network-fast').click({ timeout: 5000 });
    await page.waitForFunction(
      () =>
        !document.querySelector('#network-run').disabled &&
        document.querySelector('#network-status').dataset.state !== 'busy',
      {},
      { timeout: 10000 },
    );
    check(
      (await page.locator('#network-status').getAttribute('data-state')) === 'success',
      'Успешный DES',
    );
  };
  const preset = async (id) => {
    await page.locator('#network-preset-select').selectOption(id);
  };
  const tab = async (id) => {
    await page.locator('[data-results-tab=' + id + ']').click();
  };
  await page.evaluate(() => {
    localStorage.removeItem('tmo-network-v1');
    localStorage.removeItem('tmo-theme');
  });
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForSelector('.graph-node');
  await page.waitForTimeout(250);
  check((await page.locator('.graph-node').count()) === 4, 'Начальная схема');
  check((await page.locator('#node-library [data-node-type]').count()) === 18, '18 типов блоков');
  check((await page.locator('#network-preset-select option').count()) >= 26, 'Не менее 25 моделей');
  await fast();
  check((await page.locator('.net-kpi').count()) >= 8, 'Реальные показатели');
  check((await page.locator('#network-analytic').innerText()).includes('M/M/1'), 'Аналитика M/M/1');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'output/network-desktop.png' });
  await page.locator('#network-run').click();
  await page.waitForFunction(
    () => document.querySelector('#network-pause').getAttribute('aria-pressed') === 'true',
  );
  await page.waitForTimeout(250);
  check((await page.locator('.graph-node.running').count()) >= 1, 'Реальное визуальное событие');
  await page.locator('#network-pause').click();
  const time = await page.locator('#network-time').innerText();
  await page.waitForTimeout(300);
  check((await page.locator('#network-time').innerText()) === time, 'Пауза воспроизведения');
  await page.locator('#network-step').click();
  check((await page.locator('.graph-node.running').count()) === 1, 'Пошаговый режим');
  await page.locator('#network-stop').click();
  await preset('fork');
  await fast();
  check((await page.locator('.graph-node').count()) === 6, 'Fork–Join топология');
  await tab('charts');
  check(
    (await page.locator('#network-chart').innerText()).includes('Средняя очередь Lq(t) по всей сети'),
    'Средняя очередь по сети',
  );
  check((await page.locator('#network-chart canvas').count()) >= 6, 'Графики событий и распределений');
  await page.screenshot({ path: 'output/network-charts.png' });
  await preset('jackson');
  await fast();
  await tab('statistics');
  check(
    (await page.locator('#network-analytic').innerText()).includes('Джексона'),
    'Аналитическая сеть Джексона',
  );
  await preset('failure');
  await fast();
  check(
    (await page.locator('#network-analytic').innerText()).includes('Аналитическое решение'),
    'Ненадёжная сеть не выдаётся за классическую',
  );
  await preset('mm1');
  await page.locator('[data-node-type=monitor]').click();
  check((await page.locator('.graph-node').count()) === 5, 'Добавление блока');
  await page.locator('#network-undo').click();
  check((await page.locator('.graph-node').count()) === 4, 'Undo');
  await page.locator('#network-redo').click();
  check((await page.locator('.graph-node').count()) === 5, 'Redo');
  await page.locator('#network-undo').click();
  await page.locator('.graph-node[data-type=server]').click();
  check((await page.locator('#property-panel').innerText()).includes('Интенсивность'), 'Панель свойств');
  await page.locator('#property-panel input[type=number]').first().fill('2');
  await page.locator('#property-panel input[type=number]').first().press('Tab');
  await fast();
  await page.locator('#network-duration').fill('150');
  await page.locator('#network-duration').press('Tab');
  check((await page.locator('#network-duration').inputValue()) === '150', 'Изменение горизонта');
  const exported = page.waitForEvent('download');
  await page.locator('#file-toggle').click();
  await page.locator('#network-export').click();
  const d = await exported;
  check(d.suggestedFilename().endsWith('.json'), 'Экспорт модели');
  const svg = page.waitForEvent('download');
  await page.locator('#file-toggle').click();
  await page.locator('#network-svg-export').click();
  check((await svg).suggestedFilename().endsWith('.svg'), 'SVG схемы');
  const png = page.waitForEvent('download');
  await page.locator('#file-toggle').click();
  await page.locator('#network-png-export').click();
  check((await png).suggestedFilename().endsWith('.png'), 'PNG схемы');
  await tab('experiments');
  await page.locator('#network-experiments input[type=number]').first().fill('3');
  await page.locator('#network-experiment-run').click();
  await page.waitForSelector('#network-experiments .net-table', { timeout: 15000 });
  check(
    (await page.locator('#network-experiments').innerText()).includes('Эксперимент завершён'),
    'Независимые репликации',
  );
  await page.screenshot({ path: 'output/network-experiment.png' });
  await preset('processor-sharing');
  await fast();
  await preset('submodel');
  await fast();
  check(
    (await page.locator('#network-status').innerText()).includes('завершено'),
    'Составной блок исполняется',
  );
  await preset('mm1');
  await tab('distributions');
  await page.getByRole('button', { name: 'Построить графики' }).click();
  check((await page.locator('#network-distributions canvas').count()) >= 3, 'Редактор распределений');
  await page.locator('#network-distributions select').first().selectOption('flow');
  await page.locator('#network-distributions select').nth(1).selectOption('mmpp');
  await page.getByRole('button', { name: 'Построить графики' }).click();
  check((await page.locator('#network-distributions canvas').count()) >= 1, 'График реального MMPP');
  await page.locator('#network-theme').click();
  check((await page.locator('html').getAttribute('data-theme')) === 'light', 'Светлая тема');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'output/network-light.png' });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(180);
    check(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Без горизонтального overflow ' + width,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'output/network-mobile.png' });
  check(errors.length === 0, 'JS без исключений: ' + errors.join(';'));
  check(failed.length === 0, 'HTTP без ошибок: ' + failed.join(';'));
  return { passed: checks.length, checks, errors, failed };
};
