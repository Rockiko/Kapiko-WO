import { expect, test } from '@playwright/test';

async function logLoad(card, field, pairs) {
  const loads = card.locator(`input[data-field="${field}"]`);
  const reps = card.locator('input[data-field="reps"]');
  for (let i = 0; i < pairs.length; i += 1) {
    await loads.nth(i).fill(String(pairs[i][0]));
    await reps.nth(i).fill(String(pairs[i][1]));
  }
  for (let i = 0; i < pairs.length; i += 1) {
    await card.locator('[data-action="confirm-set"]').first().click();
    await expect(card.locator('.set.is-done')).toHaveCount(i + 1);
  }
}

test('mobile logging flow, progression, weekly count, and offline reload', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-12-21T05:00:00Z') });
  await page.goto('/');
  await expect(page.getByTestId('install-banner')).toContainText('home screen');
  await expect(page.getByTestId('backup-reminder')).toBeVisible();
  await expect(page.getByTestId('week-label')).toHaveText('Week 2');
  await expect(page.getByTestId('ramp-note')).toContainText('stop every set with 2-3 reps in reserve');
  await expect(page.getByTestId('session-name')).toHaveText('Upper A');

  const pull = page.locator('[data-exercise-id="assisted-pull-up"]');
  await expect(pull).toContainText('2 × 6–10');
  await logLoad(pull, 'assistKg', [[40, 10], [40, 10]]);

  const bench = page.locator('[data-exercise-id="db-bench-press"]');
  await bench.scrollIntoViewIfNeeded();
  await expect(bench).toContainText('2 × 6–10');
  await logLoad(bench, 'loadKg', [[20, 8], [20, 8]]);

  await page.clock.setSystemTime(new Date('2026-12-28T05:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('week-label')).toHaveText('Week 3');
  await expect(page.getByTestId('ramp-note')).toHaveCount(0);
  await expect(page.getByTestId('session-name')).toHaveText('Upper A');

  const next = page.locator('[data-exercise-id="assisted-pull-up"]');
  await expect(next).toContainText('3 × 6–10');
  await expect(next.getByTestId('target-line')).toContainText('35');
  await expect(next.getByTestId('last-time')).toContainText('40');
  await expect(next.locator('input[data-field="assistKg"]').first()).toHaveValue('35');
  await expect(next.locator('input[data-field="reps"]').first()).toHaveValue('6');
  await page.locator('.main').evaluate((el) => { el.scrollTop = 0; });
  await page.screenshot({ path: 'test-results/artifacts/today.png' });

  await next.locator('[data-action="confirm-set"]').first().click();
  await expect(page.getByTestId('rest-timer')).toBeVisible();
  await expect(next.locator('.set.is-done').first()).toContainText('35');
  await next.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: 'test-results/artifacts/filled_exercise_card.png' });
  await page.getByTestId('finish-workout').click();
  await expect(page.getByTestId('finish-summary')).toContainText('sets');
  await page.getByTestId('finish-summary').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/artifacts/finish_summary.png' });

  await next.getByRole('link', { name: 'Assisted Pull-up' }).click();
  await expect(page.locator('h1')).toHaveText('Assisted Pull-up');
  await expect(page.getByTestId('exercise-chart')).toBeVisible();
  await page.screenshot({ path: 'test-results/artifacts/exercise_chart.png' });

  await page.getByTestId('nav-body').click();
  await page.locator('[data-edit="body-date"]').fill('2026-12-21');
  await page.locator('[data-edit="body-weight"]').fill('101.2');
  await page.locator('[data-edit="body-weight"]').blur();
  await page.locator('[data-edit="body-waist"]').fill('95');
  await page.locator('[data-edit="body-waist"]').blur();
  await expect(page.locator('p.waist')).toContainText('95');
  await page.locator('[data-edit="body-date"]').fill('2026-12-28');
  await page.locator('[data-edit="body-weight"]').fill('100');
  await page.locator('[data-edit="body-weight"]').blur();
  await expect(page.getByTestId('weight-average')).toContainText('100');
  await expect(page.getByTestId('screen-body')).toContainText('95');
  await page.locator('p.waist').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: 'test-results/artifacts/body.png' });
  await page.getByTestId('body-chart').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: 'test-results/artifacts/body_chart.png' });

  await page.getByTestId('nav-week').click();
  await expect(page.getByTestId('planned-count')).toHaveText('1/4');
  await expect(page.getByTestId('weekly')).toContainText('Upper/Lower 4 days');
  await page.locator('.main').evaluate((el) => { el.scrollTop = 0; });
  await page.screenshot({ path: 'test-results/artifacts/week_insight.png' });

  await page.getByTestId('nav-today').click();
  await page.getByTestId('plan-name').click();
  const spare = page.locator('.switch-row', { hasText: 'Full Body 3 days (backup)' });
  await spare.getByRole('button', { name: 'This week' }).click();
  await expect(page.getByTestId('session-name')).toHaveText('Upper A');
  await expect(page.getByTestId('logged-plan')).toContainText('Upper/Lower');
  await page.getByTestId('nav-week').click();
  await expect(page.getByTestId('planned-count')).toHaveText('1/3');
  await page.getByTestId('nav-settings').click();
  await page.getByRole('link', { name: 'Edit programme' }).click();
  await expect(page.getByRole('heading', { name: 'Edit plan' })).toBeVisible();
  await expect(page.getByText('Full Body 3 days (backup)').first()).toBeVisible();
  await page.getByTestId('nav-week').click();

  await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    if (!ready.active) throw new Error('service worker inactive');
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('planned-count')).toHaveText('1/3');
});

