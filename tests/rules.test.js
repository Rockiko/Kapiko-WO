import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { programmeWeek, programmeWeekStart, weekdayMon1 } from '../js/dates.js';
import {
  RAMP_NOTE,
  applyTimeShort,
  applyVariantChoice,
  assignPlan,
  backupIsStale,
  buildSessionDraft,
  createSeedSettings,
  createSeedState,
  historyForExercise,
  isRampWeek,
  localizeStoredCopy,
  nextTarget,
  rampSetCount,
  resolveActivePlan,
  swapExercise,
  timeShortRemoved,
  versionEffectiveOn,
  workingSetCount,
} from '../js/rules.js';

const START = '2026-12-14';
const DEFAULTS = { loadStepKg: 2.5, assistStepKg: 5 };

function perf(sets, extra = {}) {
  return {
    sets: sets.map((set) => ({ confirmed: true, ...set })),
    repsMax: extra.repsMax ?? 10,
    prescribedSets: extra.prescribedSets ?? sets.length,
  };
}

function target(partial) {
  return nextTarget({
    history: [],
    week: 3,
    rampInWeeks: 2,
    defaults: DEFAULTS,
    ...partial,
  });
}

test('14 Dec 2026 is Monday and week numbers follow the start date', () => {
  assert.equal(weekdayMon1('2026-12-14'), 1);
  assert.equal(weekdayMon1('2026-12-13'), 7);
  assert.equal(programmeWeek('2026-12-13', START), 0);
  assert.equal(programmeWeek('2026-12-14', START), 1);
  assert.equal(programmeWeek('2026-12-20', START), 1);
  assert.equal(programmeWeek('2026-12-21', START), 2);
  assert.equal(programmeWeek('2026-12-27', START), 2);
  assert.equal(programmeWeek('2026-12-28', START), 3);
  assert.equal(programmeWeek('2027-01-03', START), 3);
  assert.equal(programmeWeek('2027-01-04', START), 4);
  assert.equal(programmeWeekStart('2026-12-28', START), '2026-12-28');
  assert.equal(programmeWeekStart('2026-12-13', START), '2026-12-07');
});

test('ramp-in reduces 4 to 3 and 3 to 2, and leaves 2 alone', () => {
  assert.equal(rampSetCount(4), 3);
  assert.equal(rampSetCount(3), 2);
  assert.equal(rampSetCount(2), 2);
  assert.equal(rampSetCount(1), 1);
  assert.equal(workingSetCount(4, 1), 3);
  assert.equal(workingSetCount(3, 2), 2);
  assert.equal(workingSetCount(2, 2), 2);
  assert.equal(workingSetCount(4, 3), 4);
  assert.equal(workingSetCount(3, 3), 3);
  assert.equal(isRampWeek(1), true);
  assert.equal(isRampWeek(2), true);
  assert.equal(isRampWeek(3), false);
  assert.equal(isRampWeek(0), false);
});

test('ramp weeks show the reserve note and do not progress the load', () => {
  const exercise = { tracking: 'load', sets: 4, repsMin: 6, repsMax: 10, loadStepKg: null };
  const history = [perf([
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 10 },
    { loadKg: 40, reps: 10 },
  ], { repsMax: 10, prescribedSets: 3 })];
  const week2 = target({ exercise, history, week: 2 });
  assert.equal(week2.setCount, 3);
  assert.equal(week2.ramp, true);
  assert.equal(week2.note, RAMP_NOTE);
  assert.equal(week2.progressed, false);
  assert.equal(week2.loadKg, 40);
  assert.equal(week2.prefill.length, 3);

  const week3 = target({ exercise, history, week: 3 });
  assert.equal(week3.setCount, 4);
  assert.equal(week3.progressed, true);
  assert.equal(week3.loadKg, 42.5);
  assert.equal(week3.note, '');
});

