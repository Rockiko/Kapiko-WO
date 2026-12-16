import assert from 'node:assert/strict';
import test from 'node:test';
import { adherenceWarnings, averageBodyWeight, classifySeries, plannedMuscleSets, weeklyExerciseStatus } from '../js/insights.js';
import { loadUnit } from '../js/format.js';
import { applyProgrammeMigration, buildSessionDraft, loadStepFor, nextTarget } from '../js/rules.js';

function perf(sets, extra = {}) {
  return {
    sets: sets.map((set) => ({ confirmed: true, ...set })),
    repsMax: extra.repsMax,
    prescribedSets: extra.prescribedSets ?? sets.length,
  };
}

const defaults = { loadStepKg: 2.5, assistStepKg: 5 };

test('the bodyweight signal appears only after every set hits the top, and not in ramp weeks', () => {
  const push = {
    id: 'push-up',
    tracking: 'reps',
    sets: 2,
    repsMin: 8,
    repsMax: 15,
    progressionHints: ['ยกเท้าให้สูงขึ้น', 'ลงช้าลง 3 วินาที', 'ถือหรือใส่น้ำหนักเพิ่ม'],
  };
  const hit = perf([{ reps: 15 }, { reps: 15 }], { repsMax: 15, prescribedSets: 2 });
  const week3 = nextTarget({ exercise: push, history: [hit], week: 3, rampInWeeks: 2, defaults });
  assert.equal(week3.reason, 'add-difficulty');
  assert.deepEqual(week3.progressionHints, push.progressionHints);

  const ramp = nextTarget({ exercise: push, history: [hit], week: 2, rampInWeeks: 2, defaults });
  assert.equal(ramp.reason, 'ramp');
  assert.notEqual(ramp.reason, 'add-difficulty');

  const miss = nextTarget({
    exercise: push,
    history: [perf([{ reps: 15 }, { reps: 12 }], { repsMax: 15, prescribedSets: 2 })],
    week: 3,
    rampInWeeks: 2,
    defaults,
  });
  assert.notEqual(miss.reason, 'add-difficulty');
});

test('Active Hang stores a +5 second target only after the current ceiling is completed', () => {
  const hang = {
    id: 'active-hang',
    tracking: 'seconds',
    sets: 2,
    repsMin: 20,
    repsMax: 30,
    timeStepSeconds: 5,
  };
  const hit = perf([{ seconds: 30 }, { seconds: 30 }], { repsMax: 30, prescribedSets: 2 });
  const early = nextTarget({ exercise: hang, history: [hit], week: 2, rampInWeeks: 2, defaults });
  assert.equal(early.advance, undefined);
  const next = nextTarget({ exercise: hang, history: [hit], week: 3, rampInWeeks: 2, defaults });
  assert.equal(next.nextSeconds, 35);
  assert.deepEqual(next.advance, { exerciseId: 'active-hang', repsMin: 25, repsMax: 35 });
  assert.deepEqual(next.prefill.map((row) => row.seconds), [35, 35]);

  const again = nextTarget({
    exercise: { ...hang, repsMin: 25, repsMax: 35 },
    history: [hit],
    week: 3,
    rampInWeeks: 2,
    defaults,
  });
  assert.equal(again.advance, null);
  assert.equal(again.nextSeconds, 35);

  const version = { exerciseLibrary: [hang], timedTargets: {}, rampInWeeks: 2, rampNote: '' };
  const draft = buildSessionDraft({
    id: 'log-1',
    date: '2026-12-28',
    plan: { id: 'p', name: 'แผน', timeShortCutOrder: [] },
    version,
    sessionDef: { id: 'upper-a', name: 'Upper A', dayName: 'Mon', slots: [{ id: 'hang', exerciseId: 'active-hang', sets: 2, repsMin: 20, repsMax: 30 }] },
    week: 3,
    settings: defaults,
    sessions: [{
      id: 'prev',
      date: '2026-12-21',
      updatedAt: '2026-12-21T00:00:00.000Z',
      exercises: [{
        exerciseId: 'active-hang',
        tracking: 'seconds',
        repsMin: 20,
        repsMax: 30,
        setsPrescribed: 2,
        sets: [{ setNo: 1, seconds: 30, confirmed: true }, { setNo: 2, seconds: 30, confirmed: true }],
      }],
    }],
    updatedAt: '2026-12-28T00:00:00.000Z',
  });
  assert.equal(draft.exercises[0].repsMax, 35);
  assert.equal(draft.pendingTargets[0].repsMax, 35);
  assert.equal(draft.exercises[0].sets[0].seconds, 35);
});

