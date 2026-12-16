import { addDays } from './dates.js';
import { bestSet, confirmedSets, workingSetCount } from './rules.js';

/** Epley: weight × (1 + reps / 30). A single rep is the weight itself. */
export function epley(weightKg, reps) {
  const weight = Number(weightKg);
  const repCount = Number(reps);
  if (!Number.isFinite(weight) || !Number.isFinite(repCount) || weight <= 0 || repCount <= 0) return null;
  if (repCount <= 1) return Math.round(weight * 10) / 10;
  return Math.round(weight * (1 + repCount / 30) * 10) / 10;
}

export function latestBodyWeight(entries, iso) {
  const prior = (entries || [])
    .filter((entry) => entry.date <= iso && entry.bodyWeightKg != null && entry.bodyWeightKg !== '')
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return prior.length ? Number(prior[0].bodyWeightKg) : null;
}

/** Mean body weight over the 7 days ending on iso. Falls back to the latest earlier weigh-in. */
export function averageBodyWeight(entries, iso, window = 7) {
  const start = addDays(iso, -(window - 1));
  const slice = (entries || []).filter((entry) => (
    entry.date >= start && entry.date <= iso && entry.bodyWeightKg != null && entry.bodyWeightKg !== ''
  ));
  if (!slice.length) return latestBodyWeight(entries, iso);
  const avg = slice.reduce((sum, entry) => sum + Number(entry.bodyWeightKg), 0) / slice.length;
  return Math.round(avg * 10) / 10;
}

/**
 * Top set for charts. Assisted e1RM uses body weight minus assistance.
 * `load` is the bar weight, or the assistance when lower is better.
 */
export function topSetPoint(sets, tracking, bodyWeight) {
  const best = bestSet(sets, tracking);
  if (!best) return null;
  if (tracking === 'assist') {
    const assist = best.assistKg == null ? null : Number(best.assistKg);
    const effective = bodyWeight == null || assist == null ? null : bodyWeight - assist;
    return {
      load: assist,
      reps: best.reps ?? null,
      e1rm: effective == null || effective <= 0 ? null : epley(effective, best.reps),
      lowerBetter: true,
    };
  }
  if (tracking === 'seconds') {
    return { load: null, reps: best.seconds ?? null, e1rm: null, lowerBetter: false };
  }
  if (tracking === 'reps') {
    return { load: null, reps: best.reps ?? null, e1rm: null, lowerBetter: false };
  }
  return {
    load: best.loadKg ?? null,
    reps: best.reps ?? null,
    e1rm: epley(best.loadKg, best.reps),
    lowerBetter: false,
  };
}

export function seriesValue(point, metric) {
  if (!point) return null;
  if (metric === 'reps') return point.reps;
  if (metric === 'e1rm') return point.e1rm;
  return point.load;
}

export function improved(previous, next, tracking) {
  if (previous == null || next == null) return false;
  if (tracking === 'assist') return Number(next) < Number(previous);
  return Number(next) > Number(previous);
}

function asPoint(value) {
  if (value != null && typeof value === 'object') return value;
  return { metric: value, reps: null };
}

function stepKind(previous, next, tracking) {
  if (previous?.metric == null || next?.metric == null) return 'same';
  if (improved(previous.metric, next.metric, tracking)) return 'progressed';
  if (improved(next.metric, previous.metric, tracking)) return 'regressed';
  if (previous.reps == null || next.reps == null) return 'same';
  if (Number(next.reps) > Number(previous.reps)) return 'progressed';
  if (Number(next.reps) < Number(previous.reps)) return 'regressed';
  return 'same';
}

/**
 * progressed, regressed, stalled, same, or new.
 * Equal load or assistance is broken by total reps. Stalled means the last 3
 * exposures improved neither the load/assistance nor the reps.
 * Points with week 1–2 or ramp: true are left out of the series.
 */
export function classifySeries(values, tracking) {
  const points = (values || []).map(asPoint).filter((point) => (
    point.metric != null && point.ramp !== true && point.week !== 1 && point.week !== 2
  ));
  if (points.length < 2) return 'new';
  const last = points[points.length - 1];
  const previous = points[points.length - 2];
  const kind = stepKind(previous, last, tracking);
  if (kind === 'progressed' || kind === 'regressed') return kind;
  if (points.length >= 3) {
    const tail = points.slice(-3);
    let any = false;
    for (let i = 1; i < tail.length; i += 1) {
      if (stepKind(tail[i - 1], tail[i], tracking) === 'progressed') any = true;
    }
    if (!any) return 'stalled';
  }
  return 'same';
}

export function metricOf(point, tracking) {
  if (!point) return null;
  if (tracking === 'reps' || tracking === 'seconds') return point.reps;
  return point.load;
}

export function exposureReps(sets) {
  return confirmedSets(sets).reduce((sum, set) => sum + (Number(set.reps) || 0), 0);
}

