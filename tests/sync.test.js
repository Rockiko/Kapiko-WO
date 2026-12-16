import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { serializeBackup } from '../js/backup.js';
import {
  backoffMs,
  chunkItems,
  nextBatch,
  outboxItem,
  postSync,
  snapshotItems,
  withoutApplied,
} from '../js/sync.js';

const sheet = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
const context = {};
vm.createContext(context);
vm.runInContext(sheet, context);

function fakeBook() {
  const tables = {};
  function table(name, headers) {
    if (!tables[name]) tables[name] = { headers: headers.slice(), rows: [] };
    return tables[name];
  }
  return {
    tables,
    reset() {
      Object.values(tables).forEach((item) => { item.rows = []; });
    },
    upsert(name, headers, row) {
      const current = table(name, headers);
      const index = current.rows.findIndex((item) => String(item.id) === String(row.id));
      if (index >= 0) current.rows[index] = { ...row };
      else current.rows.push({ ...row });
    },
    remove(name, headers, id) {
      const current = table(name, headers);
      current.rows = current.rows.filter((row) => String(row.id) !== String(id));
    },
    replaceBy(name, headers, field, value, rows) {
      const current = table(name, headers);
      current.rows = current.rows.filter((row) => String(row[field]) !== String(value));
      (rows || []).forEach((row) => current.rows.push({ ...row }));
    },
  };
}

