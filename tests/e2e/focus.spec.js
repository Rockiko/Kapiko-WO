import { expect, test } from '@playwright/test';

const ENDPOINT = 'https://script.google.com/macros/s/test/exec';
const DEBOUNCE_MS = 80;
const TYPE_DELAY = 200;

async function useMonday(page) {
  await page.clock.install({ time: new Date('2026-12-21T05:00:00Z') });
  await page.clock.resume();
}

async function openWorkout(page) {
  await page.getByTestId('nav-today').click();
  await expect(page.getByTestId('session-name')).toBeVisible();
}

async function typeKeepingFocus(locator, text, delay, settleMs = 0) {
  await locator.click();
  await locator.press('ControlOrMeta+a');
  await locator.press('Backspace');
  await expect(locator).toBeFocused();
  await locator.pressSequentially(text, { delay });
  await expect(locator).toBeFocused();
  await expect(locator).toHaveValue(text);
  if (settleMs) await locator.page().waitForTimeout(settleMs);
}

async function typeAllFields(page, delay, settleMs = 0) {
  await page.getByTestId('nav-body').click();
  const chest = page.locator('[data-edit="body-chest"]');
  await typeKeepingFocus(chest, '102', delay, settleMs);
  await chest.press('Tab');
  await page.locator('h1').click();
  await expect(page.locator('[data-edit="body-chest"]')).toHaveValue('102');
  if (settleMs) await page.waitForTimeout(80);

  await openWorkout(page);
  const load = page.locator('input[data-field="loadKg"]').first();
  await expect(load).toBeVisible();
  await load.scrollIntoViewIfNeeded();
  await typeKeepingFocus(load, '22.5', delay, settleMs);

  await page.getByTestId('nav-food').click();
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByRole('link', { name: 'Add food' }).click();
  await typeKeepingFocus(page.locator('[data-edit="food-kcal"]'), '2300', delay, settleMs);

  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'Training defaults' }).click();
  const step = page.locator('[data-edit="setting-load"]');
  await step.scrollIntoViewIfNeeded();
  await typeKeepingFocus(step, '15', delay, settleMs);
}

test('typing keeps focus when sync is off', async ({ page }) => {
  await useMonday(page);
  await page.goto('/');
  await typeAllFields(page, 40);
});

test('typing keeps focus while a mocked sheet sync runs', async ({ page }) => {
  await useMonday(page);
  await page.addInitScript((ms) => { window.__daizukeSyncDebounceMs = ms; }, DEBOUNCE_MS);
  await page.route('https://script.google.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ok: true }),
  }));
  await page.goto('/');
  await page.getByTestId('nav-settings').click();
  await page.locator('[data-edit="sync-url"]').fill(ENDPOINT);
  await page.locator('[data-edit="sync-token"]').fill('secret-token');
  await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('daizuke-gym');
    request.onsuccess = () => {
      const get = request.result.transaction('kv').objectStore('kv').get('sync');
      get.onsuccess = () => resolve(Boolean(get.result?.url && get.result?.token));
    };
  }))).toBe(true);

  await typeAllFields(page, TYPE_DELAY, DEBOUNCE_MS + 400);

  await expect(page.getByTestId('sync-pending')).toHaveText('0 waiting');
  await expect(page.getByTestId('sync-status')).not.toContainText('Never');
  await expect(page.locator('[data-edit="setting-load"]')).toBeFocused();
  await expect(page.locator('[data-edit="setting-load"]')).toHaveValue('15');
});
