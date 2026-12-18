import { chromium } from '@playwright/test';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 812 } });
await p.goto('http://localhost:4173/?debug=1');
await p.getByTestId('money').waitFor();
await p.evaluate(() => { window.__sfi.setMoney(400); window.__sfi.advance(2800); window.__sfi.setMoney(400); });
for (const t of ['machine','jobs','upgrades','finance','events']) {
  await p.getByTestId('tab-' + t).click();
  await p.screenshot({ path: `docs/screenshots/${t}.png`, fullPage: true });
}
await b.close();
