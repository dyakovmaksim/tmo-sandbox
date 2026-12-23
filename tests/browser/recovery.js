import assert from 'node:assert/strict';
export default async (page) => {
  const key = 'tmo-network-v1',
    backup = 'tmo-network-invalid-backup';
  for (const raw of ['{"broken":', '{"nodes":false}']) {
    await page.waitForTimeout(300);
    await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key, raw });
    await page.reload();
    await page.locator('.graph-node').first().waitFor();
    await page.waitForFunction((key) => localStorage.getItem(key)?.includes('"edges"'), key);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), backup), raw);
  }
  return { passed: 2 };
};
