// Run manually: npx vite build && npx vite preview --port 4173, then node e2e/shots.mjs
import { chromium } from '@playwright/test';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 375, height: 812 } });
await p.goto('http://localhost:4173/?debug=1');
await p.getByTestId('money').waitFor();
await p.evaluate(() => { window.__sfi.setMoney(400); window.__sfi.advance(60); });
await p.screenshot({ path: 'docs/screenshots/machine.png', fullPage: true });
await p.getByTestId('tab-upgrades').click();
await p.screenshot({ path: 'docs/screenshots/upgrades.png', fullPage: true });
await b.close();