test('double progression adds the load step only when every working set hit the top', () => {
  const exercise = { tracking: 'load', sets: 3, repsMin: 6, repsMax: 10, loadStepKg: null };
  const hit = target({
    exercise,
    history: [perf([
      { loadKg: 20, reps: 10 },
      { loadKg: 20, reps: 10 },
      { loadKg: 20, reps: 10 },
    ])],
  });
  assert.equal(hit.reason, 'add-load');
  assert.equal(hit.loadKg, 22.5);
  assert.deepEqual(hit.prefill.map((row) => row.reps), [6, 6, 6]);
  assert.deepEqual(hit.prefill.map((row) => row.loadKg), [22.5, 22.5, 22.5]);

  const miss = target({
    exercise,
    history: [perf([
      { loadKg: 20, reps: 10 },
      { loadKg: 20, reps: 10 },
      { loadKg: 20, reps: 9 },
    ])],
  });
  assert.equal(miss.progressed, false);
  assert.equal(miss.reason, 'add-reps');
  assert.equal(miss.loadKg, 20);
  assert.equal(miss.prefill[2].reps, 9);

  const short = target({
    exercise,
    history: [perf([
      { loadKg: 20, reps: 10 },
      { loadKg: 20, reps: 10 },
    ], { prescribedSets: 3 })],
  });
  assert.equal(short.progressed, false);
  assert.equal(short.loadKg, 20);
});

test('per-exercise load step is used for lateral raise', () => {
  const exercise = { tracking: 'load', sets: 3, repsMin: 12, repsMax: 20, loadStepKg: 1 };
  const next = target({
    exercise,
    history: [perf([
      { loadKg: 8, reps: 20 },
      { loadKg: 8, reps: 20 },
      { loadKg: 8, reps: 20 },
    ], { repsMax: 20 })],
  });
  assert.equal(next.loadKg, 9);
  assert.equal(next.stepKg, 1);
});

test('assisted progression reduces assistance and never goes below zero', () => {
  const exercise = { tracking: 'assist', sets: 3, repsMin: 6, repsMax: 10, assistStepKg: null };
  const next = target({
    exercise,
    history: [perf([
      { assistKg: 40, reps: 10 },
      { assistKg: 40, reps: 10 },
    ], { prescribedSets: 2, repsMax: 10 })],
  });
  assert.equal(next.reason, 'reduce-assist');
  assert.equal(next.assistKg, 35);
  assert.equal(next.prefill[0].assistKg, 35);
  assert.equal(next.prefill[0].reps, 6);
  assert.equal(next.prefill[0].loadKg, null);

  const custom = target({
    exercise: { ...exercise, assistStepKg: 2.5 },
    history: [perf([{ assistKg: 40, reps: 10 }], { repsMax: 10 })],
  });
  assert.equal(custom.assistKg, 37.5);

  const floor = target({
    exercise,
    history: [perf([{ assistKg: 0, reps: 10 }], { repsMax: 10 })],
  });
  assert.equal(floor.progressed, false);
  assert.equal(floor.reason, 'assist-floor');
  assert.equal(floor.assistKg, 0);

  const held = target({
    exercise,
    history: [perf([
      { assistKg: 40, reps: 10 },
      { assistKg: 40, reps: 8 },
    ])],
  });
  assert.equal(held.progressed, false);
  assert.equal(held.assistKg, 40);
});

test('bodyweight and timed exercises do not invent a load', () => {
  const reps = target({
    exercise: { tracking: 'reps', sets: 2, repsMin: 8, repsMax: 15 },
    history: [perf([{ reps: 15 }, { reps: 15 }], { repsMax: 15 })],
  });
  assert.equal(reps.progressed, true);
  assert.equal(reps.reason, 'add-difficulty');
  assert.equal(reps.loadKg, null);

  const hang = target({
    exercise: { tracking: 'seconds', sets: 2, repsMin: 20, repsMax: 30 },
    history: [perf([{ seconds: 25 }, { seconds: 22 }], { repsMax: 30 })],
  });
  assert.equal(hang.reason, 'add-reps');
  assert.equal(hang.prefill[0].seconds, 25);
  assert.equal(hang.prefill[0].reps, null);
});

