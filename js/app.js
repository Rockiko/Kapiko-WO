import { parseBackup, serializeBackup, summarizeBackup } from './backup.js';
import { bodyCsv, nutritionCsv, trainingCsv } from './csv.js';
import { formatThai } from './dates.js';
import { dayTypeFor, defaultNutritionVersion, freezeFoodDay, nutritionTargetOn, productFromOff, retargetFoodDay, scaledAmount, validateNutritionVersion } from './nutrition.js';
import {
  addDays,
  programmeWeek,
  programmeWeekStart,
  todayISO,
  weekdayMon1,
} from './dates.js';
import * as db from './db.js';
import { backoffMs, chunkItems, nextBatch, postSync, snapshotItems, SYNC_DEBOUNCE_MS } from './sync.js';
import { renderApp } from './view.js';
import {
  applyProgrammeMigration,
  applyVariantChoice,
  assignPlan,
  backupIsStale,
  buildSessionDraft,
  canConfirmSet,
  createSeedSettings,
  createSeedState,
  defaultEffectiveDate,
  findSessionDef,
  isRampWeek,
  everyVisibleSetLogged,
  moveItem,
  nextOpenSet,
  openSessionIsStale,
  pickTodaySession,
  localizeStoredCopy,
  programmeNameProblems,
  reopenLoggedSet,
  resumeFinishedSession,
  RAMP_NOTE,
  resolveActivePlan,
  sessionForWeekday,
  versionEffectiveOn,
} from './rules.js';
import { clone, parseNum, roundKg, uid, uniqueId } from './util.js';

const state = {
  ready: false,
  error: '',
  settings: null,
  versions: [],
  assignments: [],
  sessions: [],
  body: [],
  foods: [],
  foodEntries: [],
  days: [],
  nutritionVersions: [],
  nutritionDraft: null,
  foodDraft: null,
  foodMeal: 1,
  foodEstimated: false,
  chartMetric: 'load',
  barcodeMessage: '',
  scanning: false,
  route: { name: 'today' },
  standalone: false,
  persistGranted: null,
  installEvent: null,
  timer: null,
  sheet: null,
  confirm: null,
  editor: null,
  openLogId: null,
  ephemeral: null,
  notice: '',
  weekCursor: null,
  bodyDate: null,
  ctx: null,
  sync: { url: '', token: '', lastOkAt: '', lastError: '' },
  syncPending: 0,
};

let writeChain = Promise.resolve();
let routeKey = '';
let syncTimer = null;
let syncAttempt = 0;
let syncing = false;
let syncAgain = false;
let renderAfterFocus = false;

function syncReady() {
  return Boolean(state.sync?.url && state.sync?.token);
}

function syncDelay(delay) {
  const override = globalThis.__daizukeSyncDebounceMs;
  return Number.isFinite(override) && override >= 0 ? override : delay;
}

function scheduleSync(delay = SYNC_DEBOUNCE_MS) {
  if (!syncReady() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { flushSync(); }, syncDelay(delay));
}

function typingField() {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return false;
  const tag = el.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
  const app = document.getElementById('app');
  return Boolean(app && app.contains(el));
}

