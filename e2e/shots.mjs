import { chromium } from '@playwright/test';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 812 } });
await p.goto('http://localhost:4173/?debug=1');
await p.getByTestId('money').waitFor();
const shot = async (name) => p.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true });
await shot('start');
await p.getByTestId('tab-shop').click();
await shot('shop-start');
 await p.getByTestId('tab-plan').click();
 await shot('plan-start');
await p.evaluate(() => {
  window.__sfi.setMoney(1e6);
  for (const def of ['case-atx', 'board-atx-g0', 'cpu-std-g0', 'ram-m-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-tower-g0', 'fan-g0']) window.__sfi.act({ type: 'buy', def });
  window.__sfi.setMoney(400);
  window.__sfi.advance(300);
});
for (const t of ['machine', 'jobs', 'build', 'plan', 'shop', 'finance', 'events']) {
  await p.getByTestId('tab-' + t).click();
  await shot(t);
}
await b.close();