test('push-up and squat variants keep separate history, and a swap does not orphan it', () => {
  const sessions = [
    {
      id: 'log-1',
      date: '2026-12-28',
      updatedAt: '2026-12-28T09:00:00.000Z',
      exercises: [
        {
          exerciseId: 'push-up',
          name: 'Push-up',
          variantId: 'feet-elevated',
          variantName: 'Feet-elevated',
          repsMax: 15,
          setsPrescribed: 2,
          sets: [
            { reps: 15, confirmed: true },
            { reps: 15, confirmed: true },
          ],
        },
        {
          exerciseId: 'hack-back-squat',
          name: 'Hack/Back Squat',
          variantId: 'hack',
          variantName: 'Hack Squat',
          repsMax: 10,
          setsPrescribed: 4,
          sets: [
            { loadKg: 60, reps: 8, confirmed: true },
          ],
        },
      ],
    },
  ];

  assert.equal(historyForExercise(sessions, 'push-up', 'feet-elevated').length, 1);
  assert.equal(historyForExercise(sessions, 'push-up', '3-sec-eccentric').length, 0);
  assert.equal(historyForExercise(sessions, 'hack-back-squat', 'hack').length, 1);
  assert.equal(historyForExercise(sessions, 'hack-back-squat', 'back').length, 0);

  const feet = target({
    exercise: { tracking: 'reps', sets: 2, repsMin: 8, repsMax: 15 },
    history: historyForExercise(sessions, 'push-up', 'feet-elevated'),
  });
  const eccentric = target({
    exercise: { tracking: 'reps', sets: 2, repsMin: 8, repsMax: 15 },
    history: historyForExercise(sessions, 'push-up', '3-sec-eccentric'),
  });
  assert.equal(feet.reason, 'add-difficulty');
  assert.equal(eccentric.reason, 'first');

  let slot = { id: 'ua-pushup', exerciseId: 'push-up', sets: 2 };
  slot = swapExercise(slot, 'assisted-dip');
  assert.equal(slot.exerciseId, 'assisted-dip');
  assert.equal(slot.id, 'ua-pushup');
  assert.equal(historyForExercise(sessions, 'push-up', 'feet-elevated').length, 1);
  assert.equal(historyForExercise(sessions, 'assisted-dip', null).length, 0);

  sessions[0].exercises[0].name = 'Push-up (renamed)';
  assert.equal(historyForExercise(sessions, 'push-up', 'feet-elevated').length, 1);

  slot = swapExercise(slot, 'push-up');
  assert.equal(slot.exerciseId, 'push-up');
  assert.equal(historyForExercise(sessions, 'push-up', 'feet-elevated')[0].sets.length, 2);
});

test('time-short cut order removes hammer curl, then the shoulder pair, then DB OHP', () => {
  const seed = JSON.parse(readFileSync(new URL('../programme.json', import.meta.url), 'utf8'));
  const plan = seed.plans.find((item) => item.id === 'upper-lower-4');
  const upperB = plan.sessions.find((session) => session.id === 'upper-b');
  const upperA = plan.sessions.find((session) => session.id === 'upper-a');
  const removedB = timeShortRemoved(upperB.slots, plan.timeShortCutOrder).map((slot) => slot.exerciseId);
  assert.deepEqual(removedB, ['hammer-curl', 'lateral-raise', 'rear-delt-fly', 'db-ohp']);
  const keptB = applyTimeShort(upperB.slots, plan.timeShortCutOrder, true).map((slot) => slot.exerciseId);
  assert.deepEqual(keptB, [
    'assisted-dip',
    'assisted-pull-up',
    'chest-supported-row',
    'push-up',
    'oh-cable-triceps',
    'active-hang',
  ]);
  assert.deepEqual(
    timeShortRemoved(upperA.slots, plan.timeShortCutOrder).map((slot) => slot.exerciseId),
    ['lateral-raise', 'face-pull'],
  );
  assert.equal(applyTimeShort(upperB.slots, plan.timeShortCutOrder, false).length, upperB.slots.length);

  const partial = timeShortRemoved(upperB.slots, ['hammer-curl']).map((slot) => slot.exerciseId);
  assert.deepEqual(partial, ['hammer-curl']);
});