function formatSyncWhen(iso) {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${formatThai(day)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function paintSyncStatus() {
  const status = document.querySelector('[data-testid="sync-status"]');
  const pending = document.querySelector('[data-testid="sync-pending"]');
  const error = document.querySelector('[data-testid="sync-error"]');
  if (status) status.textContent = `Last sync: ${formatSyncWhen(state.sync?.lastOkAt)}`;
  if (pending) pending.textContent = `${state.syncPending || 0} waiting`;
  if (error) {
    error.textContent = state.sync?.lastError || '';
    error.classList.toggle('warn', Boolean(state.sync?.lastError));
  }
}

/** Background work must not replace #app while a field is focused. */
function renderBackground() {
  if (typingField()) {
    renderAfterFocus = true;
    paintSyncStatus();
    return;
  }
  renderAfterFocus = false;
  render();
}

async function refreshPending() {
  try { state.syncPending = await db.outboxCount(); } catch { /* the log is already saved */ }
}

async function flushSync() {
  if (!syncReady() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  try {
    do {
      syncAgain = false;
      const items = await db.outboxAll();
      state.syncPending = items.length;
      if (!items.length) {
        syncAttempt = 0;
        break;
      }
      const batch = nextBatch(items);
      await postSync(state.sync.url, state.sync.token, { items: batch });
      await db.outboxDelete(batch.map((item) => item.seq));
      syncAttempt = 0;
      state.sync.lastOkAt = new Date().toISOString();
      state.sync.lastError = '';
      await db.kvSet('sync', state.sync);
    } while (syncAgain || (await db.outboxCount()) > 0);
  } catch (error) {
    state.sync.lastError = error?.message || 'Sync failed';
    syncAttempt += 1;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { flushSync(); }, backoffMs(syncAttempt));
  } finally {
    syncing = false;
    await refreshPending();
    if (state.ready) renderBackground();
  }
}

async function uploadEverything() {
  if (!syncReady()) {
    showError('Add the URL and token first');
    return;
  }
  if (syncing) return;
  syncing = true;
  render();
  try {
    const existing = await db.outboxAll();
    const items = snapshotItems({
      sessions: state.sessions,
      body: state.body,
      foods: state.foods,
      foodEntries: state.foodEntries,
      days: state.days,
    });
    const chunks = chunkItems(items);
    for (let index = 0; index < chunks.length; index += 1) {
      await postSync(state.sync.url, state.sync.token, { reset: index === 0, items: chunks[index] });
    }
    await db.outboxDelete(existing.map((item) => item.seq));
    state.sync.lastOkAt = new Date().toISOString();
    state.sync.lastError = '';
    syncAttempt = 0;
    await db.kvSet('sync', state.sync);
    flash('Everything uploaded');
  } catch (error) {
    state.sync.lastError = error?.message || 'Sync failed';
    showError(state.sync.lastError);
    return;
  } finally {
    syncing = false;
    await refreshPending();
    renderBackground();
  }
  if (state.syncPending) scheduleSync(0);
}

db.onLocalWrite(() => {
  refreshPending().then(() => scheduleSync());
});

function enqueue(task) {
  writeChain = writeChain.then(task, task);
  return writeChain;
}

function refreshClock() {
  const today = todayISO();
  if (state.ctx) state.ctx.date = today;
  const log = state.openLogId ? logById(state.openLogId) : null;
  if (!log || !openSessionIsStale(log, today)) return;
  const key = `${log.id}:${today}`;
  if (state.stalePromptFor === key) return;
  state.stalePromptFor = key;
  state.confirm = {
    title: 'A new day',
    body: `The open session is ${formatThai(log.date)}. Today is ${formatThai(today)}. Start today's session, or keep training the old one.`,
    yes: 'Start today',
    no: 'Keep the old one',
    kind: 'new-day',
    run: async () => {
      state.ephemeral = null;
      state.openLogId = null;
      location.hash = '#/today';
      render();
    },
  };
  renderBackground();
}

function focusNextSet(log, slotId, setNo) {
  const cut = new Set(log.timeShort ? (log.timeShortCutOrder || []) : []);
  const visible = (log.exercises || []).filter((exercise) => !exercise.timeShortGroup || !cut.has(exercise.timeShortGroup));
  const next = nextOpenSet(visible, { slotId, setNo });
  if (!next) return;
  requestAnimationFrame(() => {
    const input = document.querySelector(`[data-slot-id="${CSS.escape(next.slotId)}"][data-set-no="${next.setNo}"] input`);
    input?.closest('.set')?.scrollIntoView({ block: 'center' });
    input?.focus();
  });
}

function derive() {
  const date = todayISO();
  const startDate = state.settings.startDate;
  const version = versionEffectiveOn(state.versions, date);
  const active = resolveActivePlan(version?.plans || [], state.assignments, date, startDate);
  const week = programmeWeek(date, startDate);
  state.ctx = {
    date,
    startDate,
    version,
    plan: active.plan,
    plannedSessions: active.plannedSessions,
    weekStart: active.weekStart,
    week,
    weekday: weekdayMon1(date),
    ramp: isRampWeek(week, version?.rampInWeeks ?? 2),
    staleBackup: backupIsStale(state.settings.lastBackupAt, new Date()),
  };
}

function logById(id) {
  if (state.ephemeral?.id === id) return state.ephemeral;
  return state.sessions.find((session) => session.id === id) || null;
}

function ensureDraft(sessionDefId) {
  const { date, plan, version, week } = state.ctx;
  const sessionDef = findSessionDef(plan, sessionDefId);
  if (!sessionDef || !version || !plan) return null;
  const saved = state.sessions.find((session) => session.date === date && session.sessionId === sessionDef.id);
  if (saved) {
    state.ephemeral = null;
    state.openLogId = saved.id;
    return saved;
  }
  if (state.ephemeral?.date === date && state.ephemeral.sessionId === sessionDef.id) {
    state.openLogId = state.ephemeral.id;
    return state.ephemeral;
  }
  const log = buildSessionDraft({
    id: uid('log'),
    date,
    plan,
    version,
    sessionDef,
    week,
    settings: state.settings,
    sessions: state.sessions,
    updatedAt: new Date().toISOString(),
  });
  if (log.pendingTargets?.length) {
    version.timedTargets = { ...(version.timedTargets || {}) };
    for (const item of log.pendingTargets) {
      version.timedTargets[item.exerciseId] = { repsMin: item.repsMin, repsMax: item.repsMax };
    }
    saveProgrammeKv();
  }
  delete log.pendingTargets;
  state.ephemeral = log;
  state.openLogId = log.id;
  return log;
}

function prepareToday() {
  const date = state.ctx.date;
  const scheduled = sessionForWeekday(state.ctx.plan, state.ctx.weekday);
  if (state.openLogId) {
    const open = logById(state.openLogId);
    if (open?.date === date) return;
  }
  const savedToday = state.sessions.filter((session) => session.date === date);
  const chosen = pickTodaySession(savedToday, scheduled?.id);
  if (chosen) {
    state.ephemeral = null;
    state.openLogId = chosen.id;
    return;
  }
  if (scheduled) ensureDraft(scheduled.id);
  else {
    state.openLogId = null;
    state.ephemeral = null;
  }
}

function initEditor() {
  const version = versionEffectiveOn(state.versions, todayISO()) || state.versions[0];
  if (!version) return;
  const planId = state.ctx.plan?.id || version.plans[0]?.id || null;
  const plan = version.plans.find((item) => item.id === planId) || version.plans[0];
  state.editor = {
    plans: clone(version.plans),
    exerciseLibrary: clone(version.exerciseLibrary),
    rampInWeeks: version.rampInWeeks ?? 2,
    rampNote: version.rampNote || RAMP_NOTE,
    planId: plan?.id || null,
    sessionId: plan?.sessions?.[0]?.id || null,
    slotId: null,
    effectiveFrom: defaultEffectiveDate(todayISO(), state.settings.startDate),
    newCut: '',
    newVariant: '',
    creating: null,
  };
}

function render() {
  renderAfterFocus = false;
  try {
    if (state.ready && !state.error) {
      derive();
      if (state.route.name === 'today') prepareToday();
      if (state.route.name === 'programme' && !state.editor) initEditor();
    if (state.route.name === 'settings' && !state.nutritionDraft && state.nutritionVersions) {
      const current = nutritionTargetOn(state.nutritionVersions, todayISO()) || defaultNutritionVersion();
      state.nutritionDraft = { ...current };
    }
    if (state.route.name === 'food' && state.route.panel !== 'home' && !state.foodDraft) {
      state.foodDraft = {};
    }
    if (state.route.name !== 'food' || state.route.panel === 'home') stopScan();
    }
    const previous = document.querySelector('.main');
    const scrollTop = previous?.scrollTop || 0;
    const key = `${state.route.name}:${state.route.id || ''}:${state.route.variant || ''}`;
    const same = key === routeKey;
    document.getElementById('app').innerHTML = renderApp(state);
    const next = document.querySelector('.main');
    if (next && same) next.scrollTop = scrollTop;
    routeKey = key;
  } catch (error) {
    console.error(error);
    const root = document.getElementById('app');
    root.replaceChildren();
    const main = document.createElement('main');
    main.className = 'main';
    main.textContent = error?.message || 'Could not show this screen';
    root.appendChild(main);
  }
}

function showError(message) {
  state.toast = message;
  render();
}

async function persistSync(partial) {
  const next = { ...state.sync, ...partial };
  try {
    await db.kvSet('sync', next);
  } catch {
    showError('Could not save sync settings');
    return;
  }
  state.sync = next;
  scheduleSync(SYNC_DEBOUNCE_MS);
}

async function saveBodyField(date, field, value, { renderNow = false } = {}) {
  const current = state.body.find((item) => item.date === date) || {
    date, bodyWeightKg: null, waistCm: null, chestCm: null, armCm: null, thighCm: null,
  };
  const next = { ...current, [field]: value };
  try {
    await db.putBody(next);
  } catch {
    state.toast = 'Could not save body';
    renderBackground();
    return;
  }
  const index = state.body.findIndex((item) => item.date === date);
  if (index >= 0) state.body[index] = next;
  else state.body.push(next);
  flash('Saved');
  if (renderNow) renderBackground();
}

function flash(message) {
  state.notice = message;
  const el = document.querySelector('[data-testid="save-state"]');
  if (el) el.textContent = message;
  const auto = document.querySelector('.autosave');
  if (auto) auto.textContent = message;
}

async function persistLog(log) {
  log.updatedAt = new Date().toISOString();
  if (state.ephemeral?.id === log.id) {
    state.sessions.push(state.ephemeral);
    state.ephemeral = null;
  }
  await enqueue(() => db.putSession(log));
  flash('Saved');
}

async function saveProgrammeKv() {
  await enqueue(() => db.kvSet('programme', {
    versions: state.versions,
    assignments: state.assignments,
  }));
}

async function saveSettings(partial) {
  state.settings = { ...state.settings, ...partial };
  await enqueue(() => db.kvSet('settings', state.settings));
}

function draftPlan() {
  return state.editor?.plans.find((plan) => plan.id === state.editor.planId) || null;
}

function draftSession() {
  return draftPlan()?.sessions.find((session) => session.id === state.editor.sessionId) || null;
}

function draftSlot() {
  return draftSession()?.slots.find((slot) => slot.id === state.editor.slotId) || null;
}

function findSet(logId, slotId, setNo) {
  const log = logById(logId);
  const exercise = log?.exercises.find((item) => item.slotId === slotId);
  const set = exercise?.sets.find((item) => item.setNo === Number(setNo));
  return { log, exercise, set };
}

function stepField(exercise, set, field, dir) {
  let step = 1;
  if (field === 'loadKg') {
    step = exercise.loadStepKg != null && exercise.loadStepKg !== ''
      ? Number(exercise.loadStepKg)
      : (exercise.equipment === 'dumbbell' ? 2 : (Number(state.settings.loadStepKg) || 2.5));
  }
  if (field === 'assistKg') step = Number(exercise.assistStepKg ?? state.settings.assistStepKg) || 5;
  const current = set[field];
  let next = current == null || current === ''
    ? (dir > 0 ? step : 0)
    : roundKg(Number(current) + dir * step);
  if (next < 0) next = 0;
  if (field === 'reps' || field === 'seconds') next = Math.round(next);
  if (next > 999) next = 999;
  set[field] = next;
}

function download(filename, contents, type) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function ask(title, body, yes, run) {
  state.confirm = { title, body, yes, run };
  render();
}

async function switchPlan(planId, scope) {
  const version = versionEffectiveOn(state.versions, todayISO());
  if (!version?.plans.some((plan) => plan.id === planId)) {
    flash('Save a version before switching to a new plan');
    render();
    return;
  }
  const weekStart = programmeWeekStart(todayISO(), state.settings.startDate);
  state.assignments = assignPlan(state.assignments, {
    id: uid('asg'),
    weekStart,
    planId,
    scope,
    createdAt: new Date().toISOString(),
  });
  await saveProgrammeKv();
  state.sheet = null;
  state.ephemeral = null;
  state.openLogId = null;
  flash(scope === 'week' ? 'Using this plan for this week only' : 'Using this plan from now on');
  render();
}

function dayTypeForDate(date) {
  return dayTypeFor(date, state.ctx?.plan, state.days);
}

function blankFoodDraft() {
  return { name: '', kcal: null, proteinG: null, carbsG: null, fatG: null, fibreG: null, shellfish: false, barcode: '' };
}

function ensureFoodDraft() {
  if (!state.foodDraft) state.foodDraft = blankFoodDraft();
  return state.foodDraft;
}

function draftNumber(draft, key, value) {
  if (value === '') {
    draft[key] = null;
    return;
  }
  const number = parseNum(value);
  if (number != null && number < 0) {
    state.toast = `${key} cannot be negative`;
    renderBackground();
    return;
  }
  draft[key] = number;
}

function applyEdit(el, { renderNow }) {
  const key = el.dataset.edit;
  const value = el.type === 'checkbox' ? el.checked : el.value;
  if (key === 'sync-url' || key === 'sync-token') {
    const partial = key === 'sync-url' ? { url: String(value || '').trim() } : { token: String(value || '') };
    void persistSync(partial);
    return;
  }
  if (key === 'food-estimated') {
    state.foodEstimated = !!value;
    if (renderNow) render();
    return;
  }
  if (key === 'food-date') {
    state.foodDate = value || todayISO();
    if (renderNow) render();
    return;
  }
  if (key?.startsWith('nut-')) {
    if (!state.nutritionDraft) return;
    if (key === 'nut-effective') state.nutritionDraft.effectiveFrom = value;
    else {
      const map = {
        'nut-trainingKcal': 'trainingKcal',
        'nut-restKcal': 'restKcal',
        'nut-proteinG': 'proteinG',
        'nut-proteinOnTargetG': 'proteinOnTargetG',
        'nut-fatMinG': 'fatMinG',
        'nut-fatMaxG': 'fatMaxG',
        'nut-fibreMinG': 'fibreMinG',
        'nut-fibreMaxG': 'fibreMaxG',
      };
      if (map[key]) state.nutritionDraft[map[key]] = parseNum(value);
    }
    if (renderNow) render();
    return;
  }
  if (key === 'band-low' || key === 'band-high') {
    const muscle = el.dataset.muscle;
    const n = parseNum(value);
    if (!muscle || n == null || n < 0) return;
    const bands = { ...(state.settings.muscleBands || {}) };
    const current = bands[muscle] || { low: state.settings.muscleLow ?? 8, high: state.settings.muscleHigh ?? 20 };
    bands[muscle] = { ...current, [key === 'band-low' ? 'low' : 'high']: n };
    saveSettings({ muscleBands: bands });
    return;
  }
  if (key === 'setting-muscle-low' || key === 'setting-muscle-high') {
    const n = parseNum(value);
    if (n != null && n > 0) saveSettings({ [key === 'setting-muscle-low' ? 'muscleLow' : 'muscleHigh']: n });
    return;
  }
  const foodMap = {
    'food-name': ['name', false],
    'food-kcal': ['kcal', true],
    'food-protein': ['proteinG', true],
    'food-carbs': ['carbsG', true],
    'food-fat': ['fatG', true],
    'food-fibre': ['fibreG', true],
    'food-shellfish': ['shellfish', false],
    'quick-name': ['name', false],
    'quick-kcal': ['kcal', true],
    'quick-protein': ['proteinG', true],
    'quick-carbs': ['carbsG', true],
    'quick-fat': ['fatG', true],
    'quick-fibre': ['fibreG', true],
    'quick-shellfish': ['shellfish', false],
    'barcode-name': ['name', false],
    'barcode-kcal': ['kcal', true],
    'barcode-protein': ['proteinG', true],
    'barcode-carbs': ['carbsG', true],
    'barcode-fat': ['fatG', true],
    'barcode-fibre': ['fibreG', true],
    'barcode-shellfish': ['shellfish', false],
    'barcode-code': ['barcode', false],
  };
  if (foodMap[key]) {
    const draft = ensureFoodDraft();
    const [field, numeric] = foodMap[key];
    if (el.type === 'checkbox') draft[field] = !!value;
    else if (numeric) draftNumber(draft, field, value);
    else draft[field] = value;
    return;
  }
  if (key.startsWith('setting-')) {
    if (key === 'setting-start') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) saveSettings({ startDate: value });
    } else if (key === 'setting-load') {
      const n = parseNum(value);
      if (n != null && n >= 0) saveSettings({ loadStepKg: n });
      else if (n != null) {
        state.toast = 'Load step cannot be negative';
        renderBackground();
      }
    } else if (key === 'setting-assist') {
      const n = parseNum(value);
      if (n != null && n >= 0) saveSettings({ assistStepKg: n });
      else if (n != null) {
        state.toast = 'Assistance step cannot be negative';
        renderBackground();
      }
    } else if (key === 'setting-rest') {
      const n = Math.round(parseNum(value) || 0);
      if (n >= 15 && n <= 600) saveSettings({ restSeconds: n });
    }
    if (renderNow && key === 'setting-start') render();
    return;
  }
  if (key === 'body-date') {
    state.bodyDate = value || todayISO();
    if (renderNow) render();
    return;
  }
  if (key === 'body-weight' || key === 'body-waist' || key === 'body-chest' || key === 'body-arm' || key === 'body-thigh') {
    const bodyFields = {
      'body-weight': 'bodyWeightKg',
      'body-waist': 'waistCm',
      'body-chest': 'chestCm',
      'body-arm': 'armCm',
      'body-thigh': 'thighCm',
    };
    void saveBodyField(state.bodyDate || todayISO(), bodyFields[key], parseNum(value), { renderNow });
    return;
  }
  const editor = state.editor;
  if (!editor) return;
  const plan = draftPlan();
  const session = draftSession();
  const slot = draftSlot();
  const exercise = slot && editor.exerciseLibrary.find((item) => item.id === slot.exerciseId);
  if (key === 'effective') editor.effectiveFrom = value;
  if (key === 'plan-name' && plan) plan.name = value;
  if (key === 'new-cut') editor.newCut = value;
  if (key === 'new-variant') editor.newVariant = value;
  if (key === 'session-name' && session) session.name = value;
  if (key === 'session-day' && session) session.dayName = value;
  if (key === 'session-weekday' && session) {
    session.weekday = value ? Number(value) : null;
    const names = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' };
    if (!session.dayName || Object.values(names).includes(session.dayName)) {
      session.dayName = names[session.weekday] || session.dayName;
    }
  }
  if (key === 'session-warmup' && session) session.warmup = value || null;
  if (key === 'slot-exercise' && slot) slot.exerciseId = value;
  if (key === 'slot-sets' && slot) {
    const n = parseInt(value, 10);
    if (n > 0 && n < 20) slot.sets = n;
  }
  if (key === 'slot-min' && slot) {
    const n = parseInt(value, 10);
    if (n >= 0 && n < 500) slot.repsMin = n;
  }
  if (key === 'slot-max' && slot) {
    const n = parseInt(value, 10);
    if (n >= 0 && n < 500) slot.repsMax = n;
  }
  if (key === 'slot-superset' && slot) {
    if (value === '__new__') {
      const n = (session?.slots.length || 0) + 1;
      slot.superset = `ss-${n}`;
    } else slot.superset = value || null;
  }
  if (key === 'slot-group' && slot) slot.timeShortGroup = value || null;
  if (key === 'exercise-name' && exercise) exercise.name = value;
  if (key === 'exercise-tracking' && exercise) exercise.tracking = value;
  if (key === 'exercise-muscle' && exercise) exercise.primaryMuscle = value;
  if (key === 'exercise-secondary' && exercise) exercise.secondaryMuscle = value || null;
  if (key === 'exercise-note' && exercise) exercise.coachNote = value;
  if (key === 'exercise-equipment' && exercise) exercise.equipment = value || null;
  if (key === 'exercise-hints' && exercise) {
    exercise.progressionHints = String(value || '').split('\n').map((line) => line.trim()).filter(Boolean);
  }
  if (key === 'exercise-time-step' && exercise) {
    const n = parseInt(value, 10);
    if (!value) delete exercise.timeStepSeconds;
    else if (n > 0) exercise.timeStepSeconds = n;
  }
  if (key === 'exercise-load' && exercise) {
    exercise.loadStepKg = value === '' ? null : parseNum(value);
    if (exercise.loadStepKg == null) delete exercise.loadStepKg;
  }
  if (key === 'exercise-assist' && exercise) {
    exercise.assistStepKg = value === '' ? null : parseNum(value);
    if (exercise.assistStepKg == null) delete exercise.assistStepKg;
  }
  if (key.startsWith('new-') && editor.creating && key !== 'new-cut' && key !== 'new-variant') {
    const map = {
      'new-name': 'name',
      'new-tracking': 'tracking',
      'new-muscle': 'primaryMuscle',
      'new-load': 'loadStepKg',
      'new-assist': 'assistStepKg',
      'new-note': 'coachNote',
    };
    if (map[key]) editor.creating[map[key]] = value;
  }
  if (renderNow) render();
}

