import { addDays, daysBetween, programmeWeekStart, weekdayMon1 } from './dates.js';
import { roundKg } from './util.js';

export const RAMP_NOTE = 'stop every set with 2-3 reps in reserve';

/**
 * Ramp-in drops one set when the prescription is 3 or more.
 * 4 → 3, 3 → 2, 2 stays 2, 1 stays 1.
 */
export function rampSetCount(prescribed) {
  const n = Number(prescribed) || 0;
  if (n >= 3) return n - 1;
  return n;
}

export function isRampWeek(week, rampInWeeks = 2) {
  return week >= 1 && week <= rampInWeeks;
}

export function workingSetCount(prescribed, week, rampInWeeks = 2) {
  if (isRampWeek(week, rampInWeeks)) return rampSetCount(prescribed);
  return prescribed;
}

function numOr(value, fallback) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Dumbbells step 2 kg unless the exercise has its own step. Other equipment uses the settings default. */
export function loadStepFor(exercise, defaults) {
  if (exercise?.loadStepKg != null && exercise.loadStepKg !== '') return Number(exercise.loadStepKg);
  if (exercise?.equipment === 'dumbbell') return 2;
  return numOr(defaults?.loadStepKg, 2.5);
}

/**
 * Fill missing dumbbell steps and library fields from the seed.
 * A step the user already set (including lateral raise at 1 kg) stays. Logged sessions are not touched.
 */
export function applyProgrammeMigration(version, seedLibrary) {
  let changed = false;
  const seedById = new Map((seedLibrary || []).map((exercise) => [exercise.id, exercise]));
  for (const exercise of version?.exerciseLibrary || []) {
    const seed = seedById.get(exercise.id);
    if (!seed) continue;
    if (!exercise.equipment && seed.equipment) {
      exercise.equipment = seed.equipment;
      changed = true;
    }
    if (seed.equipment === 'dumbbell' && (exercise.loadStepKg == null || exercise.loadStepKg === '') && seed.loadStepKg != null) {
      exercise.loadStepKg = seed.loadStepKg;
      changed = true;
    }
    if (!exercise.secondaryMuscle && seed.secondaryMuscle) {
      exercise.secondaryMuscle = seed.secondaryMuscle;
      changed = true;
    }
    if ((!exercise.progressionHints || !exercise.progressionHints.length) && seed.progressionHints?.length) {
      exercise.progressionHints = seed.progressionHints.slice();
      changed = true;
    }
    if ((exercise.timeStepSeconds == null || exercise.timeStepSeconds === '') && seed.timeStepSeconds != null) {
      exercise.timeStepSeconds = seed.timeStepSeconds;
      changed = true;
    }
  }
  return changed;
}

export function canConfirmSet(set, tracking) {
  if (!set) return false;
  if (tracking === 'seconds') {
    const seconds = Number(set.seconds);
    return set.seconds != null && set.seconds !== '' && Number.isFinite(seconds) && seconds > 0;
  }
  const reps = Number(set.reps);
  return set.reps != null && set.reps !== '' && Number.isInteger(reps) && reps > 0;
}

function setHasWork(set) {
  return canConfirmSet(set, 'reps') || canConfirmSet(set, 'seconds');
}

export function confirmedSets(sets) {
  return (sets || []).filter((set) => set && set.confirmed === true && setHasWork(set));
}

function metricOf(set, tracking) {
  if (tracking === 'seconds') return set.seconds;
  return set.reps;
}

function hitTop(set, tracking, repsMax) {
  const value = metricOf(set, tracking);
  return value != null && Number(value) >= Number(repsMax);
}

function blankRow(exercise) {
  if (exercise.tracking === 'seconds') {
    return { loadKg: null, assistKg: null, reps: null, seconds: exercise.repsMin };
  }
  return { loadKg: null, assistKg: null, reps: exercise.repsMin, seconds: null };
}

function rowFrom(prev, exercise) {
  if (!prev) return blankRow(exercise);
  return {
    loadKg: prev.loadKg ?? null,
    assistKg: prev.assistKg ?? null,
    reps: exercise.tracking === 'seconds' ? null : (prev.reps ?? exercise.repsMin),
    seconds: exercise.tracking === 'seconds' ? (prev.seconds ?? exercise.repsMin) : null,
  };
}

function prefillHold(count, lastSets, exercise) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const prev = lastSets[i] || lastSets[lastSets.length - 1];
    rows.push(rowFrom(prev, exercise));
  }
  return rows;
}