test('programme versions resolve by effective date and a later save on the same date wins', () => {
  const versions = [
    { id: 'v1', effectiveFrom: '2026-12-14', createdAt: '2026-12-01T00:00:00.000Z' },
    { id: 'v2', effectiveFrom: '2027-01-11', createdAt: '2027-01-01T00:00:00.000Z' },
  ];
  assert.equal(versionEffectiveOn(versions, '2026-12-01').id, 'v1');
  assert.equal(versionEffectiveOn(versions, '2026-12-14').id, 'v1');
  assert.equal(versionEffectiveOn(versions, '2027-01-10').id, 'v1');
  assert.equal(versionEffectiveOn(versions, '2027-01-11').id, 'v2');
  assert.equal(versionEffectiveOn(versions, '2027-02-01').id, 'v2');

  const sameDay = [
    ...versions,
    { id: 'v1b', effectiveFrom: '2026-12-14', createdAt: '2026-12-20T00:00:00.000Z' },
  ];
  assert.equal(versionEffectiveOn(sameDay, '2026-12-14').id, 'v1b');
  assert.equal(versionEffectiveOn(sameDay, '2026-12-13').id, 'v1');
  assert.equal(versionEffectiveOn(sameDay, '2027-01-10').id, 'v1b');
});

test('plan switch changes the planned session count for one week or from that week forward', () => {
  const plans = [
    { id: 'upper-lower-4', plannedSessions: 4, sessions: [] },
    { id: 'full-body-3', plannedSessions: 3, sessions: [] },
  ];
  let assignments = [{
    id: 'asg-1',
    weekStart: '2026-12-14',
    planId: 'upper-lower-4',
    scope: 'forward',
    createdAt: '2026-12-01T00:00:00.000Z',
  }];

  const planned = (iso) => resolveActivePlan(plans, assignments, iso, START).plannedSessions;
  assert.equal(planned('2026-12-14'), 4);
  assert.equal(planned('2026-12-21'), 4);
  assert.equal(planned('2026-12-13'), 4);

  assignments = assignPlan(assignments, {
    id: 'asg-week',
    weekStart: '2026-12-28',
    planId: 'full-body-3',
    scope: 'week',
    createdAt: '2026-12-20T00:00:00.000Z',
  });
  assert.equal(planned('2026-12-28'), 3);
  assert.equal(planned('2026-12-30'), 3);
  assert.equal(planned('2027-01-04'), 4);
  assert.equal(planned('2026-12-21'), 4);

  assignments = assignPlan(assignments, {
    id: 'asg-forward',
    weekStart: '2027-01-04',
    planId: 'full-body-3',
    scope: 'forward',
    createdAt: '2026-12-21T00:00:00.000Z',
  });
  assert.equal(planned('2027-01-04'), 3);
  assert.equal(planned('2027-01-11'), 3);
  assert.equal(planned('2026-12-28'), 3);
  assert.equal(planned('2026-12-21'), 4);

  assignments = assignPlan(assignments, {
    id: 'asg-week-2',
    weekStart: '2026-12-28',
    planId: 'upper-lower-4',
    scope: 'week',
    createdAt: '2026-12-22T00:00:00.000Z',
  });
  assert.equal(resolveActivePlan(plans, assignments, '2026-12-28', START).plan.id, 'upper-lower-4');
  assert.equal(planned('2026-12-28'), 4);
});