async function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.tagName === 'A') return;
  const action = button.dataset.action;
  if (action === 'close-sheet' || action === 'confirm-no') {
    state.sheet = null;
    state.confirm = null;
    render();
    return;
  }
  if (action === 'confirm-yes' && state.confirm?.run) {
    const run = state.confirm.run;
    state.confirm = null;
    await run();
    return;
  }
  if (action === 'open-plans') {
    state.sheet = 'plans';
    render();
    return;
  }
  if (action === 'switch-plan') {
    await switchPlan(button.dataset.planId, button.dataset.scope);
    return;
  }
  if (action === 'start-session') {
    ensureDraft(button.dataset.sessionId);
    render();
    return;
  }
  if (action === 'step') {
    const { log, exercise, set } = findSet(button.dataset.logId, button.dataset.slotId, button.dataset.setNo);
    if (!log || !set || set.confirmed) return;
    stepField(exercise, set, button.dataset.field, Number(button.dataset.dir));
    await persistLog(log);
    render();
    return;
  }
  if (action === 'confirm-set') {
    refreshClock();
    const { log, exercise, set } = findSet(button.dataset.logId, button.dataset.slotId, button.dataset.setNo);
    if (!log || !set) return;
    if (openSessionIsStale(log, todayISO())) return;
    if ((exercise.variants || []).length && !exercise.variantId) {
      flash('Pick a variation first');
      render();
      return;
    }
    if (!canConfirmSet(set, exercise.tracking)) {
      flash(exercise.tracking === 'seconds' ? 'Enter seconds first' : 'Enter reps first');
      render();
      return;
    }
    if (!log.startedAt) log.startedAt = new Date().toISOString();
    if (exercise.variantId) {
      set.variantId = exercise.variantId;
      set.variantName = exercise.variantName || '';
    }
    set.confirmed = true;
    if (everyVisibleSetLogged(log)) {
      log.finished = true;
      log.finishedAt = new Date().toISOString();
    }
    await persistLog(log);
    const total = Number(state.settings.restSeconds) || 90;
    state.timer = { endsAt: Date.now() + total * 1000, total };
    navigator.vibrate?.(20);
    render();
    focusNextSet(log, exercise.slotId, set.setNo);
    return;
  }
  if (action === 'finish-session') {
    const log = logById(button.dataset.logId);
    if (!log) return;
    if (!log.startedAt) log.startedAt = new Date().toISOString();
    log.finished = true;
    log.finishedAt = new Date().toISOString();
    await persistLog(log);
    render();
    return;
  }
  if (action === 'resume-session') {
    const log = logById(button.dataset.logId);
    if (!log) return;
    resumeFinishedSession(log);
    await persistLog(log);
    render();
    return;
  }
  if (action === 'edit-set') {
    const { log, set } = findSet(button.dataset.logId, button.dataset.slotId, button.dataset.setNo);
    if (!log || !set) return;
    reopenLoggedSet(log, set);
    await persistLog(log);
    render();
    return;
  }
  if (action === 'pick-variant') {
    const { log, exercise } = findSet(button.dataset.logId, button.dataset.slotId, 1);
    if (!log || !exercise) return;
    const index = log.exercises.findIndex((item) => item.slotId === button.dataset.slotId);
    const variant = (exercise.variants || []).find((item) => item.id === button.dataset.variantId);
    if (!variant) return;
    const version = state.versions.find((item) => item.id === log.programmeVersionId)
      || versionEffectiveOn(state.versions, log.date);
    applyVariantChoice(log, index, variant, state.sessions, state.settings, version);
    await persistLog(log);
    render();
    return;
  }
  if (action === 'toggle-short') {
    const log = logById(button.dataset.logId);
    if (!log) return;
    log.timeShort = !log.timeShort;
    await persistLog(log);
    render();
    return;
  }
  if (action === 'rest-default') {
    let next = Number(state.settings.restSeconds) + Number(button.dataset.dir) * 15;
    if (next < 15) next = 15;
    if (next > 300) next = 300;
    await saveSettings({ restSeconds: next });
    flash('Saved');
    render();
    return;
  }
  if (action === 'timer-step') {
    if (!state.timer) return;
    state.timer.endsAt += Number(button.dataset.dir) * 1000;
    if (state.timer.endsAt < Date.now()) state.timer.endsAt = Date.now();
    const left = Math.max(0, Math.round((state.timer.endsAt - Date.now()) / 1000));
    const el = document.querySelector('[data-testid="rest-remaining"]');
    if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    return;
  }
  if (action === 'timer-skip') {
    state.timer = null;
    render();
    return;
  }
  if (action === 'week-shift') {
    const cursor = state.weekCursor || todayISO();
    state.weekCursor = addDays(cursor, Number(button.dataset.dir) * 7);
    render();
    return;
  }
  if (action === 'export-json') {
    state.settings.lastBackupAt = new Date().toISOString();
    await saveSettings({});
    download(
      `daizuke-backup-${todayISO()}.json`,
      serializeBackup(state, state.settings.lastBackupAt),
      'application/json',
    );
    flash('Exported. Check that the file downloaded. Export again if you do not see it.');
    render();
    return;
  }
  if (action === 'export-training') {
    download(`daizuke-training-${todayISO()}.csv`, trainingCsv(state.sessions), 'text/csv;charset=utf-8');
    return;
  }
  if (action === 'export-body') {
    download(`daizuke-body-${todayISO()}.csv`, bodyCsv(state.body), 'text/csv;charset=utf-8');
    return;
  }
  if (action === 'export-nutrition') {
    download(`daizuke-nutrition-${todayISO()}.csv`, nutritionCsv(state.foodEntries, state.body, (date) => dayTypeForDate(date)), 'text/csv;charset=utf-8');
    return;
  }
  if (await foodAction(action, button)) return;
  if (action === 'sync-test') {
    if (!syncReady()) {
      showError('Add the URL and token first');
      return;
    }
    try {
      await postSync(state.sync.url, state.sync.token, { ping: true });
      state.sync.lastError = '';
      flash('Connected');
      renderBackground();
    } catch (error) {
      state.sync.lastError = error?.message || 'Sync failed';
      showError(state.sync.lastError);
    }
    return;
  }
  if (action === 'sync-now') {
    clearTimeout(syncTimer);
    await flushSync();
    return;
  }
  if (action === 'sync-all') {
    await uploadEverything();
    return;
  }
  if (action === 'undo-restore') {
    const snapshot = await db.kvGet('beforeRestore');
    if (!snapshot?.settings) {
      showError('No copy from before the import');
      return;
    }
    state.restoring = true;
    render();
    try {
      await db.replaceAll(db.snapshotToPayload(snapshot), { recordUndo: false });
    } catch (error) {
      state.restoring = false;
      showError(error?.message || 'Could not undo');
      return;
    }
    const payload = db.snapshotToPayload(snapshot);
    state.restoring = false;
    state.settings = payload.settings;
    state.versions = payload.versions;
    state.assignments = payload.assignments;
    state.sessions = payload.sessions;
    state.body = payload.body;
    state.foods = payload.foods;
    state.foodEntries = payload.foodEntries;
    state.days = payload.days;
    state.nutritionVersions = payload.nutritionVersions;
    state.nutritionDraft = null;
    state.ephemeral = null;
    state.openLogId = null;
    state.editor = null;
    flash('Restored the copy from before the import');
    location.hash = '#/today';
    render();
    return;
  }
  if (action === 'pick-import') {
    document.getElementById('import-file')?.click();
    return;
  }
  if (action === 'install-app' && state.installEvent) {
    state.installEvent.prompt();
    return;
  }
  if (action === 'ask-delete-session') {
    const id = button.dataset.logId;
    ask('Delete this session?', 'Sets in this session leave history and the next target.', 'Delete', async () => {
      try {
        await db.deleteSession(id);
      } catch {
        showError('Could not delete the session');
        return;
      }
      state.sessions = state.sessions.filter((session) => session.id !== id);
      if (state.ephemeral?.id === id) state.ephemeral = null;
      if (state.openLogId === id) state.openLogId = null;
      location.hash = '#/history';
      render();
    });
    return;
  }
  if (action === 'ask-reload-seed') {
    ask('Load the starter programme?', 'This adds a new version from programme.json. History stays.', 'Load', async () => {
      await reloadSeed();
    });
    return;
  }
  if (action === 'save-programme') await saveEditor();
  if (action === 'discard-programme') {
    state.editor = null;
    initEditor();
    flash('Edits discarded');
    render();
    return;
  }
  if (!state.editor) return;
  const editor = state.editor;
  const plan = draftPlan();
  const session = draftSession();
  if (action === 'editor-plan') {
    editor.planId = button.dataset.planId;
    editor.sessionId = draftPlan()?.sessions[0]?.id || null;
    editor.slotId = null;
    render();
    return;
  }
  if (action === 'editor-session') {
    editor.sessionId = button.dataset.sessionId;
    editor.slotId = null;
    render();
    return;
  }
  if (action === 'plan-count' && plan) {
    plan.plannedSessions = Math.max(1, Math.min(7, Number(plan.plannedSessions) + Number(button.dataset.dir)));
    render();
    return;
  }
  if (action === 'ramp-step') {
    editor.rampInWeeks = Math.max(0, Math.min(8, Number(editor.rampInWeeks) + Number(button.dataset.dir)));
    render();
    return;
  }
  if (action === 'add-cut' && plan) {
    const id = (editor.newCut || '').trim();
    if (id && !(plan.timeShortCutOrder || []).includes(id)) {
      plan.timeShortCutOrder = [...(plan.timeShortCutOrder || []), id];
    }
    editor.newCut = '';
    render();
    return;
  }
  if (action === 'move-cut' && plan) {
    plan.timeShortCutOrder = moveItem(plan.timeShortCutOrder || [], Number(button.dataset.index), Number(button.dataset.dir));
    render();
    return;
  }
  if (action === 'delete-cut' && plan) {
    plan.timeShortCutOrder = (plan.timeShortCutOrder || []).filter((_, index) => index !== Number(button.dataset.index));
    render();
    return;
  }
  if (action === 'add-session' && plan) {
    const created = {
      id: uid('sess'),
      name: 'New session',
      dayName: 'Mon',
      weekday: 1,
      warmup: null,
      slots: [],
    };
    plan.sessions.push(created);
    editor.sessionId = created.id;
    editor.slotId = null;
    render();
    return;
  }
  if (action === 'add-plan') {
    const created = {
      id: uid('plan'),
      name: 'New plan',
      plannedSessions: 3,
      timeShortCutOrder: [],
      sessions: [],
    };
    editor.plans.push(created);
    editor.planId = created.id;
    editor.sessionId = null;
    editor.slotId = null;
    render();
    return;
  }
  if (action === 'move-session' && plan && session) {
    const index = plan.sessions.findIndex((item) => item.id === session.id);
    plan.sessions = moveItem(plan.sessions, index, Number(button.dataset.dir));
    render();
    return;
  }
  if (action === 'ask-delete-session-def' && plan && session) {
    ask('Remove this session from the plan?', 'History for these exercises stays.', 'Delete', async () => {
      plan.sessions = plan.sessions.filter((item) => item.id !== session.id);
      editor.sessionId = plan.sessions[0]?.id || null;
      editor.slotId = null;
      render();
    });
    return;
  }
  if (action === 'add-slot' && session) {
    const created = {
      id: uid('slot'),
      exerciseId: editor.exerciseLibrary[0]?.id || '',
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      superset: null,
      timeShortGroup: null,
    };
    session.slots.push(created);
    editor.slotId = created.id;
    render();
    document.querySelector('.slot-edit')?.scrollIntoView({ block: 'start' });
    return;
  }
  if (action === 'edit-slot') {
    editor.slotId = button.dataset.slotId;
    render();
    document.querySelector('.slot-edit')?.scrollIntoView({ block: 'start' });
    return;
  }
  if (action === 'close-slot') {
    editor.slotId = null;
    editor.creating = null;
    render();
    return;
  }
  if (action === 'move-slot' && session) {
    session.slots = moveItem(session.slots, Number(button.dataset.index), Number(button.dataset.dir));
    render();
    return;
  }
  if (action === 'delete-slot' && session) {
    session.slots = session.slots.filter((slot) => slot.id !== editor.slotId);
    editor.slotId = null;
    render();
    return;
  }
  if (action === 'start-create') {
    editor.creating = {
      name: '',
      tracking: 'load',
      primaryMuscle: 'chest',
      loadStepKg: '',
      assistStepKg: '',
      coachNote: '',
    };
    render();
    return;
  }
  if (action === 'cancel-create') {
    editor.creating = null;
    render();
    return;
  }
  if (action === 'create-exercise') {
    const slot = draftSlot();
    const creating = editor.creating;
    if (!slot || !creating) return;
    const id = uniqueId(creating.name || 'exercise', new Set(editor.exerciseLibrary.map((item) => item.id)));
    const exercise = {
      id,
      name: (creating.name || 'Exercise').trim() || 'Exercise',
      tracking: creating.tracking || 'load',
      primaryMuscle: creating.primaryMuscle || 'chest',
      coachNote: creating.coachNote || '',
    };
    const loadStep = parseNum(creating.loadStepKg);
    const assistStep = parseNum(creating.assistStepKg);
    if (loadStep != null) exercise.loadStepKg = loadStep;
    if (assistStep != null) exercise.assistStepKg = assistStep;
    editor.exerciseLibrary.push(exercise);
    slot.exerciseId = id;
    editor.creating = null;
    render();
    return;
  }
  if (action === 'add-variant') {
    const exercise = editor.exerciseLibrary.find((item) => item.id === draftSlot()?.exerciseId);
    const name = (editor.newVariant || '').trim();
    if (!exercise || !name) return;
    exercise.variants = exercise.variants || [];
    exercise.variants.push({
      id: uniqueId(name, new Set(exercise.variants.map((item) => item.id))),
      name,
    });
    editor.newVariant = '';
    render();
    return;
  }
  if (action === 'remove-variant') {
    const exercise = editor.exerciseLibrary.find((item) => item.id === draftSlot()?.exerciseId);
    if (!exercise?.variants) return;
    exercise.variants = exercise.variants.filter((item) => item.id !== button.dataset.variantId);
    render();
  }
}

