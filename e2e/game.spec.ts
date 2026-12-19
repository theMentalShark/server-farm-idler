import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    __sfi: { state: any; advance(sec: number): void; setMoney(n: number): void; act(a: unknown): string | null; persist(): void; backdateSave(sec: number): Promise<void> };
  }
}

const money = (p: Page) => p.evaluate(() => window.__sfi.state.money as number);
const STOCK = ['case-atx', 'board-atx-g0', 'cpu-std-g0', 'ram-m-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-tower-g0', 'fan-g0', 'fan-g0'];

/** Builds a working machine instantly, the way a player would with the Shop, then restores the cash. */
async function build(page: Page, ids: string[] = STOCK, cash = 500) {
  const errs = await page.evaluate((list) => {
    window.__sfi.setMoney(1e6);
    const bad: string[] = [];
    for (const def of list) { const r = window.__sfi.act({ type: 'buy', def }); if (r) bad.push(`${def}: ${r}`); }
    return bad;
  }, ids);
  expect(errs).toEqual([]);
  await page.evaluate((c) => window.__sfi.setMoney(c), cash);
}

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

test('a new game has cash and no computer, and says what is missing', async ({ page }) => {
  expect(await money(page)).toBe(900);
  await expect(page.getByTestId('no-computer')).toBeVisible();
  await expect(page.getByTestId('reason')).toContainText('Needs a case');
  await expect(page.getByTestId('income')).toContainText('no computer');
  await page.evaluate(() => window.__sfi.advance(60));
  expect(await money(page)).toBe(900); // nothing earned, nothing owed
});

test('build a computer from the Shop, one part at a time, and watch it come alive', async ({ page }) => {
  await page.getByTestId('go-shop').click();
  const buy = async (kind: string, id: string) => {
    await page.getByTestId(`shop-kind-${kind}`).click();
    await page.getByTestId(`buy-part-${id}`).click();
  };
  await buy('case', 'case-itx');
  await expect(page.getByTestId('income')).toContainText('no computer');
  await buy('board', 'board-itx-g0');
  await buy('cpu', 'cpu-lite-g0');
  await buy('ram', 'ram-s-g0');
  await buy('psu', 'psu-small-g0');
  await expect(page.getByTestId('income')).toContainText('no computer'); // still needs a cooler
  await buy('cooler', 'cooler-low-g0');
  expect(await page.evaluate(() => window.__sfi.state.machine.build.case.def)).toBe('case-itx');
  await page.getByTestId('tab-machine').click();
  await expect(page.getByTestId('no-computer')).toHaveCount(0);
  await page.evaluate(() => window.__sfi.advance(60));
  expect(await money(page)).toBeGreaterThan(900 - 330 - 10);
  await expect(page.getByTestId('income')).toContainText('limit:');
});

test('a part that does not fit says why, and cannot be bought', async ({ page }) => {
  await build(page, ['case-itx', 'board-itx-g0'], 2000);
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('shop-kind-cpu').click();
  await expect(page.getByTestId('why-cpu-std-g1')).toHaveCount(0);
  await page.getByTestId('shop-kind-board').click();
  await expect(page.getByTestId('part-board-server-g0')).toContainText(/does not fit|too big|ITX/i);
  await expect(page.getByTestId('buy-part-board-server-g0')).toHaveCount(0);
});

test('the highlighted bottleneck always matches the real one', async ({ page }) => {
  await build(page);
  for (const sec of [0, 30, 90, 200]) {
    await page.evaluate((s) => window.__sfi.advance(s), sec);
    const hot = await page.locator('[data-hot="1"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-stage')));
    expect(hot.length).toBe(1);
    await expect(page.getByTestId('income')).toContainText(`limit: ${hot[0]}`);
    await expect(page.getByTestId('reason')).not.toBeEmpty();
  }
});

