import assert from 'node:assert/strict';
import test from 'node:test';
import { migrateBackup, parseBackup, serializeBackup } from '../js/backup.js';
import { BODY_COLUMNS, NUTRITION_COLUMNS, nutritionCsv } from '../js/csv.js';
import { ensureSchema } from '../js/db.js';
import { classifySeries, epley, muscleBalance, topSetPoint, weeklyExerciseStatus } from '../js/insights.js';
import {
  carbRemainder,
  dayTypeFor,
  defaultDayType,
  nutritionTargetOn,
  productFromOff,
  proteinStatus,
} from '../js/nutrition.js';
import { hardSetsByMuscle } from '../js/rules.js';

const TARGETS = [{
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
}];

test('nutrition targets start on 21 Dec and a later version replaces them', () => {
  assert.equal(nutritionTargetOn(TARGETS, '2026-12-20'), null);
  assert.equal(nutritionTargetOn(TARGETS, '2026-12-21').trainingKcal, 2300);
  const next = TARGETS.concat([{
    id: 'nut-2',
    effectiveFrom: '2027-01-04',
    trainingKcal: 2400,
    restKcal: 2200,
    proteinG: 180,
    proteinOnTargetG: 170,
    fatMinG: 60,
    fatMaxG: 70,
    createdAt: '2027-01-01T00:00:00.000Z',
  }]);
  assert.equal(nutritionTargetOn(next, '2027-01-03').trainingKcal, 2300);
  assert.equal(nutritionTargetOn(next, '2027-01-04').trainingKcal, 2400);
  const sameDay = next.concat([{
    ...next[1],
    id: 'nut-2b',
    trainingKcal: 2500,
    createdAt: '2027-01-02T00:00:00.000Z',
  }]);
  assert.equal(nutritionTargetOn(sameDay, '2027-01-04').id, 'nut-2b');
});

test('day type follows the active plan and a saved toggle wins', () => {
  const upper = { sessions: [{ weekday: 1 }, { weekday: 2 }, { weekday: 4 }, { weekday: 5 }] };
  const full = { sessions: [{ weekday: 1 }, { weekday: 3 }, { weekday: 5 }] };
  assert.equal(defaultDayType('2026-12-14', upper), 'training');
  assert.equal(defaultDayType('2026-12-16', upper), 'rest');
  assert.equal(defaultDayType('2026-12-16', full), 'training');
  assert.equal(defaultDayType('2026-12-15', full), 'rest');
  assert.equal(defaultDayType('2026-12-16', { sessions: [] }), 'rest');
  assert.equal(dayTypeFor('2026-12-14', upper, [{ date: '2026-12-14', dayType: 'rest' }]), 'rest');
});

test('protein counts as on target from 160 g', () => {
  const version = TARGETS[0];
  assert.equal(proteinStatus(159.9, version), 'low');
  assert.equal(proteinStatus(160, version), 'on-target');
  assert.equal(proteinStatus(170, version), 'on-target');
  assert.equal(carbRemainder(version, 'training'), 259);
  assert.equal(carbRemainder(version, 'rest'), 209);
});

test('Epley and assisted e1RM use body weight minus assistance', () => {
  assert.equal(epley(100, 5), 116.7);
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(0, 5), null);
  const assisted = topSetPoint(
    [{ assistKg: 40, reps: 10, confirmed: true }],
    'assist',
    100,
  );
  assert.equal(assisted.load, 40);
  assert.equal(assisted.lowerBetter, true);
  assert.equal(assisted.e1rm, 80);
  assert.equal(topSetPoint([{ assistKg: 40, reps: 10, confirmed: true }], 'assist', null).e1rm, null);
  const feet = topSetPoint([{ reps: 12, confirmed: true }], 'reps', 100);
  const eccentric = topSetPoint([{ reps: 8, confirmed: true }], 'reps', 100);
  assert.equal(feet.e1rm, null);
  assert.equal(feet.reps, 12);
  assert.notEqual(feet.reps, eccentric.reps);
});

test('a stalled exercise needs three exposures without improvement', () => {
  assert.equal(classifySeries([40, 40], 'assist'), 'same');
  assert.equal(classifySeries([40, 40, 40], 'assist'), 'stalled');
  assert.equal(classifySeries([40, 35], 'assist'), 'progressed');
  assert.equal(classifySeries([35, 40], 'assist'), 'regressed');
  assert.equal(classifySeries([20, 22.5], 'load'), 'progressed');
});