export function weeklyExerciseStatus(sessions, weekStart, weekEnd, bodyEntries) {
  const groups = new Map();
  for (const session of sessions || []) {
    for (const exercise of session.exercises || []) {
      if (!confirmedSets(exercise.sets).length) continue;
      const key = `${exercise.exerciseId}::${exercise.variantId || ''}`;
      if (!groups.has(key)) {
        groups.set(key, {
          name: exercise.variantName ? `${exercise.name} · ${exercise.variantName}` : exercise.name,
          tracking: exercise.tracking,
          points: [],
        });
      }
      if (session.date > weekEnd) continue;
      const bodyWeight = averageBodyWeight(bodyEntries, session.date);
      const point = topSetPoint(exercise.sets, exercise.tracking, bodyWeight);
      const ramp = session.programmeWeek === 1 || session.programmeWeek === 2;
      groups.get(key).points.push({
        date: session.date,
        metric: metricOf(point, exercise.tracking),
        reps: exposureReps(exercise.sets),
        ramp,
        week: ramp ? session.programmeWeek : null,
        inWeek: session.date >= weekStart && session.date <= weekEnd,
      });
    }
  }
  const status = { progressed: [], stalled: [], regressed: [] };
  for (const group of groups.values()) {
    group.points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    if (!group.points.some((point) => point.inWeek && !point.ramp)) continue;
    const kind = classifySeries(group.points, group.tracking);
    if (status[kind]) status[kind].push(group.name);
  }
  return status;
}

export function plannedMuscleSets(plan, library, week, rampInWeeks = 2) {
  const byId = new Map((library || []).map((exercise) => [exercise.id, exercise]));
  const counts = {};
  const add = (muscle, amount) => {
    if (!muscle || !amount) return;
    counts[muscle] = Math.round(((counts[muscle] || 0) + amount) * 10) / 10;
  };
  for (const session of plan?.sessions || []) {
    for (const slot of session.slots || []) {
      const exercise = byId.get(slot.exerciseId);
      const sets = workingSetCount(slot.sets, week, rampInWeeks);
      add(exercise?.primaryMuscle, sets);
      add(exercise?.secondaryMuscle, sets * 0.5);
    }
  }
  return counts;
}

/** Under target when logged sets are below about 80% of what the week planned. */
export function adherenceWarnings(logged, planned) {
  const any = Object.values(logged || {}).some((count) => count > 0);
  if (!any) return { warn: false, under: [] };
  const under = [];
  for (const [id, expected] of Object.entries(planned || {})) {
    if (!(expected > 0)) continue;
    const count = logged?.[id] || 0;
    if (count < expected * 0.8) under.push({ id, count, planned: expected });
  }
  return { warn: true, under };
}

export function muscleBalance(counts, { low = 8, high = 20 } = {}) {
  const logged = Object.values(counts || {}).some((count) => count > 0);
  if (!logged) return { warn: false, under: [], over: [] };
  const under = [];
  const over = [];
  for (const [id, count] of Object.entries(counts)) {
    if (count > 0 && count < low) under.push({ id, count });
    if (count > high) over.push({ id, count });
  }
  return { warn: true, under, over };
}

export function movingAverage(entries, field, window = 7) {
  const points = (entries || [])
    .filter((entry) => entry[field] != null && entry[field] !== '')
    .map((entry) => ({ date: entry.date, y: Number(entry[field]) }))
    .filter((point) => Number.isFinite(point.y))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return points.map((point) => {
    const start = addDays(point.date, -(window - 1));
    const slice = points.filter((item) => item.date >= start && item.date <= point.date);
    const avg = slice.reduce((sum, item) => sum + item.y, 0) / slice.length;
    return { date: point.date, y: point.y, avg: Math.round(avg * 10) / 10 };
  });
}

export function nutritionWeekSummary(entries, days, plan, versions, weekStart, weekEnd, dayTypeFor, nutritionTargetOn, dailyTotals, kcalTarget) {
  const dates = [...new Set((entries || [])
    .filter((entry) => entry.date >= weekStart && entry.date <= weekEnd)
    .map((entry) => entry.date))];
  const rows = [];
  for (const date of dates) {
    const target = nutritionTargetOn(versions, date);
    if (!target) continue;
    const totals = dailyTotals((entries || []).filter((entry) => entry.date === date));
    const stored = (days || []).find((day) => day.date === date);
    const dayType = stored?.dayType || dayTypeFor(date, plan, days);
    rows.push({
      kcal: totals.kcal,
      protein: totals.proteinG,
      kcalTarget: stored?.frozen && stored.kcalTarget != null ? stored.kcalTarget : kcalTarget(target, dayType),
      proteinTarget: stored?.frozen && stored.proteinTarget != null ? stored.proteinTarget : Number(target.proteinG),
    });
  }
  if (!rows.length) return null;
  const avg = (key) => Math.round(rows.reduce((sum, row) => sum + row[key], 0) / rows.length);
  return {
    days: rows.length,
    kcal: avg('kcal'),
    protein: avg('protein'),
    kcalTarget: avg('kcalTarget'),
    proteinTarget: avg('proteinTarget'),
  };
}
