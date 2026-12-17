import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseBackup, serializeBackup, summarizeBackup } from '../js/backup.js';
import { restoreInto, snapshotToPayload } from '../js/db.js';
import { nutritionTargetOn, validateNutritionVersion } from '../js/nutrition.js';
import {
  canConfirmSet,
  everyVisibleSetLogged,
  pickTodaySession,
  programmeNameProblems,
  reopenLoggedSet,
  resumeFinishedSession,
  sessionCountsForWeek,
  sessionHistoryStatus,
} from '../js/rules.js';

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

function backup(extra = {}) {
  return {
    format: 'daizuke-gym-backup',
    formatVersion: 2,
    exportedAt: '2026-12-20T08:00:00.000Z',
    settings: { startDate: '2026-12-14', loadStepKg: 2.5, assistStepKg: 5, restSeconds: 90 },
    programmeVersions: [{
      id: 'ver-seed',
      effectiveFrom: '2026-12-14',
      plans: [{ id: 'upper-lower-4', name: 'Upper/Lower', sessions: [{ id: 'upper-a', name: 'Upper A' }] }],
      exerciseLibrary: [{ id: 'push-up', name: 'Push-up' }],
    }],
    planAssignments: [],
    sessions: [],
    body: [],
    foods: [],
    foodEntries: [],
    days: [],
    nutritionVersions: NUTRITION,
    ...extra,
  };
}

test('undo snapshot restores the data from before an import', () => {
  const memory = {
    settings: { startDate: '2026-12-14', loadStepKg: 2.5 },
    versions: [{ id: 'ver-seed', plans: [{ id: 'upper-lower-4' }] }],
    assignments: [],
    nutritionVersions: NUTRITION,
    sessions: [{ id: 'keep', date: '2026-12-14', exercises: [] }],
    body: [{ date: '2026-12-14', bodyWeightKg: 100 }],
    foods: [{ id: 'rice', name: 'rice' }],
    foodEntries: [],
    days: [],
  };
  const incoming = parseBackup(JSON.stringify(backup({
    sessions: [{ id: 'imported', date: '2026-12-20', exercises: [] }],
    body: [{ date: '2026-12-20', bodyWeightKg: 90 }],
    foods: [{ id: 'egg', name: 'egg' }],
  })));
  restoreInto(memory, incoming, { recordUndo: true });
  assert.equal(memory.sessions[0].id, 'imported');
  assert.equal(memory.beforeRestore.sessions[0].id, 'keep');
  const undone = snapshotToPayload(memory.beforeRestore);
  restoreInto(memory, undone, { recordUndo: false });
  assert.equal(memory.sessions[0].id, 'keep');
  assert.equal(memory.foods[0].name, 'rice');
  assert.equal(memory.body[0].bodyWeightKg, 100);
});

test('import rejects negative numbers, fractional reps, bad versions, and dangling plans', () => {
  const negative = backup({
    sessions: [{
      id: 's1',
      date: '2026-12-14',
      exercises: [{
        exerciseId: 'push-up',
        sets: [{ setNo: 1, reps: -2, loadKg: -5, sessionId: 's1' }],
      }],
    }],
  });
  assert.throws(() => parseBackup(JSON.stringify(negative)), (error) => {
    assert.match(error.message, /reps/);
    assert.match(error.message, /cannot be negative/);
    assert.match(error.message, /loadKg/);
    return true;
  });

  const fraction = backup({
    sessions: [{
      id: 's1',
      date: '2026-12-14',
      exercises: [{
        exerciseId: 'push-up',
        sets: [{ setNo: 1, reps: 8.5, sessionId: 's1' }],
      }],
    }],
  });
  assert.throws(() => parseBackup(JSON.stringify(fraction)), (error) => {
    assert.match(error.message, /reps/);
    assert.match(error.message, /whole number/);
    return true;
  });

  assert.equal(canConfirmSet({ reps: 8.5 }, 'load'), false);
  assert.equal(canConfirmSet({ reps: -1 }, 'load'), false);
  assert.equal(canConfirmSet({ reps: 8 }, 'load'), true);

  const badVersion = backup();
  badVersion.formatVersion = 9;
  assert.throws(() => parseBackup(JSON.stringify(badVersion)), /not supported/);

  const notArray = backup();
  notArray.foods = 'nope';
  assert.throws(() => parseBackup(JSON.stringify(notArray)), /foods/);

  const dangling = backup({
    planAssignments: [{ id: 'a1', planId: 'missing-plan', weekStart: '2026-12-14' }],
  });
  assert.throws(() => parseBackup(JSON.stringify(dangling)), /plan/i);

  const dup = backup({
    sessions: [
      { id: 's1', date: '2026-12-14', exercises: [] },
      { id: 's1', date: '2026-12-15', exercises: [] },
    ],
  });
  assert.throws(() => parseBackup(JSON.stringify(dup)), /duplicated/);

  const badDate = backup({
    sessions: [{ id: 's1', date: '2026-02-31', exercises: [] }],
  });
  assert.throws(() => parseBackup(JSON.stringify(badDate)), /date/i);
});

