import { expect, test } from '@playwright/test';

const ENDPOINT = 'https://script.google.com/macros/s/test/exec';

async function saveSync(page) {
  await page.getByTestId('nav-settings').click();
  await page.locator('[data-edit="sync-url"]').fill(ENDPOINT);
  await page.locator('[data-edit="sync-token"]').fill('secret-token');
  await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('daizuke-gym');
    request.onsuccess = () => {
      const get = request.result.transaction('kv').objectStore('kv').get('sync');
      get.onsuccess = () => resolve(get.result?.token || '');
    };
  }))).toBe('secret-token');
}

test('an offline set stays pending until the sheet accepts it', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-12-21T05:00:00Z') });
  let failed = false;
  await page.route('https://script.google.com/**', async (route) => {
    if (failed) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'fail' }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, applied: 1 }) });
  });
  await page.goto('/');
  await saveSync(page);
  await context.setOffline(true);
  await page.getByTestId('nav-today').click();
  const pull = page.locator('[data-exercise-id="assisted-pull-up"]');
  await pull.locator('input[data-field="assistKg"]').first().fill('40');
  await pull.locator('input[data-field="reps"]').first().fill('8');
  await pull.locator('[data-action="confirm-set"]').first().click();
  await expect(pull.locator('.set.is-done')).toHaveCount(1);
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('sync-pending')).toHaveText('1 waiting');
  await page.getByTestId('sync-panel').scrollIntoViewIfNeeded();
  await page.getByTestId('sync-panel').screenshot({ path: 'test-results/artifacts/sync-settings.png' });

  await context.setOffline(false);
  await expect(page.getByTestId('sync-pending')).toHaveText('0 waiting');

  failed = true;
  await page.getByTestId('nav-today').click();
  await pull.locator('[data-action="confirm-set"]').first().click();
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('sync-now').click();
  await expect(page.getByTestId('sync-pending')).toHaveText('1 waiting');
  await expect(page.getByTestId('sync-error')).not.toHaveText('');
});

test('acknowledging an old upload does not delete a newer edit', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('nav-settings')).toBeVisible();
  const remaining = await page.evaluate(async () => {
    const db = await import('/js/db.js');
    await db.putFood({ id: 'repeat', name: 'First', kcal: 10, proteinG: 1 });
    const sent = (await db.outboxAll()).filter((x) => x.record.id === 'repeat');
    await db.putFood({ id: 'repeat', name: 'Corrected', kcal: 20, proteinG: 2 });
    await db.outboxDelete(sent.map((x) => x.seq));
    return (await db.outboxAll()).filter((x) => x.record.id === 'repeat').map((x) => x.record.name);
  });
  expect(remaining).toEqual(['Corrected']);
});