async function saveEditor() {
  const editor = state.editor;
  if (!editor) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(editor.effectiveFrom || '')) {
    flash('Pick an effective date first');
    render();
    return;
  }
  const nameProblems = programmeNameProblems(editor.plans, editor.exerciseLibrary);
  if (nameProblems.length) {
    showError(nameProblems.join('\n'));
    return;
  }
  const version = {
    id: uid('ver'),
    effectiveFrom: editor.effectiveFrom,
    createdAt: new Date().toISOString(),
    source: 'edit',
    plans: clone(editor.plans),
    exerciseLibrary: clone(editor.exerciseLibrary),
    rampInWeeks: Number(editor.rampInWeeks) || 0,
    rampNote: editor.rampNote || RAMP_NOTE,
  };
  state.versions.push(version);
  await saveProgrammeKv();
  state.editor = null;
  state.ephemeral = null;
  if (state.openLogId && !state.sessions.some((session) => session.id === state.openLogId)) {
    state.openLogId = null;
  }
  flash('Version saved');
  render();
}

async function reloadSeed() {
  const response = await fetch(new URL('../programme.json', import.meta.url));
  if (!response.ok) throw new Error('seed');
  const seed = await response.json();
  state.versions.push({
    id: uid('ver'),
    effectiveFrom: defaultEffectiveDate(todayISO(), state.settings.startDate),
    createdAt: new Date().toISOString(),
    source: 'seed',
    plans: seed.plans,
    exerciseLibrary: seed.exerciseLibrary,
    rampInWeeks: seed.rampInWeeks,
    rampNote: seed.rampNote || RAMP_NOTE,
  });
  await saveProgrammeKv();
  state.editor = null;
  state.ephemeral = null;
  flash('Starter programme loaded');
  render();
}