test('nutrition targets are checked on save and a user edit beats the seed on the same date', () => {
  const bad = validateNutritionVersion({
    effectiveFrom: '2026-12-21',
    trainingKcal: -1,
    restKcal: 2100,
    proteinG: 170,
    proteinOnTargetG: 180,
    fatMinG: 70,
    fatMaxG: 60,
    fibreMinG: 25,
    fibreMaxG: 35,
  });
  assert.equal(bad.some((item) => item.includes('training calories') && item.includes('cannot be negative')), true);
  assert.equal(bad.some((item) => item.includes('protein minimum')), true);
  assert.equal(validateNutritionVersion(NUTRITION[0]).length, 0);

  const edited = {
    ...NUTRITION[0],
    id: 'nut-edit',
    trainingKcal: 2400,
    createdAt: NUTRITION[0].createdAt,
    source: 'edit',
  };
  assert.equal(nutritionTargetOn([NUTRITION[0], edited], '2026-12-22').trainingKcal, 2400);
  assert.equal(nutritionTargetOn([edited, NUTRITION[0]], '2026-12-22').id, 'nut-edit');
});

test('editing a finished session keeps it finished, and resume clears that flag', () => {
  const session = {
    finished: true,
    finishedAt: '2026-12-28T10:00:00.000Z',
    exercises: [{
      tracking: 'load',
      sets: [
        { setNo: 1, confirmed: true, reps: 8 },
        { setNo: 2, confirmed: true, reps: 8 },
      ],
    }],
  };
  reopenLoggedSet(session, session.exercises[0].sets[0]);
  assert.equal(session.exercises[0].sets[0].confirmed, false);
  assert.equal(session.finished, true);
  assert.equal(sessionCountsForWeek(session), true);
  assert.equal(sessionHistoryStatus(session), 'Finished');
  resumeFinishedSession(session);
  assert.equal(session.finished, false);
  assert.equal(sessionHistoryStatus(session), 'In progress');
  const legacy = {
    exercises: [{ sets: [{ confirmed: true, reps: 8 }, { confirmed: true, reps: 8 }, { confirmed: false }, { confirmed: false }] }],
  };
  assert.equal(sessionHistoryStatus(legacy), 'Finished');
  assert.equal(sessionHistoryStatus({
    exercises: [{ sets: [{ confirmed: true, reps: 8 }, { confirmed: false }, { confirmed: false }] }],
  }), 'In progress');
});

test('today keeps a logged session after the scheduled plan changes', () => {
  const upper = { id: 'log-upper', sessionId: 'upper-a', planName: 'Upper/Lower 4 days', updatedAt: '2026-12-28T09:00:00.000Z', exercises: [{ sets: [{ confirmed: true, reps: 8 }] }] };
  const emptyFull = { id: 'log-fb', sessionId: 'fb-1', planName: 'Full Body', updatedAt: '2026-12-28T09:05:00.000Z', exercises: [{ sets: [{ confirmed: false }] }] };
  const chosen = pickTodaySession([emptyFull, upper], 'fb-1');
  assert.equal(chosen.id, 'log-upper');
  assert.equal(chosen.planName, 'Upper/Lower 4 days');
});

test('a session finishes when every visible set is logged, and empty programme names are rejected', () => {
  const session = {
    timeShort: true,
    timeShortCutOrder: ['curl'],
    exercises: [
      { timeShortGroup: 'curl', tracking: 'load', sets: [{ confirmed: false, reps: 8 }] },
      { tracking: 'load', sets: [{ confirmed: true, reps: 8 }, { confirmed: true, reps: 8 }] },
    ],
  };
  assert.equal(everyVisibleSetLogged(session), true);
  session.exercises[1].sets[1].confirmed = false;
  assert.equal(everyVisibleSetLogged(session), false);
  const problems = programmeNameProblems(
    [{ name: 'Plan', sessions: [{ name: '  ' }, { name: 'Upper A' }] }],
    [{ name: '' }, { name: 'Push-up' }],
  );
  assert.equal(problems.length, 2);
  assert.match(problems.join('\n'), /Session/);
  assert.match(problems.join('\n'), /Exercise/);
});

test('JSON export records exported_at and a preview summarises the file', () => {
  const text = serializeBackup({
    settings: { startDate: '2026-12-14' },
    versions: [],
    assignments: [],
    sessions: [{ id: 's1', date: '2026-12-14', exercises: [] }],
    body: [{ date: '2026-12-14' }],
    foods: [],
    foodEntries: [{ id: 'e1', date: '2026-12-22' }, { id: 'e2', date: '2026-12-22' }],
    days: [],
    nutritionVersions: [],
  }, '2026-12-28T01:02:03.000Z');
  const raw = JSON.parse(text);
  assert.equal(raw.exported_at, '2026-12-28T01:02:03.000Z');
  assert.equal(raw.exportedAt, raw.exported_at);
  const summary = summarizeBackup(parseBackup(text));
  assert.deepEqual(summary, {
    sessions: 1,
    bodyDays: 1,
    foodEntries: 2,
    exportedAt: '2026-12-28T01:02:03.000Z',
  });
});

test('the service worker only drops this app’s caches and still returns a response if caching fails', () => {
  const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(source, /const CACHE = 'daizuke-gym-v\d+'/);
  assert.match(source, /script\.google\.com/);
  assert.match(source, /startsWith\('daizuke-gym-'\)/);
  assert.match(source, /cache\.put/);
  assert.match(source, /catch/);
});

test('layout keeps the notch and home bar clear', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(css, /safe-area-inset-top/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /orientation:\s*landscape/);
});
