import { formatRestoreError, validateRestoredData } from './backup.js';
import { outboxItem } from './sync.js';

const DB_NAME = 'daizuke-gym';
const DB_VERSION = 3;

let afterWrite = () => {};

/** Called after a logged write commits. Sync uses this and must not throw into the log. */
export function onLocalWrite(fn) {
  afterWrite = typeof fn === 'function' ? fn : () => {};
}

function notifyWrite() {
  try { afterWrite(); } catch { /* sync stays off the logging path */ }
}

/** Create missing stores only. Existing sessions and body rows stay put. */
export function ensureSchema(db) {
  const created = [];
  const make = (name, options) => {
    if (db.objectStoreNames.contains(name)) return null;
    created.push(name);
    return db.createObjectStore(name, options);
  };
  make('kv');
  make('sessions', { keyPath: 'id' });
  make('body', { keyPath: 'date' });
  make('foods', { keyPath: 'id' });
  const entries = make('foodEntries', { keyPath: 'id' });
  if (entries) entries.createIndex('byDate', 'date');
  make('days', { keyPath: 'date' });
  make('outbox', { keyPath: 'seq', autoIncrement: true });
  return created;
}

let opening;

export function openDatabase() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      ensureSchema(request.result);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

function requestDone(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

export async function kvGet(key) {
  const db = await openDatabase();
  return requestDone(db.transaction('kv', 'readonly').objectStore('kv').get(key));
}

export async function kvSet(key, value) {
  const db = await openDatabase();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(value, key);
  await txDone(tx);
}

function recordKey(recordOrId) {
  if (typeof recordOrId === 'string') return recordOrId;
  return String(recordOrId?.id || recordOrId?.date || '');
}

async function writeSynced(storeName, op, recordOrId) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([storeName, 'outbox'], 'readwrite');
    const store = tx.objectStore(storeName);
    const outbox = tx.objectStore('outbox');
    if (op === 'delete') store.delete(recordOrId);
    else store.put(recordOrId);
    const allReq = outbox.getAll();
    allReq.onsuccess = () => {
      const key = recordKey(recordOrId);
      const existing = allReq.result || [];
      // An earlier operation may already be on its way to Sheets. Give
      // every revision a fresh sequence so an old acknowledgement cannot
      // remove a newer edit, while keeping only the latest queued intent.
      for (const item of existing) {
        if (item.store === storeName && recordKey(item.record) === key) {
          outbox.delete(item.seq);
        }
      }
      outbox.add(outboxItem(storeName, op, recordOrId));
    };
    allReq.onerror = () => reject(allReq.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
  notifyWrite();
}

export async function putSession(session) {
  await writeSynced('sessions', 'upsert', session);
}

export async function deleteSession(id) {
  await writeSynced('sessions', 'delete', id);
}

export async function allSessions() {
  const db = await openDatabase();
  return requestDone(db.transaction('sessions', 'readonly').objectStore('sessions').getAll());
}

export async function putBody(entry) {
  await writeSynced('body', 'upsert', entry);
}

export async function allBody() {
  const db = await openDatabase();
  return requestDone(db.transaction('body', 'readonly').objectStore('body').getAll());
}

export async function allFoods() {
  const db = await openDatabase();
  return requestDone(db.transaction('foods', 'readonly').objectStore('foods').getAll());
}

export async function putFood(food) {
  await writeSynced('foods', 'upsert', food);
}

export async function deleteFood(id) {
  await writeSynced('foods', 'delete', id);
}

export async function allFoodEntries() {
  const db = await openDatabase();
  return requestDone(db.transaction('foodEntries', 'readonly').objectStore('foodEntries').getAll());
}

export async function putFoodEntry(entry) {
  await writeSynced('foodEntries', 'upsert', entry);
}

export async function deleteFoodEntry(id) {
  await writeSynced('foodEntries', 'delete', id);
}

export async function allDays() {
  const db = await openDatabase();
  return requestDone(db.transaction('days', 'readonly').objectStore('days').getAll());
}

export async function putDay(day) {
  await writeSynced('days', 'upsert', day);
}

export async function outboxAll() {
  const db = await openDatabase();
  return requestDone(db.transaction('outbox', 'readonly').objectStore('outbox').getAll());
}

export async function outboxCount() {
  const rows = await outboxAll();
  return rows.length;
}

export async function outboxDelete(seqs) {
  const ids = (seqs || []).filter((seq) => seq != null);
  if (!ids.length) return;
  const db = await openDatabase();
  const tx = db.transaction('outbox', 'readwrite');
  ids.forEach((seq) => tx.objectStore('outbox').delete(seq));
  await txDone(tx);
}

/** Reject a bad payload before any store is cleared. A later write error rolls the memory back. */
export function restoreInto(memory, data, { recordUndo = false } = {}) {
  const problems = validateRestoredData(data);
  if (problems.length) {
    const error = new Error(formatRestoreError(problems));
    error.problems = problems;
    throw error;
  }
  const snapshot = {
    sessions: memory.sessions,
    body: memory.body,
    foods: memory.foods,
    foodEntries: memory.foodEntries,
    days: memory.days,
  };
  const undo = recordUndo ? {
    capturedAt: new Date().toISOString(),
    settings: memory.settings,
    programme: { versions: memory.versions || [], assignments: memory.assignments || [] },
    nutrition: { versions: memory.nutritionVersions || [] },
    sessions: (memory.sessions || []).slice(),
    body: (memory.body || []).slice(),
    foods: (memory.foods || []).slice(),
    foodEntries: (memory.foodEntries || []).slice(),
    days: (memory.days || []).slice(),
  } : null;
  try {
    for (const session of data.sessions || []) {
      if (!session?.id) throw new Error('missing session id');
    }
    memory.sessions = (data.sessions || []).slice();
    memory.body = (data.body || []).slice();
    memory.foods = (data.foods || []).slice();
    memory.foodEntries = (data.foodEntries || []).slice();
    memory.days = (data.days || []).slice();
    if (data.settings) memory.settings = data.settings;
    if (data.versions) memory.versions = data.versions;
    if (data.assignments) memory.assignments = data.assignments;
    if (data.nutritionVersions) memory.nutritionVersions = data.nutritionVersions;
    if (undo) memory.beforeRestore = undo;
  } catch (error) {
    memory.sessions = snapshot.sessions;
    memory.body = snapshot.body;
    memory.foods = snapshot.foods;
    memory.foodEntries = snapshot.foodEntries;
    memory.days = snapshot.days;
    throw error;
  }
  return memory;
}

export function snapshotToPayload(snapshot) {
  return {
    settings: snapshot?.settings,
    versions: snapshot?.programme?.versions || [],
    assignments: snapshot?.programme?.assignments || [],
    sessions: snapshot?.sessions || [],
    body: snapshot?.body || [],
    foods: snapshot?.foods || [],
    foodEntries: snapshot?.foodEntries || [],
    days: snapshot?.days || [],
    nutritionVersions: snapshot?.nutrition?.versions || [],
  };
}

async function readSnapshot(db) {
  const tx = db.transaction(['kv', 'sessions', 'body', 'foods', 'foodEntries', 'days'], 'readonly');
  const kv = tx.objectStore('kv');
  const settingsReq = kv.get('settings');
  const programmeReq = kv.get('programme');
  const nutritionReq = kv.get('nutrition');
  const sessionsReq = tx.objectStore('sessions').getAll();
  const bodyReq = tx.objectStore('body').getAll();
  const foodsReq = tx.objectStore('foods').getAll();
  const entriesReq = tx.objectStore('foodEntries').getAll();
  const daysReq = tx.objectStore('days').getAll();
  const snapshot = {
    capturedAt: new Date().toISOString(),
    settings: await requestDone(settingsReq),
    programme: await requestDone(programmeReq),
    nutrition: await requestDone(nutritionReq),
    sessions: await requestDone(sessionsReq),
    body: await requestDone(bodyReq),
    foods: await requestDone(foodsReq),
    foodEntries: await requestDone(entriesReq),
    days: await requestDone(daysReq),
  };
  await txDone(tx);
  return snapshot;
}

export async function replaceAll(data, { recordUndo = true } = {}) {
  const problems = validateRestoredData(data);
  if (problems.length) throw new Error(formatRestoreError(problems));
  const db = await openDatabase();
  const snapshot = recordUndo ? await readSnapshot(db) : null;
  const tx = db.transaction(['kv', 'sessions', 'body', 'foods', 'foodEntries', 'days', 'outbox'], 'readwrite');
  const fail = (event) => {
    event?.preventDefault?.();
    try { tx.abort(); } catch { /* already aborting */ }
  };
  tx.onerror = fail;
  const track = (request) => {
    request.onerror = fail;
    return request;
  };
  if (snapshot) track(tx.objectStore('kv').put(snapshot, 'beforeRestore'));
  track(tx.objectStore('kv').put(data.settings, 'settings'));
  track(tx.objectStore('kv').put({ versions: data.versions, assignments: data.assignments }, 'programme'));
  track(tx.objectStore('kv').put({ versions: data.nutritionVersions || [] }, 'nutrition'));
  for (const name of ['sessions', 'body', 'foods', 'foodEntries', 'days']) track(tx.objectStore(name).clear());
  for (const session of data.sessions || []) track(tx.objectStore('sessions').put(session));
  for (const entry of data.body || []) track(tx.objectStore('body').put(entry));
  for (const food of data.foods || []) track(tx.objectStore('foods').put(food));
  for (const entry of data.foodEntries || []) track(tx.objectStore('foodEntries').put(entry));
  for (const day of data.days || []) track(tx.objectStore('days').put(day));
  track(tx.objectStore('outbox').clear());
  const stamp = new Date().toISOString();
  let n = 0;
  const queue = (store, op, record) => {
    n += 1;
    track(tx.objectStore('outbox').add(outboxItem(store, op, record, { id: `restore-${n}`, updatedAt: stamp })));
  };
  queue('_sync', 'reset', {});
  for (const session of data.sessions || []) queue('sessions', 'upsert', session);
  for (const entry of data.body || []) queue('body', 'upsert', entry);
  for (const food of data.foods || []) queue('foods', 'upsert', food);
  for (const entry of data.foodEntries || []) queue('foodEntries', 'upsert', entry);
  for (const day of data.days || []) queue('days', 'upsert', day);
  await txDone(tx);
  notifyWrite();
}