test('food log, shellfish warning, and offline reload', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-12-22T05:00:00Z') });
  await page.goto('/');
  await page.getByTestId('nav-food').click();
  await expect(page.getByTestId('kcal-remaining')).toBeVisible();
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByRole('link', { name: 'Add food' }).click();
  await page.locator('[data-edit="food-name"]').fill('rice');
  await page.locator('[data-edit="food-kcal"]').fill('200');
  await page.locator('[data-edit="food-protein"]').fill('4');
  await page.getByRole('button', { name: 'Save food' }).click();
  await page.locator('[data-food-name="rice"]').getByRole('button', { name: '1×' }).click();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');
  await page.screenshot({ path: 'test-results/artifacts/food_log.png' });

  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByRole('link', { name: 'Add food' }).click();
  await page.locator('[data-edit="food-name"]').fill('tom yum');
  await page.locator('[data-edit="food-kcal"]').fill('180');
  await page.locator('[data-edit="food-protein"]').fill('15');
  await page.locator('[data-edit="food-shellfish"]').check();
  await page.getByRole('button', { name: 'Save food' }).click();
  await page.locator('[data-food-name="tom yum"]').getByRole('button', { name: '1×' }).click();
  await expect(page.getByTestId('shellfish-warning')).toBeVisible();
  await page.getByRole('button', { name: 'Log it' }).click();
  await expect(page.getByTestId('day-kcal')).toHaveText('380');

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('rice')).toBeVisible();
  await page.getByRole('link', { name: 'Scan barcode' }).click();
  await expect(page.getByTestId('barcode-offline')).toBeVisible();
});

test('a corrupted backup does not wipe existing food after reload', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T05:00:00Z') });
  await page.goto('/');
  await page.getByTestId('nav-food').click();
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByRole('link', { name: 'Add food' }).click();
  await page.locator('[data-edit="food-name"]').fill('rice');
  await page.locator('[data-edit="food-kcal"]').fill('200');
  await page.locator('[data-edit="food-protein"]').fill('4');
  await page.getByRole('button', { name: 'Save food' }).click();
  await page.locator('[data-food-name="rice"]').getByRole('button', { name: '1×' }).click();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');

  await page.getByTestId('nav-settings').click();
  const bad = {
    format: 'daizuke-gym-backup',
    formatVersion: 2,
    settings: { startDate: '2026-12-14' },
    programmeVersions: [{ id: 'ver-seed', effectiveFrom: '2026-12-14' }],
    sessions: [{
      date: '2026-12-14',
      exercises: [{ exerciseId: 'push-up', sets: [{ setNo: 1, reps: 8, sessionId: '' }] }],
    }],
    body: [],
  };
  const download = page.waitForEvent('download');
  await page.locator('#import-file').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(bad)),
  });
  await download;
  await expect(page.getByTestId('restore-error')).toContainText('still here');
  await page.screenshot({ path: 'test-results/artifacts/restore_error.png' });
  await page.reload();
  await page.getByTestId('nav-food').click();
  await expect(page.getByText('rice')).toBeVisible();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');
});

const NUTRITION = [{
  id: 'nut-seed',
  effectiveFrom: '2026-12-21',
  trainingKcal: 2300,
  restKcal: 2100,
  proteinG: 170,
  proteinOnTargetG: 160,
  fatMinG: 60,
  fatMaxG: 70,
  fibreMinG: 25,
  fibreMaxG: 35,
  createdAt: '2026-12-21T00:00:00.000Z',
  source: 'seed',
}];

function idbNames(page, store, field) {
  return page.evaluate(({ store, field }) => new Promise((resolve, reject) => {
    const req = indexedDB.open('daizuke-gym');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(store, 'readonly');
      const all = tx.objectStore(store).getAll();
      all.onerror = () => reject(all.error);
      all.onsuccess = () => resolve(all.result.map((row) => row[field]));
    };
  }), { store, field });
}