function prefillLoad(count, lastSets, step, repsMin) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const prev = lastSets[i] || lastSets[lastSets.length - 1];
    const base = prev?.loadKg ?? 0;
    rows.push({
      loadKg: roundKg(base + step),
      assistKg: null,
      reps: repsMin,
      seconds: null,
    });
  }
  return rows;
}

function prefillAssist(count, lastSets, step, repsMin) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const prev = lastSets[i] || lastSets[lastSets.length - 1];
    const base = prev?.assistKg ?? 0;
    rows.push({
      loadKg: null,
      assistKg: Math.max(0, roundKg(base - step)),
      reps: repsMin,
      seconds: null,
    });
  }
  return rows;
}

/**
 * Target for the next time this exercise (and variant) is performed.
 * history items are oldest → newest. Each item: { sets, repsMax, prescribedSets }.
 * A set counts only when confirmed === true.
 * Double progression starts the week after ramp-in (week 3 when rampInWeeks is 2).
 */
export function nextTarget({ exercise, history = [], week, rampInWeeks = 2, defaults }) {
  const tracking = exercise.tracking;
  const ramp = isRampWeek(week, rampInWeeks);
  const setCount = workingSetCount(exercise.sets, week, rampInWeeks);
  const last = [...history].reverse().find((item) => confirmedSets(item.sets).length > 0) || null;
  const lastSets = last ? confirmedSets(last.sets) : [];

  const base = {
    setCount,
    ramp,
    note: ramp ? (exercise.rampNote || RAMP_NOTE) : '',
    tracking,
    repsMin: exercise.repsMin,
    repsMax: exercise.repsMax,
    progressed: false,
    reason: last ? 'hold' : 'first',
    loadKg: null,
    assistKg: null,
    stepKg: null,
  };

  if (!last) {
    return { ...base, prefill: Array.from({ length: setCount }, () => blankRow(exercise)) };
  }

  const lastLoad = lastSets[lastSets.length - 1].loadKg ?? null;
  const lastAssist = lastSets[lastSets.length - 1].assistKg ?? null;
  const threshold = last.repsMax ?? exercise.repsMax;
  const required = last.prescribedSets ?? lastSets.length;
  const allTop = lastSets.length >= required && lastSets.every((set) => hitTop(set, tracking, threshold));
  // Double progression starts the first week after ramp-in. Week 0 (before the start date) does not progress.
  const progressionOn = week > rampInWeeks;

  const bodyweight = tracking === 'reps' || tracking === 'seconds';
  if (progressionOn && allTop && bodyweight) {
    const hints = exercise.progressionHints || [];
    const step = Number(exercise.timeStepSeconds) || 0;
    const sameCeiling = last.repsMax == null || Number(last.repsMax) === Number(exercise.repsMax);
    let repsMin = exercise.repsMin;
    let repsMax = exercise.repsMax;
    let nextSeconds = null;
    let advance = null;
    if (tracking === 'seconds' && step > 0 && sameCeiling) {
      repsMin = Number(exercise.repsMin) + step;
      repsMax = Number(exercise.repsMax) + step;
      nextSeconds = repsMax;
      advance = { exerciseId: exercise.id, repsMin, repsMax };
    } else if (tracking === 'seconds' && step > 0) {
      nextSeconds = Number(exercise.repsMax);
    }
    return {
      ...base,
      repsMin,
      repsMax,
      progressed: true,
      reason: 'add-difficulty',
      progressionHints: hints,
      nextSeconds,
      advance,
      prefill: tracking === 'seconds' && nextSeconds != null
        ? Array.from({ length: setCount }, () => ({ loadKg: null, assistKg: null, reps: null, seconds: nextSeconds }))
        : prefillHold(setCount, lastSets, exercise),
    };
  }

  if (progressionOn && allTop && tracking === 'load') {
    const step = loadStepFor(exercise, defaults);
    const loadKg = roundKg((lastLoad ?? 0) + step);
    return {
      ...base,
      progressed: true,
      reason: 'add-load',
      stepKg: step,
      loadKg,
      prefill: prefillLoad(setCount, lastSets, step, exercise.repsMin),
    };
  }

  if (progressionOn && allTop && tracking === 'assist') {
    const step = numOr(exercise.assistStepKg, defaults.assistStepKg);
    const nextAssist = Math.max(0, roundKg((lastAssist ?? 0) - step));
    if (nextAssist === roundKg(lastAssist ?? 0)) {
      return {
        ...base,
        reason: 'assist-floor',
        assistKg: nextAssist,
        prefill: prefillHold(setCount, lastSets, exercise),
      };
    }
    return {
      ...base,
      progressed: true,
      reason: 'reduce-assist',
      stepKg: step,
      assistKg: nextAssist,
      prefill: prefillAssist(setCount, lastSets, step, exercise.repsMin),
    };
  }

  let reason = 'add-reps';
  if (ramp) reason = 'ramp';
  else if (allTop) reason = 'top-hold';

  return {
    ...base,
    reason,
    loadKg: tracking === 'load' ? lastLoad : null,
    assistKg: tracking === 'assist' ? lastAssist : null,
    prefill: prefillHold(setCount, lastSets, exercise),
  };
}

