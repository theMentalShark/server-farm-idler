import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    __sfi: { state: any; advance(sec: number): void; setMoney(n: number): void; persist(): void; backdateSave(sec: number): Promise<void> };
  }
}

const money = (p: Page) => p.evaluate(() => window.__sfi.state.money as number);

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  (page as any).__errors = errors;
  await page.goto('/?debug=1');
  await page.evaluate(() => indexedDB.deleteDatabase('keyval-store'));
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect((page as any).__errors).toEqual([]);
});

test('the highlighted bottleneck always matches the real one', async ({ page }) => {
  for (const sec of [0, 30, 90, 200]) {
    await page.evaluate((s) => window.__sfi.advance(s), sec);
    const hot = await page.locator('[data-hot="1"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-stage')));
    expect(hot.length).toBe(1);
    await expect(page.getByTestId('income')).toContainText(`limit: ${hot[0]}`);
    await expect(page.getByTestId('reason')).not.toBeEmpty();
  }
});

test('buy upgrades, overclock into shutdown, recover, and keep progress across a reload', async ({ page }) => {
  await page.evaluate(() => window.__sfi.setMoney(1000));
  await page.getByTestId('tab-upgrades').click();
  await page.getByTestId('unlock-uplink').click();
  await page.getByTestId('buy-uplink').click();
  await page.getByTestId('buy-core').click();
  expect(await page.evaluate(() => window.__sfi.state.machine.owned.core)).toBe(1);
  expect(await page.evaluate(() => window.__sfi.state.machine.owned.uplink)).toBe(1);

  await page.getByTestId('tab-machine').click();
  await page.locator('#clock').fill('1.5');
  await expect(page.getByTestId('clock-prediction')).toContainText('overheat');
  await page.evaluate(() => {
    for (let i = 0; i < 300 && window.__sfi.state.machine.status !== 'shutdown'; i++) window.__sfi.advance(1);
  });
  expect(await page.evaluate(() => window.__sfi.state.machine.status)).toBe('shutdown');
  await expect(page.getByTestId('shutdown-overlay')).toBeVisible();
  await expect(page.getByTestId('shutdown-overlay')).toContainText('restart in');
  await expect(page.getByTestId('income')).toContainText('down');

  await page.locator('#clock').fill('1');
  await page.evaluate(() => window.__sfi.advance(90));
  await expect(page.getByTestId('shutdown-overlay')).toHaveCount(0);

  const before = await money(page);
  await page.evaluate(() => window.__sfi.persist());
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByTestId('money')).toBeVisible();
  const after = await money(page);
  expect(after).toBeGreaterThanOrEqual(before);
  expect(await page.evaluate(() => window.__sfi.state.machine.owned.core)).toBe(1);
});

test('closing and reopening credits offline earnings', async ({ page }) => {
  await page.evaluate(() => window.__sfi.setMoney(0));
  const before = await money(page);
  await page.evaluate(() => window.__sfi.backdateSave(3600));
  await page.reload();
  await expect(page.getByTestId('away')).toBeVisible();
  await expect(page.getByTestId('away')).toContainText('Earned');
  expect(await money(page)).toBeGreaterThan(before + 100);
  await page.getByTestId('away-close').click();
  await expect(page.getByTestId('away')).toHaveCount(0);
});

test('export, bad import leaves the save alone, good import restores it', async ({ page }) => {
  await page.evaluate(() => window.__sfi.setMoney(777));
  await page.getByTestId('tab-data').click();
  await page.getByTestId('export').click();
  const text = await page.getByTestId('export-text').inputValue();
  expect(text.startsWith('SFI1:')).toBe(true);

  await page.evaluate(() => window.__sfi.setMoney(5));
  await page.getByTestId('import-text').fill('SFI1:garbage');
  await page.getByTestId('import').click();
  await expect(page.getByTestId('import-msg')).toContainText('Import failed');
  expect(await money(page)).toBeCloseTo(5, 0);

  await page.getByTestId('import-text').fill(text);
  await page.getByTestId('import').click();
  await expect(page.getByTestId('import-msg')).toContainText('restored');
  expect(await money(page)).toBeGreaterThan(700);
});

test('touch targets are at least 44px and nothing overflows sideways', async ({ page }) => {
  for (const tab of ['machine', 'jobs', 'upgrades', 'finance', 'events', 'data']) {
    await page.getByTestId(`tab-${tab}`).click();
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll('button, input[type=range]'))
        .map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, w: r.width, h: r.height }; })
        .filter((r) => r.h < 44 || r.w < 44));
    expect(small).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  }
});

test('an hour in a hidden tab is credited in full, even with background saves in between', async ({ page }) => {
  await page.clock.install();
  await page.clock.runFor(200);
  await page.evaluate(() => window.__sfi.setMoney(0));
  const setVisibility = (v: 'hidden' | 'visible') =>
    page.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, v);
  await setVisibility('hidden');
  await page.clock.fastForward('01:00:00'); // the 10 s save timer fires while hidden
  await setVisibility('visible');
  await page.clock.runFor(200);
  await expect(page.getByTestId('away')).toBeVisible();
  // About an hour of net income (gross 0.2/s minus bills), not just the time since the last background save.
  const credited = await money(page);
  expect(credited).toBeGreaterThan(200);
  expect(credited).toBeLessThan(3600 * 0.25);
});

test('jobs: locked ones say why, and moving the mix changes the money screen', async ({ page }) => {
  await page.getByTestId('tab-jobs').click();
  await expect(page.getByTestId('job-lock-ai')).toContainText('2009');
  await expect(page.getByTestId('job-lock-security')).toContainText('2005');
  await page.getByTestId('job-slider-web').fill('0');
  await page.getByTestId('job-slider-volunteer').fill('1');
  await page.getByTestId('tab-finance').click();
  await expect(page.getByTestId('finance-status')).toContainText('Losing');
});

test('hardware is gated by era and unlocks as the calendar runs', async ({ page }) => {
  await page.evaluate(() => window.__sfi.setMoney(1e6));
  await page.getByTestId('tab-upgrades').click();
  await expect(page.getByTestId('tier-lock')).toContainText('2001');
  await expect(page.getByTestId('buy-tier')).toBeDisabled();
  await page.evaluate(() => window.__sfi.advance(600));
  await page.evaluate(() => window.__sfi.setMoney(1e6));
  await expect(page.getByTestId('tier-lock')).toHaveCount(0);
  await expect(page.getByTestId('buy-tier')).toBeEnabled();
  await expect(page.getByTestId('date')).toContainText('2001');
});

test('events warn, run, and show on every tab', async ({ page }) => {
  await page.evaluate(() => {
    for (let i = 0; i < 1500 && !(window.__sfi.state.events.active || window.__sfi.state.events.pending); i++) window.__sfi.advance(1);
  });
  expect(await page.evaluate(() => !!(window.__sfi.state.events.active || window.__sfi.state.events.pending))).toBe(true);
  await expect(page.getByTestId('event-banner')).toBeVisible();
  await page.getByTestId('tab-events').click();
  await expect(page.getByTestId('era')).toContainText('Dot-com');
  await expect(page.locator('[data-testid="event-active"], [data-testid="event-pending"]')).toBeVisible();
});
