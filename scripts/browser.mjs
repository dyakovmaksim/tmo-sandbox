import { chromium } from 'playwright';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { serve } from './serve.mjs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const server = serve('dist/site').listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const cases = [
    'offline',
    'recovery',
    'network',
    'network-selects',
    'network-precision',
    'network-report',
    'classic-precision',
  ];
  for (const name of cases) {
    const offline = name === 'offline';
    const page = await browser.newPage({ offline, viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
    });
    page.on('request', (req) => {
      if (offline && /^https?:/.test(req.url())) errors.push(req.url());
    });
    try {
      const { default: run } = await import('../tests/browser/' + name + '.js');
      await page.goto(
        offline
          ? pathToFileURL('dist/TMO.html').href
          : base +
              (name.startsWith('classic') ? 'classic.html' : name === 'network' ? 'network.html' : ''),
      );
      const result = await run(page);
      assert.deepEqual(errors, []);
      console.log(name, result.passed);
    } catch (e) {
      console.error(name, errors);
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  server.close();
  await browser.close();
}
