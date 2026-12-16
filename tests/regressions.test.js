import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBackup } from '../js/backup.js';
import { restoreInto } from '../js/db.js';
import { weeklyExerciseStatus } from '../js/insights.js';
import { adherenceWarnings, plannedMuscleSets } from '../js/insights.js';
import { freezeFoodDay } from '../js/nutrition.js';
import { nutritionWeekSummary } from '../js/insights.js';
import { dailyTotals, kcalTarget, nutritionTargetOn } from '../js/nutrition.js';
import {
  applyVariantChoice,
  canConfirmSet,
  confirmedSets,
  defaultChartMetric,
  historyForExercise,
  nextOpenSet,
  openSessionIsStale,
  sessionCountsForWeek,
  sessionDurationMinutes,
} from '../js/rules.js';

const TARGETS = [{
  id: 'nut-seed',
  effectiveFrom: '2026-12-21',
  trainingKcal: 2300,
  restKcal: 2100,
  proteinG: 170,
  proteinOnTargetG: 160,
  fatMinG: 60,
  fatMaxG: 70,
  createdAt: '2026-12-21T00:00:00.000Z',
}];

function validBackup(extra = {}) {
  return {
    format: 'daizuke-gym-backup',
    formatVersion: 2,
    settings: { startDate: '2026-12-14', loadStepKg: 2.5, assistStepKg: 5, restSeconds: 90 },
    programmeVersions: [{ id: 'ver-seed', effectiveFrom: '2026-12-14' }],
    planAssignments: [],
    sessions: [{
      id: 's1',
      date: '2026-12-14',
      exercises: [{
        exerciseId: 'db-bench-press',
        sets: [{ setNo: 1, reps: 8, loadKg: 20, confirmed: true }],
      }],
    }],
    body: [{ date: '2026-12-14', bodyWeightKg: 100 }],
    foods: [],
    foodEntries: [],
    days: [],
    nutritionVersions: TARGETS,
    ...extra,
  };
}

test('a backup with a set missing its session id is rejected in Thai and does not wipe stored records', () => {
  const bad = validBackup({
    sessions: [{
      date: '2026-12-14',
      exercises: [{
        exerciseId: 'push-up',
        sets: [{ setNo: 1, reps: 8, sessionId: '' }],
      }],
    }],
  });
  assert.throws(() => parseBackup(JSON.stringify(bad)), (error) => {
    assert.match(error.message, /ไม่ได้นำเข้า|ข้อมูลเดิมยังอยู่/);
    assert.match(error.message, /เซต|เซสชัน/);
    return true;
  });

  const memory = {
    sessions: [{ id: 'keep', date: '2026-12-14', exercises: [] }],
    body: [{ date: '2026-12-14', bodyWeightKg: 100 }],
    foodEntries: [{ id: 'meal-1', date: '2026-12-22', meal: 1, kcal: 200, proteinG: 10 }],
    foods: [],
    days: [],
  };
  assert.throws(() => restoreInto(memory, {
    settings: bad.settings,
    versions: bad.programmeVersions,
    assignments: [],
    sessions: bad.sessions,
    body: [],
    foods: [],
    foodEntries: [],
    days: [],
    nutritionVersions: TARGETS,
  }));
  assert.equal(memory.sessions.length, 1);
  assert.equal(memory.sessions[0].id, 'keep');
  assert.equal(memory.body.length, 1);
  assert.equal(memory.foodEntries.length, 1);
});