test('each logged store write can queue an outbox item, and only a success removes it', () => {
  const writes = [
    outboxItem('sessions', 'upsert', { id: 's1', sessionName: 'Upper A' }, { id: 'a', updatedAt: '2026-12-28T00:00:00.000Z' }),
    outboxItem('body', 'upsert', { date: '2026-12-28', bodyWeightKg: 100 }, { id: 'b', updatedAt: '2026-12-28T00:00:01.000Z' }),
    outboxItem('foods', 'upsert', { id: 'rice', name: 'rice' }, { id: 'c', updatedAt: '2026-12-28T00:00:02.000Z' }),
    outboxItem('foodEntries', 'upsert', { id: 'meal-1', name: 'rice', kcal: 200 }, { id: 'd', updatedAt: '2026-12-28T00:00:03.000Z' }),
    outboxItem('days', 'upsert', { date: '2026-12-28', dayType: 'training' }, { id: 'e', updatedAt: '2026-12-28T00:00:04.000Z' }),
    outboxItem('foodEntries', 'delete', 'meal-1', { id: 'f', updatedAt: '2026-12-28T00:00:05.000Z' }),
  ];
  assert.deepEqual(writes.map((item) => item.store), ['sessions', 'body', 'foods', 'foodEntries', 'days', 'foodEntries']);
  assert.equal(writes[1].record.date, '2026-12-28');
  assert.deepEqual(writes[5].record, { id: 'meal-1' });
  assert.equal(writes.every((item) => item.op === 'upsert' || item.op === 'delete'), true);
  assert.deepEqual(nextBatch(writes, 2).map((item) => item.id), ['a', 'b']);
  assert.deepEqual(withoutApplied(writes, []).map((item) => item.id), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(withoutApplied(writes, ['a', 'b']).map((item) => item.id), ['c', 'd', 'e', 'f']);
  assert.equal(backoffMs(0), 2000);
  assert.equal(backoffMs(1), 4000);
  assert.equal(backoffMs(2), 8000);
  assert.equal(backoffMs(10), 60000);
});

test('a failed sync response keeps the queue and a backup never contains the token', async () => {
  const queue = [outboxItem('sessions', 'upsert', { id: 's1' }, { id: 'keep' })];
  await assert.rejects(() => postSync('https://script.google.com/macros/s/test/exec', 'secret', { items: queue }, async () => ({
    ok: false,
    json: async () => ({ ok: false, error: 'fail' }),
  })));
  assert.deepEqual(withoutApplied(queue, []).map((item) => item.id), ['keep']);

  const text = serializeBackup({
    settings: { startDate: '2026-12-14', syncToken: 'secret-token', token: 'secret-token' },
    versions: [],
    assignments: [],
    sessions: [],
    body: [],
    foods: [],
    foodEntries: [],
    days: [],
    nutritionVersions: [],
    sync: { url: 'https://script.google.com/macros/s/test/exec', token: 'secret-token' },
  }, '2026-12-28T00:00:00.000Z');
  assert.equal(text.includes('secret-token'), false);
  assert.equal(text.includes('script.google.com'), false);

  const items = snapshotItems({
    sessions: [{ id: 's1' }],
    body: [{ date: '2026-12-28' }],
    foods: [],
    foodEntries: [{ id: 'meal-1' }],
    days: [],
  }, { updatedAt: '2026-12-28T00:00:00.000Z' });
  assert.equal(items[0].op, 'reset');
  assert.equal(chunkItems(items, 2).length, 2);
});

test('sheet rows are idempotent and a delete removes the row', () => {
  const book = fakeBook();
  const session = {
    id: 's1',
    date: '2026-12-28',
    planName: 'Upper/Lower 4 days',
    sessionName: 'Upper A',
    finished: true,
    exercises: [{
      slotId: 'pull',
      name: 'Assisted Pull-up',
      sets: [
        { setNo: 1, confirmed: true, reps: 8, assistKg: 40, notes: 'tight' },
        { setNo: 2, confirmed: false, reps: 8 },
      ],
    }],
  };
  const batch = { items: [{ store: 'sessions', op: 'upsert', record: session }] };
  context.applyBatch(book, batch);
  context.applyBatch(book, batch);
  assert.equal(book.tables.Sessions.rows.length, 1);
  assert.equal(book.tables.Sets.rows.length, 1);
  assert.equal(book.tables.Sets.rows[0].exercise, 'Assisted Pull-up');
  assert.equal(book.tables.Sets.rows[0].assist_kg, 40);
  assert.equal(book.tables.Sets.rows[0].load_basis, 'total');
  assert.equal(book.tables.Sets.rows[0].weight_kg, undefined);
  assert.deepEqual(
    context.reconcileHeaders(['id', 'weight_kg', 'reps'], ['id', 'load_kg', 'reps', 'exercise_id']),
    ['id', 'load_kg', 'reps', 'exercise_id'],
  );
  assert.equal(book.tables.Sets.rows[0].finished, 1);
  session.exercises[0].sets[0].reps = 9;
  context.applyBatch(book, batch);
  assert.equal(book.tables.Sets.rows.length, 1);
  assert.equal(book.tables.Sets.rows[0].reps, 9);

  context.applyBatch(book, { items: [
    { store: 'body', op: 'upsert', record: { date: '2026-12-28', bodyWeightKg: 100, waistCm: 95 } },
    { store: 'body', op: 'upsert', record: { date: '2026-12-28', bodyWeightKg: 99, waistCm: 95 } },
    { store: 'foods', op: 'upsert', record: { id: 'rice', name: 'rice', kcal: 200, proteinG: 4 } },
    { store: 'foodEntries', op: 'upsert', record: { id: 'meal-1', date: '2026-12-22', meal: 1, name: 'rice', multiplier: 1, kcal: 200, proteinG: 4, shellfish: false } },
    { store: 'days', op: 'upsert', record: { date: '2026-12-22', dayType: 'training', kcalTarget: 2300, proteinTarget: 170 } },
  ] });
  assert.equal(book.tables.Body.rows.length, 1);
  assert.equal(book.tables.Body.rows[0].body_weight_kg, 99);
  assert.equal(book.tables.FoodEntries.rows[0].portion, 1);
  assert.equal(book.tables.FoodEntries.rows[0].food_name, 'rice');
  assert.equal(book.tables.Days.rows[0].day_type, 'training');
  assert.equal(book.tables.MyFoods.rows.length, 1);

  context.applyBatch(book, { items: [
    { store: 'foodEntries', op: 'delete', record: { id: 'meal-1' } },
    { store: 'foods', op: 'delete', record: { id: 'missing' } },
    { store: 'sessions', op: 'delete', record: { id: 's1' } },
  ] });
  assert.equal(book.tables.FoodEntries.rows.length, 0);
  assert.equal(book.tables.MyFoods.rows.length, 1);
  assert.equal(book.tables.Sessions.rows.length, 0);
  assert.equal(book.tables.Sets.rows.length, 0);

  context.applyBatch(book, { items: [{ op: 'reset' }] });
  assert.equal(book.tables.Body.rows.length, 0);
  assert.equal(book.tables.Days.rows.length, 0);
});

test('the web app rejects a bad token and answers a ping without writing', () => {
  context.PropertiesService = {
    getScriptProperties: () => ({ getProperty: () => 'secret' }),
  };
  context.ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput(text) {
      return { setMimeType() { return { text }; } };
    },
  };
  context.SpreadsheetApp = { getActiveSpreadsheet: () => { throw new Error('ping must not touch the sheet'); } };
  const denied = context.doPost({ postData: { contents: JSON.stringify({ token: 'nope', ping: true }) } });
  assert.equal(JSON.parse(denied.text).error, 'unauthorized');
  const ping = context.doPost({ postData: { contents: JSON.stringify({ token: 'secret', ping: true }) } });
  assert.deepEqual(JSON.parse(ping.text), { ok: true, applied: 0 });
});
