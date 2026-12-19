import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { parseBackup } from '../../js/backup.js';

test('the workout app has no food screens or food history, and exports only current features', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/#/food/barcode');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(page.locator('.nav a')).toHaveText(['Today', 'History', 'Week', 'Body', 'Settings']);
  expect(await page.locator('.nav a').evaluateAll((links) =>
    links.every((link) => link.offsetLeft + link.offsetWidth <= innerWidth))).toBe(true);
  await page.evaluate(async () => {
    const db = await import('/js/db.js');
    await db.putFood({ id: 'old', name: 'Old meal', kcal: 123 });
    await db.putFoodEntry({ id: 'old-log', name: 'Old meal', date: '2026-12-19', foodId: 'old', kcal: 123 });
    await db.putBody({ date: '2026-12-19', bodyWeightKg: 78 });
  });
  await page.reload();
  await page.getByTestId('nav-week').click();
  await expect(page.getByTestId('week-insight')).not.toContainText(/food|kcal|protein/i);
  await page.getByTestId('nav-settings').click();
  await expect(page.getByText('Food targets')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export food CSV' })).toHaveCount(0);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const json = await readFile(await (await downloaded).path(), 'utf8');
  expect(json).not.toMatch(/"foods"|"foodEntries"|Old meal/);
  expect(parseBackup(json).body).toEqual([{ date: '2026-12-19', bodyWeightKg: 78 }]);

  // Upgrading the app does not erase data on the device.
  expect(await page.evaluate(async () => (await (await import('/js/db.js')).allFoodEntries()).length)).toBe(1);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/#/food/foods');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
});