export function historyForExercise(sessions, exerciseId, variantId = null) {
  const want = variantId || null;
  const out = [];
  for (const session of sessions || []) {
    for (const exercise of session.exercises || []) {
      if (exercise.exerciseId !== exerciseId) continue;
      const sets = confirmedSets(exercise.sets).filter((set) => (set.variantId || exercise.variantId || null) === want);
      if (!sets.length) continue;
      const got = sets[0].variantId || exercise.variantId || null;
      out.push({
        logId: session.id,
        date: session.date,
        updatedAt: session.updatedAt || '',
        sessionId: session.sessionId,
        sessionName: session.sessionName,
        planName: session.planName || '',
        sets,
        repsMin: exercise.repsMin,
        repsMax: exercise.repsMax,
        prescribedSets: exercise.setsPrescribed ?? exercise.prescribedSets ?? sets.length,
        exerciseName: exercise.name,
        variantId: got,
        variantName: exercise.variantName || '',
        tracking: exercise.tracking,
        primaryMuscle: exercise.primaryMuscle,
      });
    }
  }
  out.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1;
    return 0;
  });
  return out;
}

export function lastVariantId(sessions, exerciseId, cursor = {}) {
  const found = [];
  for (const session of sessions || []) {
    for (const exercise of session.exercises || []) {
      if (exercise.exerciseId !== exerciseId || !exercise.variantId) continue;
      if (!confirmedSets(exercise.sets).length) continue;
      found.push({
        variantId: exercise.variantId,
        date: session.date,
        updatedAt: session.updatedAt || '',
        logId: session.id,
      });
    }
  }
  const prior = found.filter((item) => {
    if (cursor.logId && item.logId === cursor.logId) return false;
    if (!cursor.date) return true;
    if (item.date < cursor.date) return true;
    if (item.date > cursor.date) return false;
    return item.updatedAt < (cursor.updatedAt || '');
  });
  prior.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.updatedAt < b.updatedAt ? -1 : 1;
  });
  return prior.length ? prior[prior.length - 1].variantId : null;
}

export function priorHistory(sessions, exerciseId, variantId, { logId, date, updatedAt = '' } = {}) {
  return historyForExercise(sessions, exerciseId, variantId).filter((item) => {
    if (logId && item.logId === logId) return false;
    if (!date) return true;
    if (item.date < date) return true;
    if (item.date > date) return false;
    return item.updatedAt < updatedAt;
  });
}

/** Replace the exercise a slot points at. History stays on the exercise id. */
export function swapExercise(slot, exerciseId) {
  return { ...slot, exerciseId };
}

/**
 * Groups named in cutOrder are removed in that order.
 * Within a group, programme order is kept.
 */
export function timeShortRemoved(exercises, cutOrder) {
  const removed = [];
  for (const group of cutOrder || []) {
    for (const exercise of exercises) {
      if (exercise.timeShortGroup === group) removed.push(exercise);
    }
  }
  return removed;
}

export function applyTimeShort(exercises, cutOrder, enabled) {
  if (!enabled) return exercises.slice();
  const cut = new Set(cutOrder || []);
  return exercises.filter((exercise) => !exercise.timeShortGroup || !cut.has(exercise.timeShortGroup));
}

export function versionEffectiveOn(versions, isoDate) {
  if (!versions?.length) return null;
  const eligible = versions.filter((version) => version.effectiveFrom <= isoDate);
  if (!eligible.length) {
    return versions.slice().sort(compareVersionAsc)[0];
  }
  return eligible.slice().sort(compareVersionDesc)[0];
}

function compareVersionDesc(a, b) {
  if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom < b.effectiveFrom ? 1 : -1;
  const ac = a.createdAt || '';
  const bc = b.createdAt || '';
  if (ac !== bc) return ac < bc ? 1 : -1;
  return 0;
}

function compareVersionAsc(a, b) {
  return compareVersionDesc(b, a);
}