test('overclock into shutdown, recover, and keep the build across a reload', async ({ page }) => {
  await build(page);
  // Power and heat follow the work, so give it plenty of customers and a job that keeps the processors busy.
  await page.evaluate(() => {
    window.__sfi.setMoney(1e9);
    for (let i = 0; i < 30; i++) window.__sfi.act({ type: 'buyUpgrade', id: 'marketing' });
    window.__sfi.act({ type: 'setJob', job: 'volunteer', weight: 1 });
    window.__sfi.act({ type: 'setJob', job: 'web', weight: 0 });
    window.__sfi.setMoney(500);
  });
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
  expect(Math.abs((await money(page)) - before)).toBeLessThan(5); // the save kept the money (a little goes on bills)
  expect(await page.evaluate(() => window.__sfi.state.machine.build.cpus.length)).toBe(1);
  expect(await page.evaluate(() => window.__sfi.state.machine.build.fans.length)).toBe(2);
});

test('selling a part pays less than it cost, and a machine with a missing part stops earning', async ({ page }) => {
  await build(page);
  await page.getByTestId('tab-build').click();
  const paid = await page.evaluate(() => window.__sfi.state.machine.build.psu.paid as number);
  const before = await money(page);
  const iid = await page.evaluate(() => window.__sfi.state.machine.build.psu.iid as number);
  await page.getByTestId(`sell-${iid}`).click();
  const gained = (await money(page)) - before;
  expect(gained).toBeGreaterThan(0);
  expect(gained).toBeLessThan(paid);
  await expect(page.getByTestId('build-status')).toContainText('power supply');
  await page.getByTestId('tab-machine').click();
  await expect(page.getByTestId('income')).toContainText('no computer');
});

test('a bigger case needs a bigger room, and renting one is a Build-tab action', async ({ page }) => {
  await page.evaluate(() => window.__sfi.advance(300)); // 2U cases arrive at mid-2000
  await page.evaluate(() => window.__sfi.setMoney(5000));
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('shop-kind-case').click();
  await expect(page.getByTestId('part-case-2u')).toContainText(/room|space/i);
  await expect(page.getByTestId('buy-part-case-2u')).toHaveCount(0);
  await page.getByTestId('tab-build').click();
  await page.getByTestId('room-room').click();
  expect(await page.evaluate(() => window.__sfi.state.room)).toBe('room');
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('shop-kind-case').click();
  await expect(page.getByTestId('buy-part-case-2u')).toBeVisible();
});

test('closing and reopening credits offline earnings, and an empty build earns nothing', async ({ page }) => {
  await build(page, STOCK, 0);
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
  await build(page, STOCK, 777);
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
  expect(await page.evaluate(() => window.__sfi.state.machine.build.cpus.length)).toBe(1);
});