async function onImport(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  download(
    `daizuke-backup-before-import-${todayISO()}.json`,
    serializeBackup(state, new Date().toISOString()),
    'application/json',
  );
  const text = await file.text();
  let parsed;
  try {
    parsed = parseBackup(text);
  } catch (error) {
    state.restoreError = error.message || 'Import failed. Your data is still here';
    render();
    return;
  }
  state.restoreError = '';
  const preview = summarizeBackup(parsed);
  ask('Check the file before import', 'The file that just downloaded is the safe copy. Undo on this phone keeps only the latest one.', 'Import', async () => {
    state.restoring = true;
    render();
    try {
      await db.replaceAll(parsed);
    } catch (error) {
      state.restoring = false;
      state.restoreError = error?.message || 'Import failed. Your data is still here';
      render();
      return;
    }
    state.restoring = false;
    state.hasUndo = true;
    state.settings = parsed.settings;
    state.versions = parsed.versions;
    state.assignments = parsed.assignments;
    state.sessions = parsed.sessions;
    state.body = parsed.body;
    state.foods = parsed.foods || [];
    state.foodEntries = parsed.foodEntries || [];
    state.days = parsed.days || [];
    state.nutritionVersions = parsed.nutritionVersions || [];
    state.nutritionDraft = null;
    state.ephemeral = null;
    state.openLogId = null;
    state.editor = null;
    flash('Restored');
    location.hash = '#/today';
    render();
  });
  if (state.confirm) state.confirm.preview = preview;
  render();
}