export function resolveActivePlan(plans, assignments, iso, startDate) {
  const weekStart = programmeWeekStart(iso, startDate);
  const forwards = (assignments || [])
    .filter((item) => item.scope === 'forward' && item.weekStart <= weekStart)
    .sort(compareAssignment);
  let chosen = forwards.length ? forwards[forwards.length - 1] : null;
  if (!chosen) {
    const allForward = (assignments || [])
      .filter((item) => item.scope === 'forward')
      .sort(compareAssignment);
    chosen = allForward[0] || null;
  }
  const weekOnly = (assignments || [])
    .filter((item) => item.scope === 'week' && item.weekStart === weekStart)
    .sort(compareAssignment);
  if (weekOnly.length) chosen = weekOnly[weekOnly.length - 1];
  const plan = (plans || []).find((item) => item.id === chosen?.planId) || null;
  return {
    plan,
    assignment: chosen,
    plannedSessions: plan?.plannedSessions ?? 0,
    weekStart,
  };
}

function compareAssignment(a, b) {
  if (a.weekStart !== b.weekStart) return a.weekStart < b.weekStart ? -1 : 1;
  const ac = a.createdAt || '';
  const bc = b.createdAt || '';
  if (ac !== bc) return ac < bc ? -1 : 1;
  return 0;
}

/** Week-scoped switch replaces any previous week-only choice for that week. Forward adds a milestone. */
export function assignPlan(assignments, entry) {
  const next = {
    id: entry.id,
    weekStart: entry.weekStart,
    planId: entry.planId,
    scope: entry.scope,
    createdAt: entry.createdAt,
  };
  if (entry.scope === 'week') {
    const kept = (assignments || []).filter((item) => !(item.scope === 'week' && item.weekStart === entry.weekStart));
    return [...kept, next];
  }
  return [...(assignments || []), next];
}

export function backupIsStale(lastBackupAt, now, days = 7) {
  if (!lastBackupAt) return true;
  const then = new Date(lastBackupAt).getTime();
  const current = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(then) || !Number.isFinite(current)) return true;
  return current - then > days * 86400000;
}

export function sessionIsDone(session) {
  return (session.exercises || []).some((exercise) => confirmedSets(exercise.sets).length > 0);
}

export function loggedSetCount(session) {
  return (session?.exercises || []).reduce((sum, exercise) => sum + confirmedSets(exercise.sets).length, 0);
}

export function plannedSetCount(session) {
  return (session?.exercises || []).reduce((sum, exercise) => sum + (exercise.sets?.length || 0), 0);
}

/**
 * A session counts as finished for the week and for history when `finished` is true.
 * Legacy logs that never stored `finished` use the 50% rule: at least half the planned sets logged.
 * `finished: false` means the user chose Resume, so it is not finished until they finish again.
 * Editing a set never changes `finished`.
 */
export function sessionCountsForWeek(session) {
  if (!session) return false;
  if (session.finished === true) return true;
  if (session.finished === false) return false;
  const planned = plannedSetCount(session);
  if (!planned) return false;
  return loggedSetCount(session) / planned >= 0.5;
}

export function sessionHistoryStatus(session) {
  return sessionCountsForWeek(session) ? 'Finished' : 'In progress';
}

export function visibleSessionExercises(session) {
  const cut = new Set(session?.timeShort ? (session.timeShortCutOrder || []) : []);
  return (session?.exercises || []).filter((exercise) => !exercise.timeShortGroup || !cut.has(exercise.timeShortGroup));
}

export function everyVisibleSetLogged(session) {
  const exercises = visibleSessionExercises(session);
  let count = 0;
  for (const exercise of exercises) {
    for (const set of exercise.sets || []) {
      count += 1;
      if (set.confirmed !== true || !canConfirmSet(set, exercise.tracking)) return false;
    }
  }
  return count > 0;
}

/** Reopen a set for editing. Does not clear a finished session. */
export function reopenLoggedSet(session, set) {
  if (set) set.confirmed = false;
  return session;
}

export function resumeFinishedSession(session) {
  if (!session) return session;
  session.finished = false;
  session.finishedAt = null;
  return session;
}

export function pickTodaySession(savedToday, scheduledId) {
  const list = savedToday || [];
  const worked = list.filter((session) => sessionIsDone(session));
  if (worked.length) {
    const same = worked.find((session) => session.sessionId === scheduledId);
    if (same) return same;
    return worked.slice().sort((a, b) => ((a.updatedAt || '') < (b.updatedAt || '') ? 1 : -1))[0];
  }
  return list.find((session) => session.sessionId === scheduledId) || null;
}

