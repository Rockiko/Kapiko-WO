import { expect, test } from '@playwright/test';

test('save a Monday start date without changing existing workout history', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-18T03:00:00Z') });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/#/settings');
  await expect(page.getByTestId('programme-start-date')).toBeVisible();
  const past = { id: 'existing-workout', date: '2026-12-17', sessionName: 'Existing workout', finished: true, exercises: [] };
  await page.evaluate(async (log) => (await import('/js/db.js')).putSession(log), past);
  await page.getByRole('button', { name: 'Change start date' }).click();
  await page.getByRole('button', { name: 'Next Monday' }).click();
  await expect(page.locator('[data-edit="setting-start-draft"]')).toHaveValue('2026-12-21');
  await page.getByRole('button', { name: 'Save start date' }).click();
  await expect(page.getByTestId('start-date-status')).toContainText('21 Dec 2026');
  await page.reload();
  await expect(page.getByTestId('programme-start-date')).toContainText('21 Dec 2026');
  await page.getByTestId('nav-today').click();
  await expect(page.getByTestId('programme-pre-start')).toContainText('Programme starts on 21 Dec 2026');
  await expect(page.getByTestId('session-name')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Finish workout' })).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-12-21T03:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('week-label')).toHaveText('Week 1');
  await expect(page.getByTestId('session-name')).toHaveText('Upper A');
  await expect(page.getByTestId('ramp-badge')).toBeVisible();
  const stored = await page.evaluate(async () => (await (await import('/js/db.js')).allSessions()).find((x) => x.id === 'existing-workout'));
  expect(stored).toEqual(past);
  for (const tab of ['today', 'food', 'history', 'week', 'body', 'settings']) {
    await page.getByTestId(`nav-${tab}`).click();
    await page.waitForURL(`**/#/${tab}`);
    const main = page.locator('main');
    await expect(main).toBeVisible();
    expect(await main.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
});

test('cancel or failed start date save leaves the previous date in place', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByTestId('programme-start-date')).toContainText('14 Dec 2026');
  await page.getByRole('button', { name: 'Change start date' }).click();
  await page.locator('[data-edit="setting-start-draft"]').fill('2026-12-28');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByTestId('programme-start-date')).toContainText('14 Dec 2026');
  await page.evaluate(() => {
    const old = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'kv' && key === 'settings' && value.startDate === '2026-12-28') {
        throw new DOMException('Simulated write error', 'QuotaExceededError');
      }
      return old.apply(this, arguments);
    };
  });
  await page.getByRole('button', { name: 'Change start date' }).click();
  await page.locator('[data-edit="setting-start-draft"]').fill('2026-12-28');
  await page.getByRole('button', { name: 'Save start date' }).click();
  await expect(page.getByTestId('start-date-status')).toContainText('previous date is unchanged');
  await expect(page.getByTestId('programme-start-date')).toContainText('14 Dec 2026');
});