test('a rebuilt session picks up variant history and ignores the other variant', () => {
  const sessions = [
    {
      id: 'old-feet',
      date: '2026-12-21',
      updatedAt: '2026-12-21T09:00:00.000Z',
      exercises: [{
        exerciseId: 'push-up',
        variantId: 'feet-elevated',
        variantName: 'Feet-elevated',
        repsMax: 15,
        setsPrescribed: 2,
        sets: [
          { reps: 12, confirmed: true },
          { reps: 11, confirmed: true },
        ],
      }],
    },
    {
      id: 'old-ecc',
      date: '2026-12-21',
      updatedAt: '2026-12-21T10:00:00.000Z',
      exercises: [{
        exerciseId: 'push-up',
        variantId: '3-sec-eccentric',
        variantName: '3-sec eccentric',
        repsMax: 15,
        setsPrescribed: 2,
        sets: [
          { reps: 8, confirmed: true },
          { reps: 8, confirmed: true },
        ],
      }],
    },
  ];
  const version = {
    id: 'ver-seed',
    rampInWeeks: 2,
    rampNote: RAMP_NOTE,
    exerciseLibrary: [{
      id: 'push-up',
      name: 'Push-up',
      tracking: 'reps',
      primaryMuscle: 'chest',
      variants: [
        { id: 'feet-elevated', name: 'Feet-elevated' },
        { id: '3-sec-eccentric', name: '3-sec eccentric' },
      ],
    }],
  };
  const draft = buildSessionDraft({
    id: 'new',
    date: '2026-12-28',
    plan: { id: 'upper-lower-4', name: 'Upper/Lower 4 days' },
    version,
    sessionDef: {
      id: 'upper-a',
      name: 'Upper A',
      dayName: 'Mon',
      slots: [{ id: 'ua-pushup', exerciseId: 'push-up', sets: 2, repsMin: 8, repsMax: 15, superset: null, timeShortGroup: null }],
    },
    week: 3,
    settings: createSeedSettings({ startDate: START, defaults: DEFAULTS }),
    sessions,
    updatedAt: '2026-12-28T09:00:00.000Z',
  });
  assert.equal(draft.exercises[0].variantId, '3-sec-eccentric');
  assert.deepEqual(draft.exercises[0].sets.map((set) => set.reps), [8, 8]);

  applyVariantChoice(draft, 0, { id: 'feet-elevated', name: 'Feet-elevated' }, sessions, DEFAULTS, version);
  assert.equal(draft.exercises[0].variantId, 'feet-elevated');
  assert.deepEqual(draft.exercises[0].sets.map((set) => set.reps), [12, 11]);
  assert.equal(historyForExercise(sessions, 'push-up', 'feet-elevated').length, 1);
});

test('backup reminder is stale after more than 7 days and when there is no backup', () => {
  const now = new Date('2026-12-28T12:00:00.000Z');
  assert.equal(backupIsStale(null, now), true);
  assert.equal(backupIsStale('2026-12-21T12:00:00.000Z', now), false);
  assert.equal(backupIsStale('2026-12-21T11:59:59.000Z', now), true);
  assert.equal(backupIsStale('2026-12-22T12:00:00.000Z', now), false);
});

