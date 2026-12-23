export default async (page) => {
  const q = (s) => page.locator(s),
    checks = [];
  const check = (v, m) => {
    if (!v) throw Error(m);
    checks.push(m);
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await q('.graph-node').first().click();
  await page.evaluate(() =>
    document.querySelector('.network-workspace').style.setProperty('--net-inspector-width', '220px'),
  );
  const speed = q('#network-speed');
  await speed.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  check((await speed.inputValue()) === '0.25', 'Скорость с клавиатуры');
  await q('#playback-toggle').click();
  await q('#network-breakpoint').selectOption('joined');
  await q('#playback-toggle').click();
  await q('.network-inspector select').first().selectOption({ label: 'Гиперэкспоненциальное' });
  await q('#network-fast').click();
  await q('.net-kpi').first().waitFor();
  for (const width of [1440, 1101, 901, 768, 651, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const tab of ['statistics', 'experiments', 'distributions']) {
      await q('[data-results-tab=' + tab + ']').click();
      if (tab === 'experiments')
        await q('.net-control-grid select:visible').first().selectOption('throughput');
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            'select,.network-inspector,.inspector-scroll,.settings-grid,.transport,.run-readout,.net-control-grid,.field,.net-kpi',
          ),
        ]
          .filter((s) => s.clientWidth && s.scrollWidth > s.clientWidth + 1)
          .map((s) => s.id || s.className || s.tagName),
      );
      check(!overflow.length, width + ' ' + tab + ' ' + overflow.join(','));
    }
  }
  return { passed: checks.length, checks };
};