function fileOf(name, data) {
  return {
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  };
}

test('negative and fractional reps are rejected and the log stays', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T05:00:00Z') });
  await page.goto('/');
  await page.getByTestId('nav-food').click();
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByRole('link', { name: 'Add food' }).click();
  await page.locator('[data-edit="food-name"]').fill('rice');
  await page.locator('[data-edit="food-kcal"]').fill('200');
  await page.locator('[data-edit="food-protein"]').fill('4');
  await page.getByRole('button', { name: 'Save food' }).click();
  await page.locator('[data-food-name="rice"]').getByRole('button', { name: '1×' }).click();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');

  await page.getByTestId('nav-settings').click();
  const bad = {
    format: 'daizuke-gym-backup',
    formatVersion: 2,
    settings: { startDate: '2026-12-14', loadStepKg: 2.5, assistStepKg: 5, restSeconds: 90 },
    programmeVersions: [{ id: 'ver-seed', plans: [{ id: 'upper-lower-4', sessions: [] }] }],
    planAssignments: [],
    sessions: [{
      id: 's-bad',
      date: '2026-12-14',
      exercises: [{
        exerciseId: 'push-up',
        sets: [
          { setNo: 1, reps: -2, loadKg: -1, sessionId: 's-bad' },
          { setNo: 2, reps: 1.5, sessionId: 's-bad' },
        ],
      }],
    }],
    body: [],
    nutritionVersions: NUTRITION,
  };
  const download = page.waitForEvent('download');
  await page.locator('#import-file').setInputFiles(fileOf('bad-numbers.json', bad));
  await download;
  await expect(page.getByTestId('restore-error')).toContainText('reps');
  await expect(page.getByTestId('restore-preview')).toHaveCount(0);
  await page.reload();
  await page.getByTestId('nav-food').click();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');
});

test('restore preview then undo brings the previous log back after reload', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T05:00:00Z') });
  await page.goto('/');
  await page.getByTestId('nav-food').click();
  await page.getByRole('link', { name: 'My foods' }).click();
  await page.getByRole('link', { name: 'Add food' }).click();
  await page.locator('[data-edit="food-name"]').fill('rice');
  await page.locator('[data-edit="food-kcal"]').fill('200');
  await page.locator('[data-edit="food-protein"]').fill('4');
  await page.getByRole('button', { name: 'Save food' }).click();
  await page.locator('[data-food-name="rice"]').getByRole('button', { name: '1×' }).click();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');

  const incoming = {
    format: 'daizuke-gym-backup',
    formatVersion: 2,
    exportedAt: '2026-12-20T08:00:00.000Z',
    exported_at: '2026-12-20T08:00:00.000Z',
    settings: { startDate: '2026-12-14', loadStepKg: 2.5, assistStepKg: 5, restSeconds: 90 },
    programmeVersions: [{
      id: 'ver-import',
      effectiveFrom: '2026-12-14',
      plans: [{ id: 'plan-x', name: 'Imported plan', plannedSessions: 3, sessions: [] }],
      exerciseLibrary: [{ id: 'push-up', name: 'Push-up' }],
    }],
    planAssignments: [{ id: 'asg-x', planId: 'plan-x', weekStart: '2026-12-14', scope: 'forward' }],
    sessions: [{
      id: 'imp-1',
      date: '2026-12-20',
      sessionName: 'Import test',
      planName: 'Imported plan',
      finished: true,
      exercises: [{
        exerciseId: 'push-up',
        name: 'Push-up',
        sets: [{ setNo: 1, reps: 8, loadKg: 0, confirmed: true, sessionId: 'imp-1' }],
      }],
    }],
    body: [{ date: '2026-12-20', bodyWeightKg: 77 }],
    foods: [{ id: 'egg', name: 'boiled egg', kcal: 80, proteinG: 7 }],
    foodEntries: [{ id: 'meal-egg', date: '2026-12-22', meal: 1, foodId: 'egg', name: 'boiled egg', kcal: 80, proteinG: 7 }],
    days: [],
    nutritionVersions: NUTRITION,
  };
  await page.getByTestId('nav-settings').click();
  const download = page.waitForEvent('download');
  await page.locator('#import-file').setInputFiles(fileOf('incoming.json', incoming));
  await download;
  await expect(page.getByTestId('restore-preview')).toContainText('Sessions 1');
  await expect(page.getByTestId('restore-preview')).toContainText('Food entries 1');
  await expect(page.getByTestId('restore-preview')).toContainText('Dec');
  await expect(page.getByTestId('confirm-sheet')).toContainText('safe copy');
  await page.getByTestId('confirm-sheet').screenshot({ path: 'test-results/artifacts/restore_preview.png' });
  await page.getByTestId('confirm-sheet').getByRole('button', { name: 'Import' }).dispatchEvent('click');
  await expect.poll(() => idbNames(page, 'sessions', 'sessionName')).toEqual(['Import test']);
  await expect(page.getByTestId('restore-error')).toHaveCount(0);
  await page.reload();
  await page.getByTestId('nav-history').click();
  await expect(page.getByText('Import test')).toBeVisible();
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('undo-restore')).toBeEnabled();
  await page.getByTestId('undo-restore').dispatchEvent('click');
  await expect.poll(() => idbNames(page, 'foods', 'name')).toEqual(['rice']);
  await page.reload();
  await page.getByTestId('nav-food').click();
  await expect(page.getByText('rice')).toBeVisible();
  await expect(page.getByTestId('day-kcal')).toHaveText('200');
  await expect(page.getByText('boiled egg')).toHaveCount(0);
});

