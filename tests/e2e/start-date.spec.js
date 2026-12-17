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
  await expect(page).toHaveURL(/#\/today$/);
  await expect(page.getByTestId('programme-pre-start')).toContainText('Programme starts on 21 Dec 2026');
  await page.reload();
  await page.getByTestId('nav-settings').click();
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


test('starting on Friday immediately opens Upper A and leaves same-day history intact', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-17T19:30:00Z') });
  await page.goto('/');
  await expect(page.getByTestId('session-name')).toHaveText('Lower B');
  const priorSession = {
    id: 'old-friday-workout', date: '2026-12-18', sessionId: 'lower-b',
    sessionName: 'Old Friday workout', finished: true,
    exercises: [{ exerciseId: 'fixture-lift', sets: [{ setNo: 1, confirmed: true, loadKg: 15, reps: 10 }] }],
  };
  await page.evaluate(async (log) => (await import('/js/db.js')).putSession(log), priorSession);
  await page.reload();
  await expect(page.getByTestId('session-name')).toHaveText('Old Friday workout');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('button', { name: 'Change start date' }).click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.locator('[data-edit="setting-start-draft"]')).toHaveValue('2026-12-18');
  await page.getByRole('button', { name: 'Save start date' }).click();
  await expect(page).toHaveURL(/#\/today$/);
  await expect(page.getByTestId('week-label')).toHaveText('Week 1');
  await expect(page.getByTestId('session-name')).toHaveText('Upper A');
  await expect(page.getByTestId('set-progress')).toContainText('Logged 0/');
  await page.reload();
  await expect(page.getByTestId('session-name')).toHaveText('Upper A');
  await page.getByTestId('nav-history').click();
  await expect(page.getByText('Old Friday workout', { exact: true })).toBeVisible();
  expect(await page.evaluate(async () => (await (await import('/js/db.js')).allSessions()).find((x) => x.id === 'old-friday-workout'))).toEqual(priorSession);
  await page.getByTestId('nav-today').click();
  await page.clock.setFixedTime(new Date('2026-12-19T03:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('session-name')).toHaveText('Lower A');
  await page.clock.setFixedTime(new Date('2026-12-20T03:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('rest-day')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-21T03:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('session-name')).toHaveText('Upper B');
});

test('plan editor button labels fit inside their tap targets at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/#/programme');
  for (const label of ['Add session', 'Add plan', 'Up', 'Down', 'Delete session']) {
    const button = page.getByRole('button', { name: label, exact: true }).filter({ hasText: label });
    await expect(button).toBeVisible();
    expect(await button.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const content = range.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      return content.left >= bounds.left && content.right <= bounds.right
        && content.top >= bounds.top && content.bottom <= bounds.bottom && bounds.height >= 48;
    })).toBe(true);
  }
});