test('seed programme matches the coach prescription and includes the full-body backup', () => {
  const seed = JSON.parse(readFileSync(new URL('../programme.json', import.meta.url), 'utf8'));
  assert.equal(seed.startDate, START);
  assert.equal(seed.rampInWeeks, 2);
  assert.equal(seed.rampNote, RAMP_NOTE);
  const main = seed.plans.find((plan) => plan.id === 'upper-lower-4');
  const spare = seed.plans.find((plan) => plan.name === 'Full Body 3 days (backup)');
  assert.equal(main.plannedSessions, 4);
  assert.equal(spare.plannedSessions, 3);
  assert.equal(spare.sessions.length, 3);
  assert.deepEqual(main.timeShortCutOrder, ['hammer-curl', 'shoulder-pair', 'db-ohp']);

  const lib = new Map(seed.exerciseLibrary.map((exercise) => [exercise.id, exercise]));
  assert.equal(lib.get('lateral-raise').loadStepKg, 1);
  assert.equal(lib.get('assisted-pull-up').tracking, 'assist');
  assert.equal(lib.get('assisted-dip').tracking, 'assist');
  assert.equal(lib.get('active-hang').tracking, 'seconds');
  assert.equal(lib.get('dead-bug').tracking, 'reps');
  assert.equal(lib.get('hanging-knee-raise').tracking, 'reps');
  assert.deepEqual(lib.get('push-up').variants.map((variant) => variant.name), ['Feet-elevated', '3-sec eccentric']);
  assert.deepEqual(lib.get('hack-back-squat').variants.map((variant) => variant.name), ['Hack Squat', 'Back Squat']);

  const expectSlots = {
    'upper-a': [
      ['assisted-pull-up', 3, 6, 10],
      ['db-bench-press', 3, 6, 10],
      ['cable-row', 3, 8, 12],
      ['push-up', 2, 8, 15],
      ['assisted-dip', 2, 8, 12],
      ['lateral-raise', 3, 12, 20],
      ['face-pull', 2, 12, 20],
      ['active-hang', 2, 20, 30],
    ],
    'lower-a': [
      ['hack-back-squat', 4, 6, 10],
      ['rdl', 3, 8, 12],
      ['seated-leg-curl', 2, 10, 15],
      ['standing-calf-raise', 3, 12, 15],
      ['dead-bug', 2, 10, 10],
    ],
    'upper-b': [
      ['assisted-dip', 3, 6, 10],
      ['assisted-pull-up', 3, 6, 10],
      ['chest-supported-row', 3, 8, 12],
      ['push-up', 2, 8, 15],
      ['db-ohp', 2, 8, 12],
      ['lateral-raise', 3, 12, 20],
      ['rear-delt-fly', 2, 12, 20],
      ['hammer-curl', 2, 10, 15],
      ['oh-cable-triceps', 2, 10, 15],
      ['active-hang', 2, 20, 30],
    ],
    'lower-b': [
      ['leg-press', 4, 8, 12],
      ['supported-split-squat', 3, 8, 10],
      ['lying-leg-curl', 3, 10, 15],
      ['seated-calf-raise', 3, 12, 20],
      ['hanging-knee-raise', 2, 8, 15],
    ],
  };
  for (const [sessionId, rows] of Object.entries(expectSlots)) {
    const session = main.sessions.find((item) => item.id === sessionId);
    assert.deepEqual(
      session.slots.map((slot) => [slot.exerciseId, slot.sets, slot.repsMin, slot.repsMax]),
      rows,
    );
  }
  assert.equal(main.sessions.find((session) => session.id === 'lower-a').warmup, 'single-leg balance 2-3 min');
  assert.equal(main.sessions.find((session) => session.id === 'lower-b').warmup, 'single-leg balance 2-3 min');
  assert.deepEqual(main.sessions.map((session) => [session.dayName, session.weekday]), [
    ['Mon', 1],
    ['Tue', 2],
    ['Thu', 4],
    ['Fri', 5],
  ]);

  const seeded = createSeedState(seed, '2026-12-13T00:00:00.000Z');
  assert.equal(versionEffectiveOn(seeded.versions, '2026-12-28').id, 'ver-seed');
  assert.equal(resolveActivePlan(seeded.versions[0].plans, seeded.assignments, '2026-12-28', START).plannedSessions, 4);
});