test('weekly status keeps push-up variants apart and muscle sets count a secondary as half', () => {
  const sessions = [
    {
      date: '2026-12-21',
      exercises: [{
        exerciseId: 'push-up',
        name: 'Push-up',
        variantId: 'feet-elevated',
        variantName: 'Feet-elevated',
        tracking: 'reps',
        sets: [{ reps: 12, confirmed: true }],
      }],
    },
    {
      date: '2026-12-28',
      exercises: [
        {
          exerciseId: 'push-up',
          name: 'Push-up',
          variantId: 'feet-elevated',
          variantName: 'Feet-elevated',
          tracking: 'reps',
          sets: [{ reps: 15, confirmed: true }],
        },
        {
          exerciseId: 'push-up',
          name: 'Push-up',
          variantId: '3-sec-eccentric',
          variantName: '3-sec eccentric',
          tracking: 'reps',
          sets: [{ reps: 8, confirmed: true }],
        },
        {
          exerciseId: 'db-bench-press',
          name: 'DB Bench Press',
          tracking: 'load',
          primaryMuscle: 'chest',
          secondaryMuscle: 'triceps',
          sets: [
            { loadKg: 20, reps: 8, confirmed: true },
            { loadKg: 20, reps: 8, confirmed: true },
          ],
        },
      ],
    },
  ];
  const status = weeklyExerciseStatus(sessions, '2026-12-28', '2027-01-03', []);
  assert.deepEqual(status.progressed, ['Push-up · Feet-elevated']);
  assert.equal(status.regressed.includes('Push-up · 3-sec eccentric'), false);
  const counts = hardSetsByMuscle(sessions, '2026-12-28', '2027-01-03');
  assert.equal(counts.chest, 2);
  assert.equal(counts.triceps, 1);
  assert.deepEqual(muscleBalance({}, { low: 8, high: 20 }).warn, false);
  assert.deepEqual(muscleBalance({ chest: 2 }, { low: 8, high: 20 }).under.map((item) => item.id), ['chest']);
  assert.equal(muscleBalance({ chest: 21 }, { low: 8, high: 20 }).over[0].id, 'chest');
});

test('nutrition CSV columns and an old backup still restore', () => {
  const csv = nutritionCsv([
    { date: '2026-12-22', meal: 1, kcal: 200, proteinG: 20, carbsG: null, fatG: 5, fibreG: null, estimated: true },
    { date: '2026-12-22', meal: 1, kcal: 100, proteinG: 10, estimated: false },
  ], [{ date: '2026-12-22', bodyWeightKg: 100 }], () => 'training');
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const lines = csv.slice(1).trim().split('\r\n');
  assert.equal(lines[0], NUTRITION_COLUMNS.join(','));
  assert.equal(lines[1], '2026-12-22,training,300,30,,5,,1,1,100');
  assert.equal(BODY_COLUMNS.join(','), 'date,body_weight_kg,waist_cm,chest_cm,arm_cm,thigh_cm');

  const old = parseBackup(JSON.stringify({
    format: 'daizuke-gym-backup',
    formatVersion: 1,
    settings: { startDate: '2026-12-14', loadStepKg: 2.5, assistStepKg: 5, restSeconds: 90 },
    programmeVersions: [{ id: 'ver-seed' }],
    planAssignments: [],
    sessions: [{ id: 's1', date: '2026-12-28', exercises: [] }],
    body: [{ date: '2026-12-14', bodyWeightKg: 100 }],
  }));
  assert.equal(old.sessions[0].id, 's1');
  assert.equal(old.body[0].bodyWeightKg, 100);
  assert.deepEqual(old.foods, []);
  assert.deepEqual(old.foodEntries, []);
  assert.equal(old.nutritionVersions[0].effectiveFrom, '2026-12-21');
  assert.equal(old.settings.muscleLow, 8);
  assert.equal(old.settings.loadStepKg, 2.5);

  const round = parseBackup(serializeBackup({
    settings: old.settings,
    versions: old.versions,
    assignments: [],
    sessions: old.sessions,
    body: old.body,
    foods: [{ id: 'f1', name: 'rice' }],
    foodEntries: [],
    days: [],
    nutritionVersions: old.nutritionVersions,
  }, '2026-12-22T00:00:00.000Z'));
  assert.equal(round.foods[0].name, 'rice');
  assert.equal(migrateBackup({ settings: { startDate: '2026-12-14', muscleLow: 10 }, programmeVersions: [], sessions: [], body: [] }).settings.muscleLow, 10);
});

test('schema migration adds food stores and leaves existing stores alone', () => {
  function fakeDb(existing) {
    const stores = new Set(existing);
    return {
      objectStoreNames: { contains: (name) => stores.has(name) },
      createObjectStore(name) {
        stores.add(name);
        return { createIndex() {} };
      },
      stores,
    };
  }
  const upgraded = fakeDb(['kv', 'sessions', 'body']);
  assert.deepEqual(ensureSchema(upgraded), ['foods', 'foodEntries', 'days', 'outbox']);
  assert.equal(upgraded.stores.has('sessions'), true);
  assert.equal(upgraded.stores.has('body'), true);
  assert.deepEqual(ensureSchema(fakeDb(['kv', 'sessions', 'body', 'foods', 'foodEntries', 'days', 'outbox'])), []);
});

test('Open Food Facts flags crustaceans and not fish', () => {
  const shrimp = productFromOff({
    product: {
      product_name: 'Shrimp noodles',
      nutriments: { 'energy-kcal_100g': 180, proteins_100g: 12, carbohydrates_100g: 20, fat_100g: 4 },
      allergens_tags: ['en:crustaceans', 'en:gluten'],
    },
  });
  assert.equal(shrimp.shellfish, true);
  assert.equal(shrimp.kcal, 180);
  assert.equal(shrimp.basis, '100g');
  const fish = productFromOff({
    product: {
      product_name: 'Fish sauce',
      nutriments: { 'energy-kcal_serving': 10, proteins_serving: 1 },
      allergens_tags: ['en:fish'],
    },
  });
  assert.equal(fish.shellfish, false);
  assert.equal(fish.basis, 'serving');
  assert.equal(productFromOff({}), null);
});