function stopScan() {
  if (state.scanTimer) clearInterval(state.scanTimer);
  state.scanTimer = null;
  state.scanStream?.getTracks?.().forEach((track) => track.stop());
  state.scanStream = null;
  state.scanning = false;
}

function entryFromDraft(draft, { foodId = null, multiplier = 1 } = {}) {
  const date = state.foodDate || todayISO();
  return {
    id: uid('meal'),
    date,
    meal: Number(state.foodMeal) || 1,
    foodId,
    name: (draft.name || 'Quick meal').trim() || 'Quick meal',
    multiplier,
    kcal: scaledAmount(draft.kcal, multiplier),
    proteinG: scaledAmount(draft.proteinG, multiplier),
    carbsG: scaledAmount(draft.carbsG, multiplier),
    fatG: scaledAmount(draft.fatG, multiplier),
    fibreG: scaledAmount(draft.fibreG, multiplier),
    estimated: !!state.foodEstimated,
    shellfish: !!draft.shellfish,
  };
}

async function commitEntry(entry) {
  try {
    await db.putFoodEntry(entry);
  } catch {
    showError('Could not save food');
    return;
  }
  state.foodEntries.push(entry);
  const frozen = freezeFoodDay(entry.date, state.ctx?.plan, state.nutritionVersions, state.days);
  try {
    await db.putDay(frozen);
    const index = state.days.findIndex((day) => day.date === entry.date);
    if (index >= 0) state.days[index] = frozen;
    else state.days.push(frozen);
  } catch {
    showError('Could not save the day type');
  }
  state.foodDraft = null;
  location.hash = '#/food';
  flash('Saved');
  render();
}