test('full body backup reuses main-plan ids, ramps the same way, and never cuts pull-up dip push-up or row', () => {
  const seed = JSON.parse(readFileSync(new URL('../programme.json', import.meta.url), 'utf8'));
  const main = seed.plans.find((plan) => plan.id === 'upper-lower-4');
  const spare = seed.plans.find((plan) => plan.id === 'full-body-3');
  const mainIds = new Set(main.sessions.flatMap((session) => session.slots.map((slot) => slot.exerciseId)));
  const protectedIds = ['assisted-pull-up', 'assisted-dip', 'push-up', 'cable-row', 'chest-supported-row'];
  assert.deepEqual(spare.timeShortCutOrder, ['hammer-curl', 'shoulder-pair', 'db-ohp']);
  assert.deepEqual(spare.sessions.map((session) => [session.name, session.dayName, session.weekday]), [
    ['FB1', 'Mon', 1],
    ['FB2', 'Wed', 3],
    ['FB3', 'Fri', 5],
  ]);

  const expectSlots = {
    'fb-1': [
      ['assisted-pull-up', 3, 6, 10, null],
      ['db-bench-press', 3, 6, 10, null],
      ['hack-back-squat', 3, 6, 10, null],
      ['cable-row', 2, 8, 12, 'ss-fb1-row'],
      ['push-up', 2, 8, 15, 'ss-fb1-row'],
      ['seated-leg-curl', 2, 10, 15, 'ss-fb1-calf'],
      ['standing-calf-raise', 2, 12, 15, 'ss-fb1-calf'],
      ['lateral-raise', 2, 12, 20, null],
    ],
    'fb-2': [
      ['assisted-dip', 3, 6, 10, null],
      ['chest-supported-row', 3, 8, 12, null],
      ['rdl', 3, 8, 12, null],
      ['leg-press', 2, 8, 12, null],
      ['db-ohp', 2, 8, 12, 'ss-fb2-shoulder'],
      ['face-pull', 2, 12, 20, 'ss-fb2-shoulder'],
      ['dead-bug', 2, 10, 10, null],
    ],
    'fb-3': [
      ['assisted-pull-up', 3, 6, 10, null],
      ['assisted-dip', 2, 8, 12, 'ss-fb3-press'],
      ['push-up', 2, 8, 15, 'ss-fb3-press'],
      ['supported-split-squat', 3, 8, 10, null],
      ['lying-leg-curl', 2, 10, 15, 'ss-fb3-calf'],
      ['seated-calf-raise', 2, 12, 20, 'ss-fb3-calf'],
      ['lateral-raise', 2, 12, 20, 'ss-fb3-arm'],
      ['hammer-curl', 2, 10, 15, 'ss-fb3-arm'],
      ['hanging-knee-raise', 2, 8, 15, null],
    ],
  };
  for (const session of spare.sessions) {
    assert.equal(session.warmup, 'single-leg balance 2-3 min');
    assert.deepEqual(
      session.slots.map((slot) => [slot.exerciseId, slot.sets, slot.repsMin, slot.repsMax, slot.superset]),
      expectSlots[session.id],
    );
    for (const slot of session.slots) {
      assert.equal(mainIds.has(slot.exerciseId), true, slot.exerciseId);
      if (protectedIds.includes(slot.exerciseId)) assert.equal(slot.timeShortGroup, null);
    }
  }

  const fb1 = spare.sessions.find((session) => session.id === 'fb-1');
  const fb2 = spare.sessions.find((session) => session.id === 'fb-2');
  const fb3 = spare.sessions.find((session) => session.id === 'fb-3');
  assert.equal(fb1.slots.find((slot) => slot.exerciseId === 'lateral-raise').timeShortGroup, 'shoulder-pair');
  assert.equal(fb2.slots.find((slot) => slot.exerciseId === 'db-ohp').timeShortGroup, 'db-ohp');
  assert.equal(fb2.slots.find((slot) => slot.exerciseId === 'face-pull').timeShortGroup, 'shoulder-pair');
  assert.deepEqual(
    timeShortRemoved(fb3.slots, spare.timeShortCutOrder).map((slot) => slot.exerciseId),
    ['hammer-curl', 'lateral-raise'],
  );
  assert.deepEqual(
    timeShortRemoved(fb2.slots, spare.timeShortCutOrder).map((slot) => slot.exerciseId),
    ['face-pull', 'db-ohp'],
  );
  const kept = applyTimeShort(fb3.slots, spare.timeShortCutOrder, true).map((slot) => slot.exerciseId);
  for (const id of ['assisted-pull-up', 'assisted-dip', 'push-up']) {
    assert.equal(kept.includes(id), true);
  }
  assert.equal(kept.includes('hammer-curl'), false);

  const version = createSeedState(seed, '2026-12-13T00:00:00.000Z').versions[0];
  const settings = createSeedSettings(seed);
  const draft = (week) => buildSessionDraft({
    id: `fb-${week}`,
    date: week === 2 ? '2026-12-21' : '2026-12-28',
    plan: spare,
    version,
    sessionDef: fb1,
    week,
    settings,
    sessions: [],
    updatedAt: '2026-12-28T09:00:00.000Z',
  });
  const week2 = draft(2);
  const week3 = draft(3);
  const setsFor = (log, id) => log.exercises.find((exercise) => exercise.exerciseId === id).sets.length;
  assert.equal(setsFor(week2, 'assisted-pull-up'), 2);
  assert.equal(setsFor(week2, 'cable-row'), 2);
  assert.equal(setsFor(week3, 'assisted-pull-up'), 3);
  assert.equal(setsFor(week3, 'hack-back-squat'), 3);
  assert.equal(week2.exercises[0].exerciseId, 'assisted-pull-up');
  assert.equal(week2.warmup, 'single-leg balance 2-3 min');
});