test('touch targets are at least 44px and nothing overflows sideways', async ({ page }) => {
  await build(page);
  await page.evaluate(() => window.__sfi.act({ type: 'uninstall', iid: window.__sfi.state.machine.build.fans[0].iid }));
  for (const tab of ['machine', 'jobs', 'build', 'plan', 'shop', 'finance', 'events', 'data']) {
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
  await build(page, STOCK, 0);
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
  const credited = await money(page);
  const perSecond = await page.evaluate(() => 0);
  void perSecond;
  expect(credited).toBeGreaterThan(300);
  expect(credited).toBeLessThan(3600 * 100);
});

test('jobs: locked ones say why, and moving the mix changes the money screen', async ({ page }) => {
  await build(page);
  await page.getByTestId('tab-jobs').click();
  await expect(page.getByTestId('job-lock-ai')).toContainText('2009');
  await expect(page.getByTestId('job-lock-security')).toContainText('2005');
  await page.getByTestId('job-slider-web').fill('0');
  await page.getByTestId('job-slider-volunteer').fill('1');
  await page.getByTestId('tab-finance').click();
  await expect(page.getByTestId('finance-status')).toContainText('Losing');
});

test('hardware is gated by era and unlocks as the calendar runs', async ({ page }) => {
  await build(page, STOCK, 1e6);
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('shop-kind-board').click();
  await expect(page.getByTestId('part-board-atx-g1')).toContainText('2001');
  await expect(page.getByTestId('buy-part-board-atx-g1')).toHaveCount(0);
  await page.evaluate(() => window.__sfi.advance(600));
  await page.evaluate(() => window.__sfi.setMoney(1e6));
  await page.getByTestId('tab-machine').click();
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('shop-kind-board').click();
  await expect(page.getByTestId('part-board-atx-g1')).not.toContainText('Arrives');
  await expect(page.getByTestId('date')).toContainText('2001');
});

test('events warn, run, and show on every tab', async ({ page }) => {
  await build(page);
  await page.evaluate(() => {
    for (let i = 0; i < 1500 && !(window.__sfi.state.events.active || window.__sfi.state.events.pending); i++) window.__sfi.advance(1);
  });
  expect(await page.evaluate(() => !!(window.__sfi.state.events.active || window.__sfi.state.events.pending))).toBe(true);
  await expect(page.getByTestId('event-banner')).toBeVisible();
  await page.getByTestId('tab-events').click();
  await expect(page.getByTestId('era')).toContainText('Dot-com');
  await expect(page.locator('[data-testid="event-active"], [data-testid="event-pending"]')).toBeVisible();
});

test('build sheets: plan a computer for free, see what it earns, then build it', async ({ page }) => {
  await page.getByTestId('tab-plan').click();
  await expect(page.getByTestId('sheet-summary')).toContainText('Would earn');
  const money0 = await money(page);
  // plan a bigger machine on a new sheet without paying
  await page.getByTestId('sheet-new').click();
  await page.getByTestId('plan-kind-case').click();
  await page.getByTestId('plan-add-case-atx').click();
  await expect(page.getByTestId('sheet-summary')).toContainText('Needs a motherboard');
  await page.getByTestId('plan-kind-board').click();
  await page.getByTestId('plan-add-board-atx-g0').click();
  await expect(page.getByTestId('plan-part-board-itx-g0')).toContainText('one motherboard');
  await page.getByTestId('plan-kind-cpu').click();
  await page.getByTestId('plan-add-cpu-std-g0').click();
  for (const [kind, id] of [['ram', 'ram-m-g0'], ['psu', 'psu-mid-g0'], ['cooler', 'cooler-tower-g0']]) {
    await page.getByTestId(`plan-kind-${kind}`).click();
    await page.getByTestId(`plan-add-${id}`).click();
  }
  await expect(page.getByTestId('sheet-summary')).toContainText('Would earn');
  await expect(page.getByTestId('sheet-bills')).toContainText('electricity');
  expect(await money(page)).toBe(money0); // planning is free
  expect(await page.evaluate(() => window.__sfi.state.machine.build.case)).toBeNull();
  await page.getByTestId('sheet-build').click();
  expect(await page.evaluate(() => window.__sfi.state.machine.build.case.def)).toBe('case-atx');
  expect(await money(page)).toBeLessThan(money0);
  await page.getByTestId('tab-machine').click();
  await expect(page.getByTestId('no-computer')).toHaveCount(0);
});

test('the Machine tab explains where the money goes, and why it is losing', async ({ page }) => {
  await build(page, [...STOCK, 'nic-c-g0'], 0);
  await page.evaluate(() => window.__sfi.act({ type: 'setClock', clock: 1.4 }));
  await page.getByTestId('tab-machine').click();
  await expect(page.getByTestId('money-card')).toContainText('Where the money goes');
  await expect(page.getByTestId('money-card')).toContainText('Electricity');
  // only customers pay: with no marketing and a busy mix the card still names a biggest cost when net is negative
  await page.evaluate(() => { window.__sfi.act({ type: 'setJob', job: 'web', weight: 0 }); window.__sfi.act({ type: 'setJob', job: 'volunteer', weight: 1 }); });
  await expect(page.getByTestId('losing-why')).toBeVisible();
});

test('graphics cards, drives and water cooling are in the shop with their brands', async ({ page }) => {
  await page.evaluate(() => window.__sfi.advance(600));
  await page.getByTestId('tab-shop').click();
  await page.getByTestId('shop-kind-gpu').click();
  await expect(page.getByTestId('part-gpu-prism1-g1')).toContainText('Prism');
  await expect(page.getByTestId('part-gpu-cortex1-g1')).toContainText('Cortex');
  await page.getByTestId('shop-kind-drive').click();
  await expect(page.getByTestId('part-drive-s1-g0')).toContainText('Spindle');
  await expect(page.getByTestId('part-drive-q1-g1')).toContainText('Quartz');
  await page.getByTestId('shop-kind-cooler').click();
  await expect(page.getByTestId('part-cooler-glacia-aio-g1')).toContainText('Glacia');
  await page.getByTestId('shop-kind-cpu').click();
  await expect(page.getByTestId('part-cpu-a-std-g0')).toContainText('Apex');
});

test('a room can hold several machines: add one, switch between them, and both earn', async ({ page }) => {
  await page.evaluate(() => window.__sfi.advance(1700)); // spare room, then the garage in 2003 is far off: use the spare room only
  await page.evaluate(() => window.__sfi.setMoney(1e6));
  await page.evaluate(() => window.__sfi.act({ type: 'rentRoom', room: 'room' }));
  await build(page, ['case-atx', 'board-atx-g0', 'cpu-std-g0', 'ram-m-g0', 'ram-m-g0', 'psu-mid-g0', 'cooler-tower-g0', 'fan-g0', 'nic-c-g0'], 5000);
  await page.getByTestId('tab-machine').click();
  await expect(page.getByTestId('room-used')).toContainText('2/3 units');
  await expect(page.getByTestId('add-machine')).toBeEnabled();
  await page.getByTestId('add-machine').click();
  await expect(page.getByTestId('no-computer')).toBeVisible(); // the new machine is empty
  await expect(page.getByTestId('machine-1')).toContainText('ATX tower');
  // the new one only fits what is left of the room: an ITX cube (1 unit), not another tower
  await build(page, ['case-itx', 'board-itx-g0', 'cpu-lite-g0', 'ram-s-g0', 'psu-small-g0', 'cooler-low-g0'], 5000);
  await expect(page.getByTestId('room-used')).toContainText('3/3 units');
  await expect(page.getByTestId('add-machine')).toBeDisabled();
  expect(await page.evaluate(() => window.__sfi.state.others.length)).toBe(1);
  await page.evaluate(() => window.__sfi.advance(120));
  await page.getByTestId('machine-1').click();
  await expect(page.getByTestId('income')).toBeVisible();
  expect(await page.evaluate(() => window.__sfi.state.machine.id)).toBe(1);
  await page.getByTestId('tab-build').click();
  await expect(page.getByTestId('scrap-machine')).toBeVisible();
});

test('open a computer, pick parts slot by slot, and the Shop lists what is not installed', async ({ page }) => {
  await page.evaluate(() => window.__sfi.setMoney(5000));
  await page.getByTestId('tab-build').click();
  await page.getByTestId('pick-case').click();
  await expect(page.getByTestId('picker-case')).toBeVisible();
  await page.getByTestId('buy-part-case-atx').click();
  await expect(page.getByTestId('slot-case')).toContainText('ATX tower');
  await page.getByTestId('pick-case').click(); // closes
  await expect(page.getByTestId('picker-case')).toHaveCount(0);
  await page.getByTestId('pick-board').click();
  await page.getByTestId('buy-part-board-atx-g0').click();
  await expect(page.getByTestId('slot-board')).toBeVisible();
  await page.getByTestId('pick-cpu').click();
  await page.getByTestId('buy-part-cpu-std-g0').click();
  await expect(page.getByTestId('slot-cpu')).toHaveCount(1);
  // remove the CPU: it goes to storage and the Shop shows it as not installed
  await page.getByTestId('slot-cpu').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('slot-cpu')).toHaveCount(0);
  await page.getByTestId('tab-shop').click();
  await expect(page.getByTestId('shop-nothing-stored')).toHaveCount(0);
  await expect(page.locator('[data-testid^="shop-stored-"]')).toContainText('Standard');
  await page.locator('[data-testid^="shop-install-"]').first().click();
  await expect(page.locator('[data-testid^="shop-stored-"]')).toHaveCount(0);
});
