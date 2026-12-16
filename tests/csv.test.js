import assert from 'node:assert/strict';
import test from 'node:test';
import { BODY_COLUMNS, TRAINING_COLUMNS, bodyCsv, trainingCsv } from '../js/csv.js';
import { parseBackup, serializeBackup } from '../js/backup.js';

test('training and body CSV columns, ISO dates, and a UTF-8 BOM', () => {
  const csv = trainingCsv([{
    date: '2026-12-28',
    programmeWeek: 3,
    dayName: 'Mon',
    sessionName: 'Upper A',
    planName: 'Upper/Lower 4 days',
    updatedAt: '2026-12-28T09:00:00.000Z',
    exercises: [
      {
        name: 'Assisted Pull-up',
        variantName: '',
        sets: [
          { setNo: 1, assistKg: 35, loadKg: null, reps: 6, seconds: null, confirmed: true, notes: '' },
          { setNo: 2, assistKg: 35, reps: 6, confirmed: false, notes: 'skip' },
        ],
      },
      {
        name: 'Push-up',
        variantName: 'Feet-elevated',
        sets: [
          { setNo: 1, reps: 12, confirmed: true, notes: 'solid' },
        ],
      },
      {
        name: 'Active Hang',
        variantName: '',
        sets: [
          { setNo: 1, seconds: 25, reps: null, confirmed: true, notes: '' },
        ],
      },
    ],
  }]);

  assert.equal(csv.charCodeAt(0), 0xfeff);
  const text = csv.slice(1).replace(/\r\n/g, '\n');
  const lines = text.trim().split('\n');
  assert.equal(lines[0], TRAINING_COLUMNS.join(','));
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^2026-12-28,3,Mon Upper A,Assisted Pull-up,,1,,35,6,,Upper\/Lower 4 days,,,,$/);
  assert.match(lines[2], /Push-up,Feet-elevated,1,,,12,,/);
  assert.match(lines[3], /Active Hang,,1,,,,25,/);
  assert.equal(text.includes('skip'), false);

  const body = bodyCsv([
    { date: '2026-12-28', bodyWeightKg: 100, waistCm: null },
    { date: '2026-12-27', bodyWeightKg: 100.4, waistCm: 95 },
  ]);
  assert.equal(body.charCodeAt(0), 0xfeff);
  const bodyLines = body.slice(1).trim().split('\r\n');
  assert.equal(bodyLines[0], BODY_COLUMNS.join(','));
  assert.equal(bodyLines[1], '2026-12-27,100.4,95,,,');
  assert.equal(bodyLines[2], '2026-12-28,100,,,,');
});

test('JSON backup round-trips programme versions and sessions', () => {
  const state = {
    settings: { startDate: '2026-12-14', loadStepKg: 2.5, assistStepKg: 5, restSeconds: 90, lastBackupAt: '2026-12-28T00:00:00.000Z' },
    versions: [{ id: 'ver-seed', effectiveFrom: '2026-12-14', plans: [{ id: 'upper-lower-4', name: 'Upper/Lower', sessions: [] }], exerciseLibrary: [] }],
    assignments: [{ id: 'asg-seed', weekStart: '2026-12-14', planId: 'upper-lower-4', scope: 'forward' }],
    sessions: [{ id: 's1', date: '2026-12-28', exercises: [] }],
    body: [{ date: '2026-12-28', bodyWeightKg: 100, waistCm: 95 }],
  };
  const parsed = parseBackup(serializeBackup(state, '2026-12-28T00:00:00.000Z'));
  assert.equal(parsed.versions[0].id, 'ver-seed');
  assert.equal(parsed.assignments[0].planId, 'upper-lower-4');
  assert.equal(parsed.sessions[0].id, 's1');
  assert.equal(parsed.body[0].waistCm, 95);
  assert.throws(() => parseBackup('{"format":"nope"}'));
});