test('a past week stays progressed after a later regression', () => {
  const sessions = [
    { id: 'a', date: '2026-12-14', exercises: [{ exerciseId: 'db-bench-press', name: 'DB Bench Press', tracking: 'load', sets: [{ loadKg: 20, reps: 8, confirmed: true }] }] },
    { id: 'b', date: '2026-12-17', exercises: [{ exerciseId: 'db-bench-press', name: 'DB Bench Press', tracking: 'load', sets: [{ loadKg: 22.5, reps: 6, confirmed: true }] }] },
    { id: 'c', date: '2026-12-28', exercises: [{ exerciseId: 'db-bench-press', name: 'DB Bench Press', tracking: 'load', sets: [{ loadKg: 15, reps: 5, confirmed: true }] }] },
  ];
  const week = weeklyExerciseStatus(sessions, '2026-12-14', '2026-12-20', []);
  assert.deepEqual(week.progressed, ['DB Bench Press']);
  assert.deepEqual(week.regressed, []);
  const later = weeklyExerciseStatus(sessions, '2026-12-28', '2027-01-03', []);
  assert.deepEqual(later.regressed, ['DB Bench Press']);
});

test('a logged food day keeps its day type and targets after the plan changes', () => {
  const upper = { sessions: [{ weekday: 1 }, { weekday: 2 }, { weekday: 4 }, { weekday: 5 }] };
  const full = { sessions: [{ weekday: 1 }, { weekday: 3 }, { weekday: 5 }] };
  const frozen = freezeFoodDay('2026-12-22', upper, TARGETS, []);
  assert.equal(frozen.dayType, 'training');
  assert.equal(frozen.kcalTarget, 2300);
  assert.equal(frozen.frozen, true);
  const summary = nutritionWeekSummary(
    [{ date: '2026-12-22', meal: 1, kcal: 400, proteinG: 30 }],
    [frozen],
    full,
    TARGETS,
    '2026-12-21',
    '2026-12-27',
    (date, plan, days) => {
      const saved = (days || []).find((day) => day.date === date);
      return saved?.dayType || 'rest';
    },
    nutritionTargetOn,
    dailyTotals,
    kcalTarget,
  );
  assert.equal(summary.kcalTarget, 2300);
  const again = freezeFoodDay('2026-12-22', full, TARGETS, [frozen]);
  assert.equal(again.dayType, 'training');
  assert.equal(again.kcalTarget, 2300);
});

test('changing variant does not move sets that were already logged', () => {
  const session = {
    id: 'log-1',
    date: '2026-12-28',
    updatedAt: '2026-12-28T09:00:00.000Z',
    exercises: [{
      exerciseId: 'push-up',
      name: 'Push-up',
      tracking: 'reps',
      variantId: 'feet-elevated',
      variantName: 'Feet-elevated',
      variants: [
        { id: 'feet-elevated', name: 'Feet-elevated' },
        { id: '3-sec-eccentric', name: '3-sec eccentric' },
      ],
      repsMin: 8,
      repsMax: 15,
      setsPrescribed: 2,
      setsProgramme: 2,
      sets: [
        { setNo: 1, reps: 12, confirmed: true },
        { setNo: 2, reps: 8, confirmed: false },
      ],
    }],
  };
  applyVariantChoice(session, 0, { id: '3-sec-eccentric', name: '3-sec eccentric' }, [], { loadStepKg: 2.5, assistStepKg: 5 }, { rampInWeeks: 2 });
  assert.equal(session.exercises[0].sets[0].variantId, 'feet-elevated');
  assert.equal(session.exercises[0].sets[0].reps, 12);
  assert.equal(session.exercises[0].sets[0].confirmed, true);
  assert.equal(session.exercises[0].variantId, '3-sec-eccentric');
  const feet = historyForExercise([session], 'push-up', 'feet-elevated');
  const eccentric = historyForExercise([session], 'push-up', '3-sec-eccentric');
  assert.equal(feet.length, 1);
  assert.equal(feet[0].sets[0].reps, 12);
  assert.equal(eccentric.length, 0);
});

