export const SYNC_DEBOUNCE_MS = 5000;
export const SYNC_BATCH = 40;

const STORES = ['sessions', 'body', 'foods', 'foodEntries', 'days'];

export function outboxItem(store, op, record, extras = {}) {
  const updated_at = extras.updatedAt || new Date().toISOString();
  const payload = op === 'delete'
    ? { id: typeof record === 'string' ? record : (record?.id || record?.date || '') }
    : record;
  return {
    id: extras.id || `ob-${updated_at}-${Math.random().toString(36).slice(2, 8)}`,
    store,
    op,
    record: payload,
    updated_at,
  };
}

export function nextBatch(items, limit = SYNC_BATCH) {
  return (items || []).slice(0, limit);
}

/** Drop only the items the server confirmed. Later items stay, in order. */
export function withoutApplied(items, appliedIds) {
  const gone = new Set(appliedIds || []);
  return (items || []).filter((item) => !gone.has(item.id));
}

export function backoffMs(attempt) {
  const n = Math.max(0, Number(attempt) || 0);
  return Math.min(60000, 2000 * (2 ** n));
}

export function snapshotItems(data, extras = {}) {
  const updatedAt = extras.updatedAt || new Date().toISOString();
  const items = [outboxItem('_sync', 'reset', {}, { id: 'snap-reset', updatedAt })];
  let n = 0;
  const add = (store, rows) => {
    (rows || []).forEach((record) => {
      n += 1;
      items.push(outboxItem(store, 'upsert', record, { id: `snap-${n}`, updatedAt }));
    });
  };
  add('sessions', data?.sessions);
  add('body', data?.body);
  add('foods', data?.foods);
  add('foodEntries', data?.foodEntries);
  add('days', data?.days);
  return items;
}

export function chunkItems(items, size = SYNC_BATCH) {
  const chunks = [];
  const list = items || [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

export function isSyncStore(store) {
  return STORES.includes(store) || store === '_sync';
}

export async function postSync(url, token, payload, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ token, ...payload }),
  });
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok || data.ok !== true) {
    const error = new Error(data.error === 'unauthorized' ? 'Token does not match' : (data.error || 'Sync failed'));
    error.keepQueue = true;
    throw error;
  }
  return data;
}