function askShellfish(entry) {
  ask('Shellfish', `${entry.name} is flagged for shrimp, shellfish, crab, oyster sauce, or shrimp paste. Log it anyway?`, 'Log it', async () => {
    await commitEntry(entry);
  });
  state.confirm.kind = 'shellfish';
  render();
}

async function foodAction(action, button) {
  if (action === 'chart-metric') {
    const key = `${state.route.id || ''}:${state.route.variant || ''}`;
    state.chartMetricFor = { ...(state.chartMetricFor || {}), [key]: button.dataset.metric };
    render();
    return true;
  }
  if (action === 'pick-meal') {
    state.foodMeal = Number(button.dataset.meal) || 1;
    render();
    return true;
  }
  if (action === 'set-day-type') {
    const date = state.foodDate || todayISO();
    const day = retargetFoodDay(date, button.dataset.dayType, state.nutritionVersions);
    try {
      await db.putDay(day);
    } catch {
      showError('Could not save the day type');
      return true;
    }
    const index = state.days.findIndex((item) => item.date === date);
    if (index >= 0) state.days[index] = day;
    else state.days.push(day);
    render();
    return true;
  }
  if (action === 'save-nutrition') {
    const draft = state.nutritionDraft;
    if (!draft?.effectiveFrom) return true;
    const version = {
      id: uid('nut'),
      effectiveFrom: draft.effectiveFrom,
      trainingKcal: Number(draft.trainingKcal),
      restKcal: Number(draft.restKcal),
      proteinG: Number(draft.proteinG),
      proteinOnTargetG: Number(draft.proteinOnTargetG),
      fatMinG: Number(draft.fatMinG),
      fatMaxG: Number(draft.fatMaxG),
      fibreMinG: Number(draft.fibreMinG),
      fibreMaxG: Number(draft.fibreMaxG),
      createdAt: new Date().toISOString(),
      source: 'edit',
    };
    const problems = validateNutritionVersion(version);
    if (problems.length) {
      showError(problems.join('\n'));
      return true;
    }
    const nextVersions = [...state.nutritionVersions, version];
    try {
      await db.kvSet('nutrition', { versions: nextVersions });
    } catch {
      showError('Could not save food targets');
      return true;
    }
    state.nutritionVersions = nextVersions;
    state.nutritionDraft = { ...version };
    flash('Targets saved');
    render();
    return true;
  }
  if (action === 'save-food') {
    const draft = ensureFoodDraft();
    if (draft.kcal == null || draft.proteinG == null || !(draft.name || '').trim()) {
      flash('Enter a name, calories, and protein');
      render();
      return true;
    }
    const food = {
      id: uid('food'),
      name: draft.name.trim(),
      kcal: draft.kcal,
      proteinG: draft.proteinG,
      carbsG: draft.carbsG,
      fatG: draft.fatG,
      fibreG: draft.fibreG,
      shellfish: !!draft.shellfish,
      barcode: draft.barcode || '',
    };
    state.foods.push(food);
    await enqueue(() => db.putFood(food));
    state.foodDraft = null;
    location.hash = '#/food/foods';
    flash('Saved');
    return true;
  }
  if (action === 'log-food') {
    const food = state.foods.find((item) => item.id === button.dataset.foodId);
    if (!food) return true;
    const multiplier = Number(button.dataset.multiplier) || 1;
    const entry = entryFromDraft(food, { foodId: food.id, multiplier });
    entry.name = food.name;
    if (food.shellfish) askShellfish(entry);
    else await commitEntry(entry);
    return true;
  }
  if (action === 'save-quick' || action === 'log-barcode') {
    const draft = ensureFoodDraft();
    if (draft.kcal == null || draft.proteinG == null) {
      flash('Enter calories and protein');
      render();
      return true;
    }
    const entry = entryFromDraft(draft);
    if (draft.shellfish) askShellfish(entry);
    else await commitEntry(entry);
    return true;
  }
  if (action === 'save-barcode-food') {
    return foodAction('save-food', button);
  }
  if (action === 'delete-entry') {
    const id = button.dataset.entryId;
    try {
      await db.deleteFoodEntry(id);
    } catch {
      showError('Could not delete the food');
      return true;
    }
    state.foodEntries = state.foodEntries.filter((entry) => entry.id !== id);
    render();
    return true;
  }
  if (action === 'lookup-barcode') {
    await lookupBarcode(ensureFoodDraft().barcode);
    return true;
  }
  if (action === 'start-scan') {
    await startBarcodeScan();
    return true;
  }
  if (action === 'stop-scan') {
    stopScan();
    render();
    return true;
  }
  return false;
}