test('history marks finished sessions, and editing a set does not reopen one', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T05:00:00Z') });
  await page.goto('/');
  const pull = page.locator('[data-exercise-id="assisted-pull-up"]');
  await pull.locator('input[data-field="assistKg"]').first().fill('40');
  await pull.locator('input[data-field="reps"]').first().fill('8');
  await pull.locator('[data-action="confirm-set"]').first().click();
  await expect(pull.locator('.set.is-done')).toHaveCount(1);

  await page.clock.setSystemTime(new Date('2026-12-28T05:00:00Z'));
  await page.reload();
  const next = page.locator('[data-exercise-id="assisted-pull-up"]');
  await next.locator('[data-action="confirm-set"]').first().click();
  await page.getByTestId('finish-workout').click();
  await expect(page.getByTestId('finish-summary')).toBeVisible();
  await next.locator('[data-action="edit-set"]').first().click();
  await expect(page.getByTestId('finish-summary')).toBeVisible();
  await expect(page.getByTestId('resume-workout')).toBeVisible();

  await page.getByTestId('nav-history').click();
  const statuses = page.getByTestId('history-status');
  await expect(statuses).toHaveCount(2);
  await expect(statuses.nth(0)).toHaveText('Finished');
  await expect(statuses.nth(1)).toHaveText('In progress');
  await page.locator('.hist-list').screenshot({ path: 'test-results/artifacts/history_finished.png' });
});

test('a push-up card shows the difficulty signal after the top of every set', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T05:00:00Z') });
  await page.goto('/');
  const card = page.locator('[data-exercise-id="push-up"]');
  await card.scrollIntoViewIfNeeded();
  await card.getByRole('button', { name: 'Feet-elevated' }).click();
  const reps = card.locator('input[data-field="reps"]');
  await reps.nth(0).fill('15');
  await reps.nth(1).fill('15');
  await card.locator('[data-action="confirm-set"]').first().click();
  await card.locator('[data-action="confirm-set"]').first().click();
  await expect(card.locator('.set.is-done')).toHaveCount(2);
  await expect(card.getByTestId('bw-signal')).toHaveCount(0);

  await page.clock.setSystemTime(new Date('2026-12-28T05:00:00Z'));
  await page.reload();
  const next = page.locator('[data-exercise-id="push-up"]');
  await next.scrollIntoViewIfNeeded();
  await expect(next.getByTestId('bw-signal')).toContainText('All sets hit the top');
  await expect(next.getByTestId('bw-signal')).toContainText('Raise the feet');
  await next.screenshot({ path: 'test-results/artifacts/bw-progression.png' });
});

test('a failed body save shows an error and keeps the old value', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-22T05:00:00Z') });
  await page.goto('/');
  await page.getByTestId('nav-body').click();
  await page.locator('[data-edit="body-weight"]').fill('80');
  await page.locator('[data-edit="body-weight"]').blur();
  await expect(page.locator('[data-edit="body-weight"]')).toHaveValue('80');
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function patched(storeNames, mode) {
      const names = [].concat(storeNames);
      if (mode === 'readwrite' && names.includes('body') && names.includes('outbox') && names.length === 2) {
        throw new DOMException('disk full', 'UnknownError');
      }
      return original.apply(this, arguments);
    };
  });
  await page.locator('[data-edit="body-weight"]').fill('77');
  await page.locator('[data-edit="body-weight"]').blur();
  await expect(page.getByTestId('error-toast')).toContainText('Could not save body');
  await expect(page.locator('[data-edit="body-weight"]')).toHaveValue('80');
});