export function programmeNameProblems(plans, library) {
  const problems = [];
  (plans || []).forEach((plan) => {
    (plan.sessions || []).forEach((session, index) => {
      if (!String(session?.name || '').trim()) problems.push(`Session name is empty (item ${index + 1} in ${plan.name || 'plan'})`);
    });
  });
  (library || []).forEach((exercise, index) => {
    if (!String(exercise?.name || '').trim()) problems.push(`Exercise name is empty (item ${index + 1})`);
  });
  return problems;
}

export function sessionDurationMinutes(session) {
  if (!session?.startedAt || !session?.finishedAt) return null;
  const ms = new Date(session.finishedAt).getTime() - new Date(session.startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.max(1, Math.round(ms / 60000));
}

export function openSessionIsStale(session, today) {
  return Boolean(session?.date && today && session.date < today);
}

export function defaultChartMetric(tracking) {
  if (tracking === 'reps' || tracking === 'seconds') return 'reps';
  return 'load';
}

export function nextOpenSet(exercises, current) {
  const flat = [];
  for (const exercise of exercises || []) {
    for (const set of exercise.sets || []) {
      flat.push({ slotId: exercise.slotId, setNo: set.setNo, confirmed: set.confirmed === true });
    }
  }
  const index = flat.findIndex((item) => item.slotId === current?.slotId && item.setNo === current?.setNo);
  const next = flat.slice(Math.max(0, index + 1)).find((item) => !item.confirmed);
  return next ? { slotId: next.slotId, setNo: next.setNo } : null;
}

export function hardSetsByMuscle(sessions, weekStart, weekEnd) {
  const counts = {};
  for (const session of sessions || []) {
    if (session.date < weekStart || session.date > weekEnd) continue;
    for (const exercise of session.exercises || []) {
      const n = confirmedSets(exercise.sets).length;
      if (!n) continue;
      if (exercise.primaryMuscle) counts[exercise.primaryMuscle] = (counts[exercise.primaryMuscle] || 0) + n;
      if (exercise.secondaryMuscle) {
        counts[exercise.secondaryMuscle] = (counts[exercise.secondaryMuscle] || 0) + n * 0.5;
      }
    }
  }
  for (const key of Object.keys(counts)) counts[key] = Math.round(counts[key] * 10) / 10;
  return counts;
}

export function sessionsDoneInWeek(sessions, weekStart, weekEnd) {
  return (sessions || []).filter((session) => (
    session.date >= weekStart
    && session.date <= weekEnd
    && sessionCountsForWeek(session)
  )).length;
}

export function moveItem(list, index, direction) {
  const nextIndex = index + direction;
  if (index < 0 || index >= list.length || nextIndex < 0 || nextIndex >= list.length) {
    return list.slice();
  }
  const next = list.slice();
  const [item] = next.splice(index, 1);
  next.splice(nextIndex, 0, item);
  return next;
}

export function plansFromVersion(version) {
  return version?.plans || [];
}

export function findSessionDef(plan, sessionId) {
  return plan?.sessions?.find((session) => session.id === sessionId) || null;
}

export function sessionForWeekday(plan, weekday) {
  return plan?.sessions?.find((session) => session.weekday === weekday) || null;
}

// A restart shifts the existing weekly pattern, including its rest days.
export function sessionCalendar(plan, startDate = null) {
  const sessions = plan?.sessions || [];
  const first = Math.min(...sessions.map((session) => Number(session.weekday))
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7));
  const offset = startDate && Number.isFinite(first) ? weekdayMon1(startDate) - first : 0;
  return sessions.map((session) => {
    const day = Number(session.weekday);
    const weekday = Number.isInteger(day) && day >= 1 && day <= 7
      ? ((day - 1 + offset + 7) % 7) + 1 : null;
    return { session, weekday };
  });
}

export function libraryMap(library) {
  return new Map((library || []).map((exercise) => [exercise.id, exercise]));
}

export function bestSet(sets, tracking) {
  const confirmed = confirmedSets(sets);
  if (!confirmed.length) return null;
  const score = (set) => {
    if (tracking === 'load') return [set.loadKg ?? -1, set.reps ?? 0];
    if (tracking === 'assist') return [-(set.assistKg ?? 9999), set.reps ?? 0];
    if (tracking === 'seconds') return [set.seconds ?? 0, 0];
    return [set.reps ?? 0, 0];
  };
  return confirmed.slice().sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    if (sa[0] !== sb[0]) return sb[0] - sa[0];
    return sb[1] - sa[1];
  })[0];
}