async function lookupBarcode(code) {
  const cleaned = String(code || '').replace(/\s/g, '');
  if (!cleaned) {
    state.barcodeMessage = 'Enter the barcode digits first';
    render();
    return;
  }
  if (navigator.onLine === false) {
    state.barcodeMessage = 'Offline. Enter calories and protein yourself.';
    render();
    return;
  }
  try {
    const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleaned)}.json?fields=product_name,product_name_th,nutriments,allergens_tags`);
    const json = await response.json();
    const product = productFromOff(json);
    if (!product || product.kcal == null) {
      state.barcodeMessage = 'Not found. Enter calories and protein yourself.';
      renderBackground();
      return;
    }
    state.foodDraft = { ...ensureFoodDraft(), ...product, barcode: cleaned };
    state.barcodeMessage = product.basis === '100g' ? 'Per 100 g' : 'Per serving';
  } catch {
    state.barcodeMessage = 'Lookup failed. Enter calories and protein yourself.';
  }
  renderBackground();
}

async function startBarcodeScan() {
  if (!('BarcodeDetector' in window)) {
    state.barcodeMessage = 'This phone cannot scan with the camera. Type the barcode.';
    render();
    return;
  }
  try {
    stopScan();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    state.scanStream = stream;
    state.scanning = true;
    renderBackground();
    const video = document.querySelector('[data-testid="barcode-video"]');
    if (!video) return;
    video.srcObject = stream;
    await video.play();
    const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
    state.scanTimer = setInterval(async () => {
      if (!state.scanning) return;
      try {
        const codes = await detector.detect(video);
        if (codes[0]?.rawValue) {
          const found = codes[0].rawValue;
          stopScan();
          ensureFoodDraft().barcode = found;
          await lookupBarcode(found);
        }
      } catch {
        // A frame can fail before the camera is ready.
      }
    }, 500);
  } catch {
    stopScan();
    state.barcodeMessage = 'Could not open the camera. Type the barcode.';
    renderBackground();
  }
}

function parseRoute() {
  const parts = (location.hash || '#/today').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const name = parts[0] || 'today';
  if (name === 'history' && parts[1]) return { name: 'session', id: parts[1] };
  if (name === 'exercise' && parts[1]) return { name: 'exercise', id: parts[1], variant: parts[2] || null };
  if (name === 'food') return { name: 'food', panel: parts[1] || 'home' };
  if (['today', 'history', 'week', 'body', 'settings', 'programme', 'food'].includes(name)) return { name };
  return { name: 'today' };
}

function detectStandalone() {
  state.standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.navigator.standalone === true;
}

async function requestPersist() {
  try {
    if (!navigator.storage?.persist) {
      state.persistGranted = false;
      return;
    }
    state.persistGranted = await navigator.storage.persist();
  } catch {
    state.persistGranted = false;
  }
}

/** If the phone still has the original empty spare plan and no later edit, copy the current seed in. */
async function migrateStoredProgramme(programme) {
  let seedLibrary = [];
  try {
    const response = await fetch(new URL('../programme.json', import.meta.url));
    if (response.ok) {
      const seed = await response.json();
      seedLibrary = seed.exerciseLibrary || [];
    }
  } catch {
    seedLibrary = [];
  }
  let changed = false;
  for (const version of programme.versions || []) {
    if (applyProgrammeMigration(version, seedLibrary)) changed = true;
  }
  if (changed) await db.kvSet('programme', programme);
}

async function refreshUntouchedSeed(programme) {
  const versions = programme.versions || [];
  if (versions.length !== 1 || versions[0].source !== 'seed') return;
  const spare = versions[0].plans?.find((plan) => plan.id === 'full-body-3');
  if (!spare || (spare.sessions && spare.sessions.length > 0)) return;
  try {
    const response = await fetch(new URL('../programme.json', import.meta.url));
    if (!response.ok) return;
    const seed = await response.json();
    const fresh = seed.plans?.find((plan) => plan.id === 'full-body-3');
    if (!fresh?.sessions?.length) return;
    versions[0].plans = seed.plans;
    versions[0].exerciseLibrary = seed.exerciseLibrary;
    versions[0].rampInWeeks = seed.rampInWeeks;
    versions[0].rampNote = seed.rampNote || versions[0].rampNote;
    await db.kvSet('programme', programme);
  } catch {
    // Offline: keep the stored seed until the next online open.
  }
}

async function boot() {
  detectStandalone();
  state.route = parseRoute();
  render();
  try {
    let programme = await db.kvGet('programme');
    let settings = await db.kvGet('settings');
    if (!programme || !settings) {
      const response = await fetch(new URL('../programme.json', import.meta.url));
      if (!response.ok) throw new Error('Could not load the starter programme. The first open needs to be online.');
      const seed = await response.json();
      const now = new Date().toISOString();
      if (!programme) {
        programme = createSeedState(seed, now);
        await db.kvSet('programme', programme);
      }
      if (!settings) {
        settings = createSeedSettings(seed);
        await db.kvSet('settings', settings);
      }
    } else {
      await refreshUntouchedSeed(programme);
      await migrateStoredProgramme(programme);
    }
    state.versions = programme.versions || [];
    state.assignments = programme.assignments || [];
    state.settings = settings;
    state.sessions = await db.allSessions();
    try {
      const seedResponse = await fetch(new URL('../programme.json', import.meta.url));
      if (seedResponse.ok) {
        const seed = await seedResponse.json();
        const localized = localizeStoredCopy(programme, state.sessions, seed);
        if (localized.changedProgramme) await db.kvSet('programme', programme);
        for (const session of localized.sessions) await db.putSession(session);
      }
    } catch {
      // Keep the stored copy if the seed cannot be read offline.
    }
    state.body = await db.allBody();
    state.hasUndo = Boolean(await db.kvGet('beforeRestore'));
    state.sync = { url: '', token: '', lastOkAt: '', lastError: '', ...(await db.kvGet('sync') || {}) };
    state.syncPending = await db.outboxCount();
    state.foods = await db.allFoods();
    state.foodEntries = await db.allFoodEntries();
    state.days = await db.allDays();
    const nutrition = await db.kvGet('nutrition');
    state.nutritionVersions = nutrition?.versions?.length ? nutrition.versions : [defaultNutritionVersion()];
    if (!nutrition?.versions?.length) await db.kvSet('nutrition', { versions: state.nutritionVersions });
    if (state.settings.muscleLow == null || state.settings.muscleHigh == null) {
      state.settings = { muscleLow: 8, muscleHigh: 20, ...state.settings };
      await db.kvSet('settings', state.settings);
    }
    state.ready = true;
    state.bodyDate = todayISO();
    state.weekCursor = todayISO();
  } catch (error) {
    state.error = error?.message || 'Could not open your data';
    state.ready = true;
  }
  render();
  requestPersist();
  scheduleSync(1000);
  if ('serviceWorker' in navigator) {
    const scope = new URL('../', import.meta.url);
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), { scope: scope.href }).catch(() => {});
  }
}

document.addEventListener('submit', (event) => event.preventDefault());

document.addEventListener('click', (event) => {
  onClick(event).catch((error) => {
    console.error(error);
    flash('That did not work');
  });
});

document.addEventListener('input', (event) => {
  const el = event.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
  if (el.dataset.logId && el.dataset.field) {
    const { log, set } = findSet(el.dataset.logId, el.dataset.slotId, el.dataset.setNo);
    if (!log || !set || set.confirmed) return;
    if (el.dataset.field === 'notes') set.notes = el.value;
    else set[el.dataset.field] = parseNum(el.value);
    persistLog(log).catch(() => flash('Could not save'));
    return;
  }
  if (el.dataset.edit) applyEdit(el, { renderNow: false });
});

document.addEventListener('change', (event) => {
  const el = event.target;
  if (el?.id === 'import-file') {
    onImport(event).catch(() => flash('Import failed'));
    return;
  }
  if (el?.dataset?.edit) {
    const edit = el.dataset.edit;
    const renderNow = el.tagName === 'SELECT' || el.type === 'date' || el.type === 'checkbox' || edit.startsWith('body-');
    applyEdit(el, { renderNow });
  }
});

window.addEventListener('hashchange', () => {
  state.route = parseRoute();
  state.sheet = null;
  if (state.route.panel === 'home' || state.route.name !== 'food') state.foodDraft = null;
  render();
});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  state.installEvent = event;
  renderBackground();
});

document.addEventListener('focusout', () => {
  if (!renderAfterFocus) return;
  setTimeout(() => {
    if (!renderAfterFocus) return;
    if (typingField()) return;
    renderAfterFocus = false;
    render();
  }, 40);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshClock();
});
window.addEventListener('focus', () => refreshClock());
window.addEventListener('online', () => { flushSync(); });

document.addEventListener('pointerdown', () => {
  if (state.persistGranted === false) requestPersist();
}, { once: true });

setInterval(() => {
  if (!state.timer) return;
  const el = document.querySelector('[data-testid="rest-remaining"]');
  if (!el) return;
  const left = Math.max(0, Math.round((state.timer.endsAt - Date.now()) / 1000));
  el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  document.querySelector('[data-testid="rest-timer"]')?.classList.toggle('is-done', left === 0);
}, 250);

boot();