test('unconfirmed sets are not history', () => {
  const sessions = [{
    id: 'draft',
    date: '2026-12-28',
    updatedAt: '2026-12-28T09:00:00.000Z',
    exercises: [{
      exerciseId: 'rdl',
      variantId: null,
      repsMax: 12,
      sets: [{ loadKg: 50, reps: 12, confirmed: false }],
    }],
  }];
  assert.equal(historyForExercise(sessions, 'rdl', null).length, 0);
});

test('stored Thai programme labels become English by id and stay English on a second pass', () => {
  const seed = JSON.parse(readFileSync(new URL('../programme.json', import.meta.url), 'utf8'));
  const programme = {
    versions: [{
      id: 'ver-seed',
      rampNote: 'เหลือแรงอีก 2-3 ครั้ง',
      plans: [{
        id: 'upper-lower-4',
        name: 'Upper/Lower 4 วัน',
        sessions: [{ id: 'upper-a', name: 'Upper A', dayName: 'จันทร์' }],
      }],
      exerciseLibrary: [{
        id: 'rdl',
        name: 'RDL',
        coachNote: '',
        variants: [],
      }, {
        id: 'dead-bug',
        name: 'Dead Bug',
        coachNote: 'จำนวนต่อข้าง',
        progressionHints: ['ลงช้าลง'],
        variants: [],
      }, {
        id: 'custom-curl',
        name: 'ม้วนแขนของฉัน',
        coachNote: 'โน้ตที่พิมพ์เอง',
      }],
    }],
  };
  const sessions = [{
    id: 'log-1',
    planId: 'upper-lower-4',
    planName: 'Upper/Lower 4 วัน',
    sessionId: 'upper-a',
    sessionName: 'Upper A',
    dayName: 'จันทร์',
    exercises: [{
      exerciseId: 'rdl',
      name: 'RDL',
      coachNote: 'จำนวนต่อข้าง',
      progressionHints: ['ลงช้าลง'],
      variantId: null,
      variantName: null,
      sets: [{ setNo: 1, notes: 'รู้สึกดี', variantId: null, variantName: null }],
    }, {
      exerciseId: 'custom-curl',
      name: 'ม้วนแขนของฉัน',
      sets: [{ setNo: 1, notes: 'ของฉัน' }],
    }],
  }];
  const first = localizeStoredCopy(programme, sessions, seed);
  assert.equal(first.changedProgramme, true);
  assert.equal(first.sessions.length, 1);
  assert.equal(programme.versions[0].plans[0].name, 'Upper/Lower 4 days');
  assert.equal(programme.versions[0].plans[0].sessions[0].dayName, 'Mon');
  assert.equal(programme.versions[0].rampNote, seed.rampNote);
  assert.equal(programme.versions[0].exerciseLibrary[0].name, 'Romanian Deadlift');
  assert.equal(programme.versions[0].exerciseLibrary[1].coachNote, 'Reps per side');
  assert.equal(programme.versions[0].exerciseLibrary[1].progressionHints[0], 'Lower more slowly');
  assert.equal(programme.versions[0].exerciseLibrary[2].name, 'ม้วนแขนของฉัน');
  assert.equal(sessions[0].planName, 'Upper/Lower 4 days');
  assert.equal(sessions[0].dayName, 'Mon');
  assert.equal(sessions[0].exercises[0].name, 'Romanian Deadlift');
  assert.equal(sessions[0].exercises[0].sets[0].notes, 'รู้สึกดี');
  assert.equal(sessions[0].exercises[1].name, 'ม้วนแขนของฉัน');
  assert.equal(sessions[0].exercises[1].sets[0].notes, 'ของฉัน');
  const second = localizeStoredCopy(programme, sessions, seed);
  assert.equal(second.changedProgramme, false);
  assert.equal(second.sessions.length, 0);
  assert.equal(sessions[0].exercises[0].sets[0].notes, 'รู้สึกดี');
});