export function chartValue(sets, tracking) {
  const best = bestSet(sets, tracking);
  if (!best) return null;
  if (tracking === 'load') return best.loadKg ?? null;
  if (tracking === 'assist') return best.assistKg ?? null;
  if (tracking === 'seconds') return best.seconds ?? null;
  return best.reps ?? null;
}

export function totalWork(sets, tracking) {
  const confirmed = confirmedSets(sets);
  if (tracking === 'seconds') {
    return confirmed.reduce((sum, set) => sum + (Number(set.seconds) || 0), 0);
  }
  return confirmed.reduce((sum, set) => sum + (Number(set.reps) || 0), 0);
}

export function averageInRange(entries, start, end, field) {
  const values = (entries || [])
    .filter((entry) => entry.date >= start && entry.date <= end && entry[field] != null && entry[field] !== '')
    .map((entry) => Number(entry[field]))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

export function rollingAverage(entries, endIso, field, days = 7) {
  const start = addDays(endIso, -(days - 1));
  return averageInRange(entries, start, endIso, field);
}

export function weeklyWeightChange(entries, iso, startDate) {
  const thisStart = programmeWeekStart(iso, startDate);
  const prevStart = addDays(thisStart, -7);
  const current = averageInRange(entries, thisStart, addDays(thisStart, 6), 'bodyWeightKg');
  const previous = averageInRange(entries, prevStart, addDays(prevStart, 6), 'bodyWeightKg');
  if (current == null || previous == null) return null;
  return Math.round((current - previous) * 10) / 10;
}

export function defaultEffectiveDate(today, startDate) {
  return today < startDate ? startDate : today;
}

/**
 * Build a new session log from the programme version effective that day.
 * History is matched on exercise id + variant id, never on slot or display name.
 */
export function buildSessionDraft({
  id,
  date,
  plan,
  version,
  sessionDef,
  week,
  settings,
  sessions,
  updatedAt,
}) {
  const lib = libraryMap(version.exerciseLibrary);
  const rampInWeeks = version.rampInWeeks ?? 2;
  const exercises = [];
  const pendingTargets = [];
  for (const slot of sessionDef.slots || []) {
    const libEx = lib.get(slot.exerciseId);
    if (!libEx) continue;
    const stored = version.timedTargets?.[libEx.id];
    const repsMin = stored?.repsMin ?? slot.repsMin;
    const repsMax = stored?.repsMax ?? slot.repsMax;
    const exercise = {
      id: libEx.id,
      tracking: libEx.tracking,
      sets: slot.sets,
      repsMin,
      repsMax,
      loadStepKg: libEx.loadStepKg ?? null,
      assistStepKg: libEx.assistStepKg ?? null,
      equipment: libEx.equipment || null,
      progressionHints: libEx.progressionHints || [],
      timeStepSeconds: libEx.timeStepSeconds ?? null,
      rampNote: version.rampNote || RAMP_NOTE,
    };
    const remembered = (libEx.variants || []).length
      ? lastVariantId(sessions, libEx.id, { logId: id, date, updatedAt })
      : null;
    const variant = (libEx.variants || []).find((item) => item.id === remembered) || null;
    const history = priorHistory(sessions, libEx.id, variant?.id || null, { logId: id, date, updatedAt });
    const target = nextTarget({
      exercise,
      history,
      week,
      rampInWeeks,
      defaults: {
        loadStepKg: settings.loadStepKg,
        assistStepKg: settings.assistStepKg,
      },
    });
    exercises.push({
      slotId: slot.id,
      exerciseId: libEx.id,
      name: libEx.name,
      variantId: variant?.id || null,
      variantName: variant?.name || null,
      variants: (libEx.variants || []).map((variant) => ({ id: variant.id, name: variant.name })),
      tracking: libEx.tracking,
      primaryMuscle: libEx.primaryMuscle,
      secondaryMuscle: libEx.secondaryMuscle || null,
      equipment: libEx.equipment || null,
      progressionHints: libEx.progressionHints || [],
      timeStepSeconds: libEx.timeStepSeconds ?? null,
      setsProgramme: slot.sets,
      setsPrescribed: target.setCount,
      repsMin: target.advance?.repsMin ?? repsMin,
      repsMax: target.advance?.repsMax ?? repsMax,
      superset: slot.superset || null,
      timeShortGroup: slot.timeShortGroup || null,
      coachNote: libEx.coachNote || '',
      loadStepKg: libEx.loadStepKg ?? null,
      assistStepKg: libEx.assistStepKg ?? null,
      sets: target.prefill.map((row, index) => ({
        setNo: index + 1,
        loadKg: row.loadKg,
        assistKg: row.assistKg,
        reps: row.reps,
        seconds: row.seconds,
        confirmed: false,
        notes: '',
      })),
    });
    if (target.advance?.exerciseId) pendingTargets.push(target.advance);
  }

  return {
    id,
    date,
    updatedAt,
    planId: plan.id,
    planName: plan.name,
    programmeVersionId: version.id,
    programmeWeek: week,
    sessionId: sessionDef.id,
    sessionName: sessionDef.name,
    dayName: sessionDef.dayName,
    warmup: sessionDef.warmup || null,
    timeShort: false,
    timeShortCutOrder: (plan.timeShortCutOrder || []).slice(),
    exercises,
    pendingTargets,
  };
}

/** Refill unconfirmed sets after a variant choice. Confirmed sets keep the variant they were logged with. */
export function applyVariantChoice(log, exerciseIndex, variant, sessions, settings, version) {
  const exercise = log.exercises[exerciseIndex];
  const previousId = exercise.variantId || null;
  const previousName = exercise.variantName || null;
  exercise.sets.forEach((set) => {
    if (!set.confirmed || set.variantId) return;
    set.variantId = previousId;
    set.variantName = previousName;
  });
  const variantId = variant?.id || null;
  const variantName = variant?.name || null;
  exercise.variantId = variantId;
  exercise.variantName = variantName;
  const history = priorHistory(sessions, exercise.exerciseId, variantId, {
    logId: log.id,
    date: log.date,
    updatedAt: log.updatedAt,
  });
  const target = nextTarget({
    exercise: {
      tracking: exercise.tracking,
      sets: exercise.setsProgramme ?? exercise.setsPrescribed,
      repsMin: exercise.repsMin,
      repsMax: exercise.repsMax,
      loadStepKg: exercise.loadStepKg,
      assistStepKg: exercise.assistStepKg,
      rampNote: version?.rampNote || RAMP_NOTE,
    },
    history,
    week: log.programmeWeek,
    rampInWeeks: version?.rampInWeeks ?? 2,
    defaults: settings,
  });
  // Variant choice should not shrink a set list that was already built for this prescription.
  // Use the target prefill only to refresh unconfirmed rows; keep the prescribed count.
  const prefill = target.prefill;
  exercise.sets.forEach((set, index) => {
    if (set.confirmed) return;
    const row = prefill[index] || prefill[prefill.length - 1];
    if (!row) return;
    set.loadKg = row.loadKg;
    set.assistKg = row.assistKg;
    set.reps = row.reps;
    set.seconds = row.seconds;
  });
  return log;
}

export function createSeedState(seed, now) {
  return {
    versions: [{
      id: 'ver-seed',
      effectiveFrom: seed.startDate,
      createdAt: now,
      source: 'seed',
      plans: seed.plans,
      exerciseLibrary: seed.exerciseLibrary,
      rampInWeeks: seed.rampInWeeks,
      rampNote: seed.rampNote || RAMP_NOTE,
    }],
    assignments: [{
      id: 'asg-seed',
      weekStart: seed.startDate,
      planId: seed.plans[0].id,
      scope: 'forward',
      createdAt: now,
    }],
  };
}

export function createSeedSettings(seed) {
  return {
    startDate: seed.startDate,
    loadStepKg: seed.defaults.loadStepKg,
    assistStepKg: seed.defaults.assistStepKg,
    restSeconds: seed.defaults.restSeconds,
    muscleLow: 8,
    muscleHigh: 20,
    lastBackupAt: null,
  };
}

export function weekRangeLabel(start) {
  return { start, end: addDays(start, 6) };
}

export function daysFrom(start, end) {
  return daysBetween(start, end);
}

const THAI = /[\u0E00-\u0E7F]/;

export function hasThai(value) {
  return THAI.test(String(value ?? ''));
}

function seedIndex(seed) {
  const plans = new Map();
  const sessions = new Map();
  const exercises = new Map();
  for (const plan of seed?.plans || []) {
    plans.set(plan.id, plan);
    for (const session of plan.sessions || []) sessions.set(session.id, session);
  }
  for (const exercise of seed?.exerciseLibrary || []) exercises.set(exercise.id, exercise);
  return { plans, sessions, exercises };
}

function replaceIfDerived(current, english, aliases = []) {
  if (current == null || current === english) return { value: current, changed: false };
  const text = String(current);
  if (hasThai(text) || aliases.includes(text)) return { value: english, changed: true };
  return { value: current, changed: false };
}

/** Rewrite seeded Thai (or known old) labels from the current English programme. Notes stay. Idempotent. */
export function localizeStoredCopy(programme, sessions, seed) {
  const index = seedIndex(seed);
  let changedProgramme = false;
  const touchedSessions = [];
  for (const version of programme?.versions || []) {
    if (hasThai(version.rampNote) && seed?.rampNote) {
      version.rampNote = seed.rampNote;
      changedProgramme = true;
    }
    for (const plan of version.plans || []) {
      const seedPlan = index.plans.get(plan.id);
      if (seedPlan) {
        const next = replaceIfDerived(plan.name, seedPlan.name);
        if (next.changed) {
          plan.name = next.value;
          changedProgramme = true;
        }
      }
      for (const session of plan.sessions || []) {
        const seedSession = index.sessions.get(session.id);
        if (!seedSession) continue;
        const name = replaceIfDerived(session.name, seedSession.name);
        const day = replaceIfDerived(session.dayName, seedSession.dayName);
        if (name.changed) {
          session.name = name.value;
          changedProgramme = true;
        }
        if (day.changed) {
          session.dayName = day.value;
          changedProgramme = true;
        }
      }
    }
    for (const exercise of version.exerciseLibrary || []) {
      if (applyLibraryEnglish(exercise, index.exercises.get(exercise.id))) changedProgramme = true;
    }
  }
  for (const session of sessions || []) {
    if (localizeSession(session, index)) touchedSessions.push(session);
  }
  return { changedProgramme, sessions: touchedSessions };
}

function applyLibraryEnglish(exercise, seedExercise) {
  if (!seedExercise) return false;
  let changed = false;
  const name = replaceIfDerived(exercise.name, seedExercise.name, ['RDL']);
  if (name.changed) {
    exercise.name = name.value;
    changed = true;
  }
  if (hasThai(exercise.coachNote)) {
    exercise.coachNote = seedExercise.coachNote || '';
    changed = true;
  }
  if ((exercise.progressionHints || []).some(hasThai)) {
    exercise.progressionHints = (seedExercise.progressionHints || []).slice();
    changed = true;
  }
  for (const variant of exercise.variants || []) {
    const seedVariant = (seedExercise.variants || []).find((item) => item.id === variant.id);
    if (!seedVariant) continue;
    const next = replaceIfDerived(variant.name, seedVariant.name);
    if (next.changed) {
      variant.name = next.value;
      changed = true;
    }
  }
  return changed;
}

function localizeSession(session, index) {
  let changed = false;
  const plan = index.plans.get(session.planId);
  if (plan) {
    const next = replaceIfDerived(session.planName, plan.name);
    if (next.changed) {
      session.planName = next.value;
      changed = true;
    }
  }
  const seedSession = index.sessions.get(session.sessionId);
  if (seedSession) {
    const name = replaceIfDerived(session.sessionName, seedSession.name);
    const day = replaceIfDerived(session.dayName, seedSession.dayName);
    if (name.changed) {
      session.sessionName = name.value;
      changed = true;
    }
    if (day.changed) {
      session.dayName = day.value;
      changed = true;
    }
  }
  for (const exercise of session.exercises || []) {
    const seedExercise = index.exercises.get(exercise.exerciseId);
    if (!seedExercise) continue;
    const name = replaceIfDerived(exercise.name, seedExercise.name, ['RDL']);
    if (name.changed) {
      exercise.name = name.value;
      changed = true;
    }
    if (hasThai(exercise.coachNote)) {
      exercise.coachNote = seedExercise.coachNote || '';
      changed = true;
    }
    if ((exercise.progressionHints || []).some(hasThai)) {
      exercise.progressionHints = (seedExercise.progressionHints || []).slice();
      changed = true;
    }
    const variant = (seedExercise.variants || []).find((item) => item.id === exercise.variantId);
    if (variant) {
      const next = replaceIfDerived(exercise.variantName, variant.name);
      if (next.changed) {
        exercise.variantName = next.value;
        changed = true;
      }
    }
    for (const item of exercise.variants || []) {
      const seedVariant = (seedExercise.variants || []).find((row) => row.id === item.id);
      if (!seedVariant) continue;
      const next = replaceIfDerived(item.name, seedVariant.name);
      if (next.changed) {
        item.name = next.value;
        changed = true;
      }
    }
    for (const set of exercise.sets || []) {
      const setVariant = (seedExercise.variants || []).find((item) => item.id === set.variantId);
      if (!setVariant) continue;
      const next = replaceIfDerived(set.variantName, setVariant.name);
      if (next.changed) {
        set.variantName = next.value;
        changed = true;
      }
    }
  }
  return changed;
}