test('a set with no reps or a non-numeric value cannot be confirmed or counted', () => {
  assert.equal(canConfirmSet({ reps: null }, 'load'), false);
  assert.equal(canConfirmSet({ reps: '' }, 'reps'), false);
  assert.equal(canConfirmSet({ reps: 'abc' }, 'load'), false);
  assert.equal(canConfirmSet({ seconds: null }, 'seconds'), false);
  assert.equal(canConfirmSet({ seconds: 20 }, 'seconds'), true);
  assert.equal(canConfirmSet({ reps: 8, loadKg: 20 }, 'load'), true);
  const counted = confirmedSets([
    { confirmed: true, reps: 8 },
    { confirmed: true, reps: null },
    { confirmed: true, reps: 'nope' },
    { confirmed: true, seconds: 15 },
  ]);
  assert.equal(counted.length, 2);
});

test('an open session from yesterday is stale after midnight', () => {
  assert.equal(openSessionIsStale({ date: '2026-12-14' }, '2026-12-15'), true);
  assert.equal(openSessionIsStale({ date: '2026-12-15' }, '2026-12-15'), false);
  assert.equal(openSessionIsStale(null, '2026-12-15'), false);
});

test('bodyweight and timed exercises default their chart to reps or seconds', () => {
  assert.equal(defaultChartMetric('reps'), 'reps');
  assert.equal(defaultChartMetric('seconds'), 'reps');
  assert.equal(defaultChartMetric('load'), 'load');
  assert.equal(defaultChartMetric('assist'), 'load');
});

test('muscle warnings follow the planned sets, not the global 8-20 band', () => {
  const plan = {
    sessions: [
      { slots: [{ exerciseId: 'hammer-curl', sets: 2 }] },
      { slots: [{ exerciseId: 'db-bench-press', sets: 3 }] },
    ],
  };
  const library = [
    { id: 'hammer-curl', primaryMuscle: 'biceps' },
    { id: 'db-bench-press', primaryMuscle: 'chest', secondaryMuscle: 'triceps' },
  ];
  const planned = plannedMuscleSets(plan, library, 3, 2);
  assert.equal(planned.biceps, 2);
  assert.equal(planned.chest, 3);
  assert.equal(planned.triceps, 1.5);
  const logged = { biceps: 2, chest: 3, triceps: 1.5 };
  const warnings = adherenceWarnings(logged, planned);
  assert.deepEqual(warnings.under, []);
  const short = adherenceWarnings({ biceps: 1, chest: 3, triceps: 1.5 }, planned);
  assert.equal(short.under.some((item) => item.id === 'biceps'), true);
  assert.equal(adherenceWarnings({}, planned).warn, false);
});

test('a session counts for the week only when finished or at least half the sets are logged', () => {
  const partial = {
    startedAt: '2026-12-28T09:00:00.000Z',
    exercises: [{ sets: [
      { confirmed: true, reps: 8 },
      { confirmed: false },
      { confirmed: false },
      { confirmed: false },
    ] }],
  };
  assert.equal(sessionCountsForWeek(partial), false);
  assert.equal(sessionCountsForWeek({ ...partial, finished: true, finishedAt: '2026-12-28T09:40:00.000Z' }), true);
  assert.equal(sessionDurationMinutes({ ...partial, finished: true, finishedAt: '2026-12-28T09:40:00.000Z' }), 40);
  const half = {
    exercises: [{ sets: [
      { confirmed: true, reps: 8 },
      { confirmed: true, reps: 8 },
      { confirmed: false },
      { confirmed: false },
    ] }],
  };
  assert.equal(sessionCountsForWeek(half), true);
});

test('the next unlogged set comes after the one just saved', () => {
  const exercises = [
    { slotId: 'a', sets: [{ setNo: 1, confirmed: true, reps: 8 }, { setNo: 2, confirmed: false }] },
    { slotId: 'b', sets: [{ setNo: 1, confirmed: false }] },
  ];
  const next = nextOpenSet(exercises, { slotId: 'a', setNo: 1 });
  assert.equal(next.slotId, 'a');
  assert.equal(next.setNo, 2);
  const after = nextOpenSet(exercises, { slotId: 'a', setNo: 2 });
  assert.equal(after.slotId, 'b');
  assert.equal(after.setNo, 1);
});