test('dumbbell weight is labelled per side and the 2 kg step leaves a custom step alone', () => {
  assert.equal(loadUnit('dumbbell'), 'กก./ข้าง');
  assert.equal(loadUnit('barbell'), 'กก.');
  assert.equal(loadStepFor({ equipment: 'dumbbell', loadStepKg: null }, defaults), 2);
  assert.equal(loadStepFor({ equipment: 'barbell', loadStepKg: null }, defaults), 2.5);
  assert.equal(loadStepFor({ equipment: 'dumbbell', loadStepKg: 1 }, defaults), 1);

  const version = {
    exerciseLibrary: [
      { id: 'db-ohp', loadStepKg: null },
      { id: 'lateral-raise', loadStepKg: 1 },
      { id: 'db-bench-press', loadStepKg: 4 },
      { id: 'hack-back-squat' },
    ],
  };
  const seed = [
    { id: 'db-ohp', equipment: 'dumbbell', loadStepKg: 2 },
    { id: 'lateral-raise', equipment: 'dumbbell', loadStepKg: 1 },
    { id: 'db-bench-press', equipment: 'dumbbell', loadStepKg: 2 },
    { id: 'hack-back-squat', equipment: 'machine', secondaryMuscle: 'glutes' },
  ];
  assert.equal(applyProgrammeMigration(version, seed), true);
  assert.equal(version.exerciseLibrary[0].loadStepKg, 2);
  assert.equal(version.exerciseLibrary[0].equipment, 'dumbbell');
  assert.equal(version.exerciseLibrary[1].loadStepKg, 1);
  assert.equal(version.exerciseLibrary[2].loadStepKg, 4);
  assert.equal(version.exerciseLibrary[3].secondaryMuscle, 'glutes');
  assert.equal(applyProgrammeMigration(version, seed), false);
});

test('same load with rising reps is progressed, and ramp weeks are left out of the series', () => {
  assert.equal(classifySeries([
    { metric: 20, reps: 18 },
    { metric: 20, reps: 24 },
    { metric: 20, reps: 30 },
  ], 'load'), 'progressed');
  assert.equal(classifySeries([
    { metric: 40, reps: 18 },
    { metric: 40, reps: 24 },
  ], 'assist'), 'progressed');
  assert.equal(classifySeries([
    { metric: 20, reps: 18 },
    { metric: 20, reps: 18 },
    { metric: 20, reps: 18 },
  ], 'load'), 'stalled');

  const sessions = [
    {
      date: '2026-12-21',
      programmeWeek: 2,
      exercises: [{
        exerciseId: 'db-bench-press',
        name: 'DB Bench Press',
        tracking: 'load',
        sets: [{ loadKg: 20, reps: 10, confirmed: true }, { loadKg: 20, reps: 10, confirmed: true }],
      }],
    },
    {
      date: '2026-12-28',
      programmeWeek: 3,
      exercises: [{
        exerciseId: 'db-bench-press',
        name: 'DB Bench Press',
        tracking: 'load',
        sets: [{ loadKg: 20, reps: 10, confirmed: true }, { loadKg: 20, reps: 12, confirmed: true }],
      }],
    },
  ];
  const withRamp = weeklyExerciseStatus(sessions, '2026-12-28', '2027-01-03', []);
  assert.deepEqual(withRamp.progressed, []);
  assert.deepEqual(withRamp.stalled, []);
  const rampOnly = weeklyExerciseStatus(sessions, '2026-12-21', '2026-12-27', []);
  assert.deepEqual(rampOnly.progressed, []);
});

test('glutes count as half a set and are not warned without a planned target', () => {
  const library = [
    { id: 'rdl', primaryMuscle: 'hamstrings', secondaryMuscle: 'glutes' },
    { id: 'leg-press', primaryMuscle: 'quads', secondaryMuscle: 'glutes' },
  ];
  const plan = { sessions: [{ slots: [{ exerciseId: 'rdl', sets: 3 }, { exerciseId: 'leg-press', sets: 2 }] }] };
  const planned = plannedMuscleSets(plan, library, 3, 2);
  assert.equal(planned.glutes, 2.5);
  const warned = adherenceWarnings({ glutes: 1, hamstrings: 3 }, planned);
  assert.equal(warned.under.some((item) => item.id === 'glutes'), true);
  const unplanned = adherenceWarnings({ glutes: 1, hamstrings: 3 }, { hamstrings: 3 });
  assert.equal(unplanned.under.some((item) => item.id === 'glutes'), false);
});

test('assisted e1RM can use a 7-day body-weight average', () => {
  assert.equal(averageBodyWeight([
    { date: '2026-12-22', bodyWeightKg: 100 },
    { date: '2026-12-28', bodyWeightKg: 102 },
  ], '2026-12-28'), 101);
  assert.equal(averageBodyWeight([
    { date: '2026-12-01', bodyWeightKg: 90 },
  ], '2026-12-28'), 90);
});
