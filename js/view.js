import { lineChartSvg } from './chart.js';
import { addDays, formatThai, programmeWeek, programmeWeekStart, weekdayTh } from './dates.js';
import { foodScreen, numValue, thaiDateField } from './food-view.js';
import { APP_VERSION } from './version.js';
import { adherenceWarnings, averageBodyWeight, latestBodyWeight, movingAverage, nutritionWeekSummary, plannedMuscleSets, seriesValue, topSetPoint, weeklyExerciseStatus } from './insights.js';
import { dailyTotals, dayTypeFor, kcalTarget, nutritionTargetOn } from './nutrition.js';
import {
  chartCaption,
  fmt,
  formatClock,
  formatPerformed,
  lastTimeText,
  loadUnit,
  muscleName,
  MUSCLES,
  EQUIPMENT_OPTIONS,
  rangeText,
  signedKg,
  targetText,
  TRACKING_OPTIONS,
} from './format.js';
import { esc } from './util.js';
import {
  applyTimeShort,
  bestSet,
  chartValue,
  confirmedSets,
  defaultChartMetric,
  hardSetsByMuscle,
  loggedSetCount,
  sessionDurationMinutes,
  nextTarget,
  priorHistory,
  RAMP_NOTE,
  resolveActivePlan,
  rollingAverage,
  sessionHistoryStatus,
  sessionIsDone,
  sessionsDoneInWeek,
  totalWork,
  versionEffectiveOn,
  weeklyWeightChange,
} from './rules.js';

const GROUP_LABELS = {
  'hammer-curl': 'Hammer Curl',
  'shoulder-pair': 'Shoulders (Lateral + Rear / Face)',
  'db-ohp': 'DB OHP',
};

const WEEKDAY_OPTIONS = [
  [1, 'Monday', 'Mon'],
  [2, 'Tuesday', 'Tue'],
  [3, 'Wednesday', 'Wed'],
  [4, 'Thursday', 'Thu'],
  [5, 'Friday', 'Fri'],
  [6, 'Saturday', 'Sat'],
  [7, 'Sunday', 'Sun'],
];

function groupLabel(id) {
  return GROUP_LABELS[id] || id;
}

function logById(state, id) {
  if (state.ephemeral?.id === id) return state.ephemeral;
  return (state.sessions || []).find((session) => session.id === id) || null;
}

function libExercise(version, exerciseId) {
  return (version?.exerciseLibrary || []).find((exercise) => exercise.id === exerciseId) || null;
}

function versionFor(state, log) {
  return state.versions.find((version) => version.id === log?.programmeVersionId)
    || versionEffectiveOn(state.versions, log?.date || state.ctx.date);
}

function cardTarget(state, log, exercise) {
  const version = versionFor(state, log);
  const needsVariant = (exercise.variants || []).length > 0 && !exercise.variantId;
  const history = needsVariant
    ? []
    : priorHistory(state.sessions, exercise.exerciseId, exercise.variantId || null, {
      logId: log.id,
      date: log.date,
      updatedAt: log.updatedAt,
    });
  return {
    needsVariant,
    history: history.length ? history[history.length - 1] : null,
    target: nextTarget({
      exercise: {
        id: exercise.exerciseId,
        tracking: exercise.tracking,
        sets: exercise.setsProgramme ?? exercise.sets.length,
        repsMin: exercise.repsMin,
        repsMax: exercise.repsMax,
        loadStepKg: exercise.loadStepKg,
        assistStepKg: exercise.assistStepKg,
        equipment: exercise.equipment || libExercise(version, exercise.exerciseId)?.equipment,
        progressionHints: libExercise(version, exercise.exerciseId)?.progressionHints || exercise.progressionHints || [],
        timeStepSeconds: libExercise(version, exercise.exerciseId)?.timeStepSeconds ?? exercise.timeStepSeconds,
        rampNote: version?.rampNote || RAMP_NOTE,
      },
      history,
      week: log.programmeWeek ?? 1,
      rampInWeeks: version?.rampInWeeks ?? 2,
      defaults: state.settings,
    }),
  };
}

function finishBlock(log) {
  const done = loggedSetCount(log);
  const minutes = sessionDurationMinutes(log);
  if (log.finished) {
    return `<p class="finish-summary" data-testid="finish-summary">Finished · ${done} sets${minutes == null ? '' : ` · ${minutes} min`}</p>
      <button type="button" class="secondary" data-action="resume-session" data-log-id="${esc(log.id)}" data-testid="resume-workout">Resume</button>`;
  }
  return `<button type="button" class="primary" data-action="finish-session" data-log-id="${esc(log.id)}" data-testid="finish-workout">Finish workout</button>`;
}

function displayBlocks(exercises) {
  const used = new Set();
  const blocks = [];
  for (const exercise of exercises) {
    if (used.has(exercise.slotId)) continue;
    if (!exercise.superset) {
      used.add(exercise.slotId);
      blocks.push({ superset: false, items: [exercise] });
      continue;
    }
    const items = exercises.filter((item) => item.superset === exercise.superset);
    items.forEach((item) => used.add(item.slotId));
    blocks.push({ superset: items.length > 1, items });
  }
  return blocks;
}

function icon(name) {
  const paths = {
    today: '<path d="M4 11.2 12 4l8 7.2V20a1 1 0 0 1-1 1h-5.2v-6.2H10.2V21H5a1 1 0 0 1-1-1z"/>',
    history: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/>',
    week: '<path d="M5 6h14v13H5zM5 10h14M8 4v4M16 4v4"/>',
    body: '<circle cx="12" cy="8" r="3"/><path d="M6.5 19.5c1-3 3-4.5 5.5-4.5s4.5 1.5 5.5 4.5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18"/>',
    food: '<path d="M6 4v7a3 3 0 0 0 6 0V4M9 14v6M15 4c1.5 3 1.5 6 0 8 2 0 4-2 4-5 0-3-2-5-4-3z"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
}

function stepper(logId, slotId, setNo, field, value, label) {
  const mode = field === 'reps' || field === 'seconds' ? 'numeric' : 'decimal';
  return `<div class="stepper">
    <button type="button" class="step" data-action="step" data-log-id="${esc(logId)}" data-slot-id="${esc(slotId)}" data-set-no="${setNo}" data-field="${field}" data-dir="-1" aria-label="Decrease ${esc(label)}">−</button>
    <label class="step-field">
      <input autocomplete="off" inputmode="${mode}" enterkeyhint="done" data-log-id="${esc(logId)}" data-slot-id="${esc(slotId)}" data-set-no="${setNo}" data-field="${field}" value="${numValue(value)}" aria-label="${esc(label)}">
      <span>${esc(label)}</span>
    </label>
    <button type="button" class="step" data-action="step" data-log-id="${esc(logId)}" data-slot-id="${esc(slotId)}" data-set-no="${setNo}" data-field="${field}" data-dir="1" aria-label="Increase ${esc(label)}">+</button>
  </div>`;
}

function difficultyNote(exercise, target) {
  if (target?.reason !== 'add-difficulty') return '';
  const hints = (target.progressionHints || []).slice();
  if ((exercise.variants || []).length) {
    hints.push(`or a harder variation: ${(exercise.variants || []).map((variant) => variant.name).join(' / ')}`);
  }
  const next = target.nextSeconds != null
    ? `<p data-testid="next-time">Next target ${esc(target.nextSeconds)} s</p>`
    : '';
  const detail = hints.length ? ` · ${esc(hints.join(' / '))}` : '';
  return `<p class="signal" data-testid="bw-signal">All sets hit the top. Make the next one harder${detail}</p>${next}`;
}

function exerciseCard(state, log, exercise) {
  const info = cardTarget(state, log, exercise);
  const equipment = exercise.equipment || libExercise(versionFor(state, log), exercise.exerciseId)?.equipment;
  const variantHref = exercise.variantId ? `/${encodeURIComponent(exercise.variantId)}` : '';
  const weightLabel = loadUnit(equipment);
  const fields = exercise.tracking === 'seconds'
    ? [['seconds', 's']]
    : exercise.tracking === 'reps'
      ? [['reps', 'reps']]
      : exercise.tracking === 'assist'
        ? [['assistKg', 'assist kg'], ['reps', 'reps']]
        : [['loadKg', weightLabel], ['reps', 'reps']];
  const activeIndex = exercise.sets.findIndex((set) => !set.confirmed);
  const sets = exercise.sets.map((set, index) => {
    if (set.confirmed) {
      return `<div class="set is-done">
        <span class="set-no">${set.setNo}</span>
        <strong>${esc(formatPerformed(set, exercise.tracking, equipment))}</strong>
        <button type="button" data-action="edit-set" data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-set-no="${set.setNo}">Edit</button>
      </div>`;
    }
    const current = index === activeIndex ? ' is-current' : '';
    return `<div class="set${current}">
      <div class="set-label">Set ${set.setNo}</div>
      ${fields.map(([field, label]) => stepper(log.id, exercise.slotId, set.setNo, field, set[field], label)).join('')}
      <button type="button" class="confirm" data-action="confirm-set" data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-set-no="${set.setNo}">Log set</button>
      <details class="note-field">
        <summary>Note</summary>
        <input data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-set-no="${set.setNo}" data-field="notes" value="${esc(set.notes || '')}" placeholder="Optional" enterkeyhint="done">
      </details>
    </div>`;
  }).join('');

  const variants = (exercise.variants || []).length
    ? `<div class="variants${info.needsVariant ? ' needs-choice' : ''}" data-testid="variant-picker">
        ${(exercise.variants || []).map((variant) => `<button type="button" class="variant${variant.id === exercise.variantId ? ' is-on' : ''}" data-action="pick-variant" data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-variant-id="${esc(variant.id)}" aria-pressed="${variant.id === exercise.variantId}">${esc(variant.name)}</button>`).join('')}
      </div>`
    : '';

  return `<article class="card" data-testid="exercise-card" data-exercise-id="${esc(exercise.exerciseId)}">
    <header class="card-head">
      <a class="ex-name" href="#/exercise/${encodeURIComponent(exercise.exerciseId)}${variantHref}">${esc(exercise.name)}</a>
      <p class="rx">${esc(exercise.sets.length)} × ${esc(rangeText(exercise.repsMin, exercise.repsMax, exercise.tracking))}</p>
    </header>
    ${exercise.coachNote ? `<p class="coach-note">${esc(exercise.coachNote)}</p>` : ''}
    ${variants}
    <p class="target" data-testid="target-line"><span>Today's target</span> ${esc(targetText(info.target))}</p>
    ${difficultyNote(exercise, info.target)}
    <p class="last" data-testid="last-time"><span>Last time</span> ${esc(lastTimeText(info.history, exercise.tracking, equipment))}</p>
    <div class="sets">${sets}</div>
  </article>`;
}

function sessionBody(state, log) {
  const visible = applyTimeShort(log.exercises, log.timeShortCutOrder || [], log.timeShort);
  const hidden = log.exercises.length - visible.length;
  const blocks = displayBlocks(visible);
  const cards = blocks.map((block) => {
    const inner = block.items.map((exercise) => exerciseCard(state, log, exercise)).join('');
    if (!block.superset) return inner;
    return `<section class="superset"><p class="ss-label">Superset</p>${inner}</section>`;
  }).join('');
  const done = visible.reduce((sum, exercise) => sum + confirmedSets(exercise.sets).length, 0);
  const total = visible.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  const cutLabels = (log.timeShortCutOrder || []).map(groupLabel).join(' → ');
  return `<div class="session-tools">
      <button type="button" class="toggle${log.timeShort ? ' is-on' : ''}" data-action="toggle-short" data-log-id="${esc(log.id)}" aria-pressed="${log.timeShort}" data-testid="time-short">Short on time</button>
      <div class="rest-default" data-testid="rest-default">
        <button type="button" data-action="rest-default" data-dir="-1" aria-label="Less rest">−</button>
        <span>Rest ${esc(state.settings.restSeconds)} s</span>
        <button type="button" data-action="rest-default" data-dir="1" aria-label="More rest">+</button>
      </div>
    </div>
    ${cutLabels ? `<p class="cut-order">Cut order: ${esc(cutLabels)}</p>` : ''}
    ${log.timeShort && hidden ? `<p class="hidden-note">${hidden} exercises hidden</p>` : ''}
    <p class="progress" data-testid="set-progress">Logged ${done}/${total} sets <span data-testid="save-state">${esc(state.notice || '')}</span></p>
    ${finishBlock(log)}
    ${log.warmup ? `<p class="warmup"><span>Warm-up</span> ${esc(log.warmup)}</p>` : ''}
    ${cards}`;
}

function todayScreen(state) {
  const { ctx } = state;
  const log = logById(state, state.openLogId);
  const plan = ctx.plan;
  const sessions = plan?.sessions || [];
  const reminder = ctx.staleBackup
    ? `<aside class="remind" data-testid="backup-reminder">
        <p>${state.settings.lastBackupAt ? 'Last backup was more than 7 days ago' : 'No backup yet'} — export JSON and keep it off this phone</p>
        <a href="#/settings">Export JSON</a>
      </aside>`
    : '';
  const ramp = ctx.ramp
    ? `<p class="ramp-note" data-testid="ramp-note"><strong data-testid="ramp-badge">Ramp-in</strong> ${esc(RAMP_NOTE)}</p>`
    : '';
  const sessionDay = (session) => weekdayName(ctx.calendar.find((entry) => entry.session.id === session.id)?.weekday);
  const logDay = (session) => state.settings.programmeCycleId
    ? esc(sessionDay(session)) : esc(sessionDay(session)) + (session.dayName ? ' · ' + esc(session.dayName) : '');
  const weekLabel = ctx.week > 0 ? `Week ${ctx.week}` : 'Before the programme starts';
  const head = `<header class="screen-head">
      <p class="brand">Daizuke</p>
      <h1>Today</h1>
      <p class="dayline">${esc(weekdayTh(ctx.date))} ${esc(formatThai(ctx.date))}</p>
      <div class="pills">
        <span class="pill" data-testid="week-label">${esc(weekLabel)}</span>
        ${ctx.ramp ? '<span class="pill warn">Ramp-in</span>' : ''}
        <button type="button" class="pill button" data-action="open-plans" data-testid="plan-name">${esc(plan?.name || 'No plan')}</button>
      </div>
      ${state.programmeRestartNotice ? `<p class="hint" role="status" data-testid="start-date-status">${esc(state.startDateStatus)}</p>` : ''}
    </header>`;

  if (ctx.week === 0) {
    return `${head}${reminder}<section class="panel pre-start" data-testid="programme-pre-start">
      <h2>Programme starts on ${esc(formatThai(ctx.startDate))}</h2>
      <p class="hint">Week 1 starts on that date. Your previous workouts are still in History.</p>
      <a class="big-link" href="#/settings">Change start date</a>
    </section>`;
  }
  if (!plan) {
    return `${head}${reminder}<p class="empty">No active plan</p>`;
  }
  if (!log) {
    const picks = sessions.length
      ? sessions.map((session) => `<button type="button" class="pick" data-action="start-session" data-session-id="${esc(session.id)}" data-testid="session-pick">${esc(session.name)}<small>${logDay(session)}</small></button>`).join('')
      : '<p class="empty">This plan has no sessions. Add them in Settings → Programme</p>';
    return `${head}${reminder}
      <section class="rest" data-testid="rest-day">
        <h2>Rest day</h2>
        <p>Nothing is scheduled today. Pick a session below if you train.</p>
        <div class="picks">${picks}</div>
      </section>`;
  }

  const other = sessions.filter((session) => session.id !== log.sessionId);
  const switcher = other.length
    ? `<details class="switcher"><summary>Switch session</summary><div class="picks">${other.map((session) => `<button type="button" class="pick" data-action="start-session" data-session-id="${esc(session.id)}">${esc(session.name)}<small>${esc(sessionDay(session))}</small></button>`).join('')}</div></details>`
    : '';
  return `${head}${reminder}${ramp}
    <h2 class="session-title" data-testid="session-name">${esc(log.sessionName)}</h2>
    <p class="hint" data-testid="logged-plan">${esc(log.planName || plan?.name || '')}</p>
    ${switcher}
    ${sessionBody(state, log)}`;
}

function weekdayName(weekday) {
  return WEEKDAY_OPTIONS.find((item) => item[0] === weekday)?.[1] || 'No day';
}

function historyScreen(state) {
  const rows = state.sessions
    .filter((session) => sessionIsDone(session) || session.finished === true)
    .slice()
    .sort((a, b) => (a.date === b.date ? (a.updatedAt < b.updatedAt ? 1 : -1) : a.date < b.date ? 1 : -1));
  const list = rows.length
    ? rows.map((session) => {
      const sets = session.exercises.reduce((sum, exercise) => sum + confirmedSets(exercise.sets).length, 0);
      return `<a class="hist" href="#/history/${encodeURIComponent(session.id)}">
        <span class="hist-date">${esc(weekdayTh(session.date))} ${esc(formatThai(session.date))}</span>
        <strong>${esc(session.sessionName || 'Session')}</strong>
        <small>${esc(session.planName || '')} · ${sets} sets · <em data-testid="history-status">${esc(sessionHistoryStatus(session))}</em> · Week ${esc(session.programmeWeek || '–')}</small>
      </a>`;
    }).join('')
    : '<p class="empty">No logged sessions yet. Sets show up here after you log a set.</p>';
  return `<header class="screen-head"><p class="brand">Daizuke</p><h1>History</h1></header><div class="hist-list">${list}</div>`;
}

function sessionScreen(state) {
  const log = state.sessions.find((session) => session.id === state.route.id);
  if (!log) {
    return `<header class="screen-head"><a class="back" href="#/history">Back</a><h1>Session not found</h1></header>`;
  }
  return `<header class="screen-head">
      <a class="back" href="#/history">History</a>
      <h1>${esc(log.sessionName || 'Session')}</h1>
      <p class="dayline">${esc(weekdayTh(log.date))} ${esc(formatThai(log.date))} · Week ${esc(log.programmeWeek || '–')}</p>
    </header>
    ${sessionBody(state, log)}
    <button type="button" class="danger" data-action="ask-delete-session" data-log-id="${esc(log.id)}">Delete this session</button>`;
}

function exerciseScreen(state) {
  const exerciseId = state.route.id;
  const version = versionEffectiveOn(state.versions, state.ctx.date);
  const lib = (version?.exerciseLibrary || []).find((exercise) => exercise.id === exerciseId);
  const all = [];
  for (const session of state.sessions) {
    for (const exercise of session.exercises || []) {
      if (exercise.exerciseId === exerciseId && confirmedSets(exercise.sets).length) {
        all.push({ session, exercise });
      }
    }
  }
  const variantIds = new Map();
  for (const variant of lib?.variants || []) variantIds.set(variant.id, variant.name);
  for (const row of all) {
    if (row.exercise.variantId) variantIds.set(row.exercise.variantId, row.exercise.variantName || row.exercise.variantId);
  }
  const variant = state.route.variant || null;
  const filtered = all.filter((row) => (row.exercise.variantId || null) === (variant || null) || (!variant && variantIds.size === 0));
  const rows = (variant || variantIds.size === 0 ? filtered : all.filter((row) => (row.exercise.variantId || null) === variant))
    .slice()
    .sort((a, b) => (a.session.date < b.session.date ? 1 : -1));
  const shown = variantIds.size
    ? all.filter((row) => (row.exercise.variantId || null) === variant).sort((a, b) => (a.session.date < b.session.date ? 1 : -1))
    : all.slice().sort((a, b) => (a.session.date < b.session.date ? 1 : -1));
  const tracking = lib?.tracking || shown[0]?.exercise.tracking || 'load';
  const title = lib?.name || shown[0]?.exercise.name || exerciseId;
  const chips = variantIds.size
    ? `<div class="variants">${[...variantIds].map(([id, name]) => `<a class="variant${id === variant ? ' is-on' : ''}" href="#/exercise/${encodeURIComponent(exerciseId)}/${encodeURIComponent(id)}">${esc(name)}</a>`).join('')}</div>`
    : '';
  const emptyVariant = variantIds.size && !variant;
  const metricKey = `${exerciseId}:${variant || ''}`;
  const metric = state.chartMetricFor?.[metricKey] || defaultChartMetric(tracking);
  const chronological = shown.slice().reverse();
  const points = chronological.map((row) => {
    const point = topSetPoint(row.exercise.sets, tracking, averageBodyWeight(state.body, row.session.date));
    return { label: formatThai(row.session.date), y: seriesValue(point, metric), lower: point?.lowerBetter };
  }).filter((point) => point.y != null);
  const lowerBetter = tracking === 'assist' && metric === 'load';
  const metricLabel = metric === 'e1rm'
    ? 'Estimated 1RM (Epley)'
    : metric === 'reps'
      ? (tracking === 'seconds' ? 'Best seconds' : 'Best reps')
      : (tracking === 'assist' ? 'Assistance (kg) — lower is better' : chartCaption(tracking, lib?.equipment));
  const table = emptyVariant
    ? '<p class="empty">Pick a variation to see its own history</p>'
    : shown.length
      ? `<table class="grid"><thead><tr><th>Date</th><th>Session</th><th>Best set</th><th>Total</th></tr></thead><tbody>
          ${shown.map((row) => {
            const best = bestSet(row.exercise.sets, tracking);
            const total = totalWork(row.exercise.sets, tracking);
            const unit = tracking === 'seconds' ? ' s' : '';
            return `<tr><td><a href="#/history/${encodeURIComponent(row.session.id)}">${esc(formatThai(row.session.date))}</a></td><td>${esc(row.session.sessionName || '')}</td><td>${esc(best ? formatPerformed(best, tracking, lib?.equipment || row.exercise.equipment) : '–')}</td><td>${esc(total)}${esc(unit)}</td></tr>`;
          }).join('')}
        </tbody></table>`
      : '<p class="empty">No confirmed sets for this exercise yet</p>';
  return `<header class="screen-head">
      <a class="back" href="#/today">Today</a>
      <p class="brand">Exercise history</p>
      <h1>${esc(title)}</h1>
      <p class="dayline">${esc(muscleName(lib?.primaryMuscle || shown[0]?.exercise.primaryMuscle))}</p>
    </header>
    ${chips}
    <section class="chart-card" data-testid="exercise-chart">
      <h2>${esc(metricLabel)}</h2>
      <div class="meals">
        <button type="button" class="${metric === 'load' ? 'is-on' : ''}" data-action="chart-metric" data-metric="load">${tracking === 'assist' ? 'Assist' : 'Load'}</button>
        <button type="button" class="${metric === 'reps' ? 'is-on' : ''}" data-action="chart-metric" data-metric="reps">${tracking === 'seconds' ? 'Seconds' : 'Reps'}</button>
        <button type="button" class="${metric === 'e1rm' ? 'is-on' : ''}" data-action="chart-metric" data-metric="e1rm">1RM</button>
      </div>
      ${lowerBetter ? '<p class="hint">This line is assistance. Lower is better.</p>' : ''}
      ${metric === 'e1rm' ? '<p class="hint" data-testid="e1rm-note">An estimate for the trend only. Sets still had reps in reserve.</p>' : ''}
      ${metric === 'e1rm' && tracking === 'assist' ? '<p class="hint">Body weight is the 7-day average minus assistance. If there is no weigh-in, the previous one is used.</p>' : ''}
      ${emptyVariant ? '' : (points.length ? lineChartSvg([{ name: metricLabel, color: '#dff25a', points }], { aria: metricLabel }) : '<p class="empty">No points on the chart yet</p>')}
    </section>
    ${table}`;
}

function lineChart(points) {
  if (!points.length) return '<p class="empty">No points on the chart yet</p>';
  const w = 320;
  const h = 128;
  const pad = 18;
  const ys = points.map((point) => point.y);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x = points.length === 1 ? w / 2 : pad + (index / (points.length - 1)) * (w - pad * 2);
    const y = pad + (1 - (point.y - min) / span) * (h - pad * 2);
    return { ...point, x, y };
  });
  const d = coords.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const dots = coords.map((point) => `<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.5"><title>${esc(point.label)} · ${esc(point.y)}</title></circle>`).join('');
  const last = coords[coords.length - 1];
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Chart">
    <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}"/>
    <path d="${d}" fill="none"/>
    ${dots}
    <text x="${last.x}" y="${Math.max(12, last.y - 8)}" text-anchor="middle">${esc(fmt(last.y))}</text>
  </svg>
  <p class="chart-scale">${esc(fmt(min))} – ${esc(fmt(max))}</p>`;
}

function fmtSets(n) {
  const x = Math.round((Number(n) || 0) * 10) / 10;
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

function insightCard(state, start, end, done, planned, adherence) {
  const progress = weeklyExerciseStatus(state.sessions, start, end, state.body);
  const food = nutritionWeekSummary(
    state.foodEntries || [],
    state.days || [],
    state.ctx.plan,
    state.nutritionVersions || [],
    start,
    end,
    (date, plan, days) => dayTypeFor(date, plan, days, state.ctx.cycleStart),
    nutritionTargetOn,
    dailyTotals,
    kcalTarget,
  );
  const list = (title, items) => (items.length ? `<p><strong>${title}</strong> ${items.map((item) => esc(item)).join(', ')}</p>` : '');
  const muscles = (title, items) => (items.length
    ? `<p><strong>${title}</strong> ${items.map((item) => `${esc(muscleName(item.id))} ${fmtSets(item.count)}`).join(', ')}</p>`
    : '');
  return `<section class="panel" data-testid="week-insight">
    <h2>Week summary</h2>
    <p>Sessions ${done}/${planned}</p>
    ${list('Progressed', progress.progressed)}
    ${list('Stalled 3 times or more', progress.stalled)}
    ${list('Regressed', progress.regressed)}
    ${adherence.warn ? muscles('Below the plan', adherence.under) : '<p class="hint">No muscle warning until a set is logged</p>'}
    ${food ? `<p><strong>Food</strong> average ${esc(fmt(food.kcal))} / ${esc(fmt(food.kcalTarget))} kcal · protein ${esc(fmt(food.protein))} / ${esc(fmt(food.proteinTarget))} g across ${food.days} days</p>` : '<p class="hint">No food logged this week</p>'}
  </section>`;
}

function weekScreen(state) {
  const cursor = state.weekCursor || state.ctx.date;
  const start = programmeWeekStart(cursor, state.settings.startDate);
  const end = addDays(start, 6);
  const week = programmeWeek(cursor, state.settings.startDate);
  const version = versionEffectiveOn(state.versions, cursor < state.settings.startDate ? state.settings.startDate : cursor);
  const active = resolveActivePlan(version?.plans || [], state.assignments, cursor, state.settings.startDate);
  const done = sessionsDoneInWeek(state.sessions, start, end);
  const counts = hardSetsByMuscle(state.sessions, start, end);
  const musclesInPlan = new Set();
  for (const session of active.plan?.sessions || []) {
    for (const slot of session.slots || []) {
      const lib = (version?.exerciseLibrary || []).find((exercise) => exercise.id === slot.exerciseId);
      if (lib?.primaryMuscle) musclesInPlan.add(lib.primaryMuscle);
      if (lib?.secondaryMuscle) musclesInPlan.add(lib.secondaryMuscle);
    }
  }
  for (const id of Object.keys(counts)) musclesInPlan.add(id);
  const ordered = MUSCLES.map(([id]) => id).filter((id) => musclesInPlan.has(id));
  for (const id of musclesInPlan) if (!ordered.includes(id)) ordered.push(id);
  const avgEnd = end < state.ctx.date ? end : state.ctx.date;
  const avg = rollingAverage(state.body, avgEnd, 'bodyWeightKg', 7);
  const change = weeklyWeightChange(state.body, cursor < state.settings.startDate ? state.settings.startDate : cursor, state.settings.startDate);
  const planned = plannedMuscleSets(active.plan, version?.exerciseLibrary || [], Math.max(week, 1), version?.rampInWeeks ?? 2);
  const adherence = adherenceWarnings(counts, planned);
  const rows = ordered.length
    ? ordered.map((id) => {
      const count = counts[id] || 0;
      const target = week > 0 ? (planned[id] || 0) : 0;
      return `<li><span>${esc(muscleName(id))}</span><strong>${fmtSets(count)}${target ? ` / ${fmtSets(target)}` : ''}</strong></li>`;
    }).join('')
    : '<li class="empty">No confirmed sets this week</li>';
  const title = week > 0 ? `Week ${week}` : 'Before the programme';
  return `<header class="screen-head">
      <p class="brand">Daizuke</p>
      <h1>Week</h1>
      <div class="week-nav">
        <button type="button" data-action="week-shift" data-dir="-1" aria-label="Previous week">‹</button>
        <div>
          <strong data-testid="week-title">${esc(title)}</strong>
          <small>${esc(formatThai(start))} – ${esc(formatThai(end))}</small>
        </div>
        <button type="button" data-action="week-shift" data-dir="1" aria-label="Next week">›</button>
      </div>
    </header>
    ${insightCard(state, start, end, done, active.plannedSessions, adherence)}
    <section class="stat" data-testid="weekly">
      <p class="stat-k">Sessions done / planned</p>
      <p class="stat-v" data-testid="planned-count">${done}<span>/${active.plannedSessions}</span></p>
      <p class="stat-sub">${esc(active.plan?.name || 'No plan')} · plan ${active.plannedSessions} days</p>
    </section>
    <section class="stat">
      <p class="stat-k">7-day average weight</p>
      <p class="stat-v">${avg == null ? '–' : esc(fmt(avg))}<span> kg</span></p>
      <p class="stat-sub">vs previous week ${esc(signedKg(change))}</p>
    </section>
    <section class="panel">
      <h2>Sets by muscle</h2><p class="hint">Logged / planned · calculated from your workout plan</p>
      <ul class="muscles">${rows}</ul>
    </section>`;
}

function bodyChart(state) {
  const weight = movingAverage(state.body, 'bodyWeightKg', 7);
  const waist = (state.body || [])
    .filter((entry) => entry.waistCm != null && entry.waistCm !== '')
    .map((entry) => ({ label: formatThai(entry.date), y: Number(entry.waistCm) }));
  if (!weight.length && !waist.length) return '<p class="empty">Log weight or waist first. The lines show up here.</p>';
  return lineChartSvg([
    { color: '#dff25a', points: weight.map((point) => ({ label: formatThai(point.date), y: point.y })) },
    { color: '#8be7ff', points: weight.map((point) => ({ label: formatThai(point.date), y: point.avg })) },
    { color: '#ffc14d', points: waist },
  ], { aria: 'Weight and waist' });
}

function bodyScreen(state) {
  const date = state.bodyDate || state.ctx.date;
  const entry = state.body.find((item) => item.date === date) || { date, bodyWeightKg: null, waistCm: null, chestCm: null, armCm: null, thighCm: null };
  const avg = rollingAverage(state.body, state.ctx.date, 'bodyWeightKg', 7);
  const change = weeklyWeightChange(state.body, state.ctx.date, state.settings.startDate);
  const latestWaist = state.body
    .filter((item) => item.waistCm != null && item.waistCm !== '')
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const recent = state.body
    .filter((item) => item.bodyWeightKg != null || item.waistCm != null || item.chestCm != null || item.armCm != null || item.thighCm != null)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 14);
  return `<header class="screen-head"><p class="brand">Daizuke</p><h1>Body</h1>
      <p class="dayline">Weigh in the morning before eating. Measure waist weekly.</p>
    </header>
    <form class="stack" data-testid="body">
      <label class="field">Date
        ${thaiDateField('body-date', date)}
      </label>
      <label class="field">Morning weight (kg)
        <input inputmode="decimal" data-edit="body-weight" value="${numValue(entry.bodyWeightKg)}">
      </label>
      <label class="field">Waist (cm)
        <input inputmode="decimal" data-edit="body-waist" value="${numValue(entry.waistCm)}">
      </label>
      <label class="field">Chest (cm) optional
        <input inputmode="decimal" data-edit="body-chest" value="${numValue(entry.chestCm)}">
      </label>
      <label class="field">Arm (cm) optional
        <input inputmode="decimal" data-edit="body-arm" value="${numValue(entry.armCm)}">
      </label>
      <label class="field">Thigh (cm) optional
        <input inputmode="decimal" data-edit="body-thigh" value="${numValue(entry.thighCm)}">
      </label>
      <p class="autosave">${esc(state.notice || 'Saves automatically')}</p>
    </form>
    <section class="stat">
      <p class="stat-k">7-day average</p>
      <p class="stat-v" data-testid="weight-average">${avg == null ? '–' : esc(fmt(avg))}<span> kg</span></p>
      <p class="stat-sub">vs previous week ${esc(signedKg(change))}</p>
    </section>
    <section class="chart-card" data-testid="body-chart">
      <h2>Weight, 7-day average, and waist</h2>
      ${bodyChart(state)}
      <p class="hint"><span class="swatch weight"></span> Weight <span class="swatch avg"></span> 7-day average <span class="swatch waist"></span> Waist</p>
    </section>
    <section class="panel">
      <h2>Latest waist</h2>
      <p class="waist">${latestWaist ? `${esc(fmt(latestWaist.waistCm))} cm · ${esc(formatThai(latestWaist.date))}` : 'Not logged yet'}</p>
    </section>
    <ul class="recent">${recent.map((item) => `<li><span>${esc(formatThai(item.date))}</span><span>${item.bodyWeightKg == null ? '' : `${esc(fmt(item.bodyWeightKg))} kg`}</span><span>${item.waistCm == null ? '' : `${esc(fmt(item.waistCm))} cm`}</span></li>`).join('')}</ul>`;
}

function nutritionFields(draft) {
  if (!draft) return '';
  const field = (label, key) => `<label class="field">${label}<input inputmode="decimal" data-edit="nut-${key}" value="${numValue(draft[key])}"></label>`;
  return `${field('Training day (kcal)', 'trainingKcal')}
    ${field('Rest day (kcal)', 'restKcal')}
    ${field('Protein (g)', 'proteinG')}
    ${field('Protein counts from (g)', 'proteinOnTargetG')}
    ${field('Fat low (g)', 'fatMinG')}
    ${field('Fat high (g)', 'fatMaxG')}
    ${field('Fibre low (g)', 'fibreMinG')}
    ${field('Fibre high (g)', 'fibreMaxG')}
    <label class="field">Effective from ${thaiDateField('nut-effective', draft.effectiveFrom || '2026-12-21')}</label>`;
}

function settingsScreen(state) {
  const when = state.settings.lastBackupAt
    ? formatBackup(state.settings.lastBackupAt)
    : 'Never';
  const persist = state.persistGranted === true
    ? 'Granted'
    : state.persistGranted === false
      ? 'The browser has not granted lasting storage'
      : 'Asking';
  return `<header class="screen-head"><p class="brand">Daizuke</p><h1>Settings</h1></header>
    <section class="panel">
      <h2>Programme start date</h2>
      <p class="dayline" data-testid="programme-start-date">${esc(formatThai(state.settings.startDate))}</p>
      ${state.startDateStatus ? `<p class="hint" role="status" data-testid="start-date-status">${esc(state.startDateStatus)}</p>` : ''}
      ${state.startDateDraft != null ? `
        <label class="field">Choose a date
          <input type="date" data-edit="setting-start-draft" value="${esc(state.startDateDraft)}">
        </label>
        <div class="food-actions">
          <button type="button" class="ghost" data-action="today-start">Today</button>
          <button type="button" class="ghost" data-action="next-monday-start">Next Monday</button>
          <button type="button" class="ghost" data-action="cancel-start-date">Cancel</button>
        </div>
        <button type="button" class="primary" data-action="save-start-date">Save start date</button>
        <p class="hint">Your first workout moves to the date you choose. The spacing between workouts and your history stay the same.</p>`
      : '<button type="button" class="ghost" data-action="edit-start-date">Change start date</button>'}
    </section>
    <section class="panel training-defaults">
      <button type="button" class="ghost" data-action="toggle-training-defaults" aria-expanded="${!!state.trainingDefaultsOpen}">Training defaults</button>
      ${state.trainingDefaultsOpen ? `
      <label class="field">Starting load step (kg)
        <input inputmode="decimal" data-edit="setting-load" value="${esc(state.settings.loadStepKg)}">
      </label>
      <label class="field">Starting assistance step (kg)
        <input inputmode="decimal" data-edit="setting-assist" value="${esc(state.settings.assistStepKg)}">
      </label>
      <label class="field">Starting rest (seconds)
        <input inputmode="numeric" data-edit="setting-rest" value="${esc(state.settings.restSeconds)}">
      </label>
      ` : ''}
    </section>
    <section class="panel">
      <h2>Programme</h2>
      <a class="big-link" href="#/programme">Edit programme</a>
      <p class="hint">Add, remove, swap exercises, edit sets, and switch plans in the app. History follows the exercise id, so renaming does not drop it.</p>
      <button type="button" class="ghost" data-action="ask-reload-seed">Load the starter programme as a new version</button>
    </section>
    <section class="panel">
      <h2>Food targets</h2>
      ${nutritionFields(state.nutritionDraft)}
      <button type="button" class="primary" data-action="save-nutrition">Save targets from the chosen date</button>
      <p class="hint">Before the effective date you can log food, but targets stay hidden. Protein counts as on target from the minimum.</p>
    </section>
    <section class="panel" data-testid="backup-panel">
      <h2>Backup</h2>
      <p class="hint" data-testid="last-backup">Last backup: ${esc(when)} · the 7-day reminder follows the JSON file</p>
      <p class="hint">The downloaded file is the safe copy. Undo below restores only the latest import.</p>
      <button type="button" class="primary" data-action="export-json">Export JSON</button>
      <button type="button" class="secondary" data-action="undo-restore" data-testid="undo-restore" ${state.hasUndo ? '' : 'disabled'}>Undo last import</button>
      <button type="button" class="ghost" data-action="pick-import">Import / restore JSON</button>
      <input id="import-file" type="file" accept="application/json,.json" hidden>
      <button type="button" class="ghost" data-action="export-training">Export training CSV</button>
      <button type="button" class="ghost" data-action="export-body">Export body CSV</button>
      <button type="button" class="ghost" data-action="export-nutrition">Export food CSV</button>
      <p class="hint">CSV is UTF-8 with a BOM so Excel opens it. Training columns: date, programme_week, session, exercise, variant, set_no, load_kg, assist_kg, reps, seconds, plan_name, notes</p>
    </section>
    <section class="panel" data-testid="sync-panel">
      <h2>Google Sheets sync</h2>
      <p class="hint">Off until you add the URL and token. The log on this phone still works. The sheet is a one-way copy and is not pulled back.</p>
      <label class="field">Web app URL
        <input type="url" inputmode="url" autocomplete="off" data-edit="sync-url" value="${esc(state.sync?.url || '')}" placeholder="https://script.google.com/macros/s/…/exec">
      </label>
      <label class="field">Token
        <input type="password" autocomplete="off" data-edit="sync-token" value="${esc(state.sync?.token || '')}">
      </label>
      <button type="button" class="secondary" data-action="sync-test" data-testid="sync-test">Test connection</button>
      <button type="button" class="primary" data-action="sync-now" data-testid="sync-now">Sync now</button>
      <button type="button" class="ghost" data-action="sync-all" data-testid="sync-all">Upload everything</button>
      <p class="hint" data-testid="sync-status">Last sync: ${esc(state.sync?.lastOkAt ? formatBackup(state.sync.lastOkAt) : 'Never')}</p>
      <p class="hint" data-testid="sync-pending">${esc(state.syncPending || 0)} waiting</p>
      ${state.sync?.lastError ? `<p class="hint warn" data-testid="sync-error">${esc(state.sync.lastError)}</p>` : '<p class="hint" data-testid="sync-error"></p>'}
      <details class="help">
        <summary>How to set up your own Google Sheet</summary>
        <ol>
          <li>Create a new Google Sheet in your own account.</li>
          <li>Extensions → Apps Script, then paste all of Code.gs.</li>
          <li>Set a random token in Project Settings → Script properties named DAIZUKE_TOKEN, or in SYNC_TOKEN at the top of the file.</li>
          <li>Deploy → New deployment → Web app, Execute as: Me, Who has access: Anyone</li>
          <li>Paste the /exec URL and the token here, then press Test connection.</li>
          <li>Press Upload everything once. New logs follow on their own.</li>
        </ol>
        <p class="hint">Free. No Google Cloud billing. Data goes only to your sheet. Do not share the URL or token. Exported JSON does not include the token.</p>
      </details>
    </section>
    <section class="panel">
      <h2>Home screen</h2>
      <p class="hint">iPhone: tap Share, then Add to Home Screen, and open the app only from that icon.</p>
      <p class="hint">Android: Chrome menu, then Install app or Add to Home screen.</p>
      ${state.installEvent ? '<button type="button" class="primary" data-action="install-app">Install</button>' : ''}
      <p class="hint">Lasting storage: ${esc(persist)}</p>
      <p class="hint" data-testid="app-version">Version ${esc(APP_VERSION)}</p>
    </section>`;
}

function formatBackup(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${formatThai(date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'))} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function programmeScreen(state) {
  const editor = state.editor;
  if (!editor) return `<header class="screen-head"><h1>Programme</h1></header><p class="empty">Preparing the editor</p>`;
  const plan = editor.plans.find((item) => item.id === editor.planId) || editor.plans[0];
  const session = plan?.sessions.find((item) => item.id === editor.sessionId) || plan?.sessions[0] || null;
  const versions = state.versions.slice().sort((a, b) => (a.effectiveFrom === b.effectiveFrom
    ? (a.createdAt < b.createdAt ? 1 : -1)
    : a.effectiveFrom < b.effectiveFrom ? 1 : -1));
  const activeName = state.ctx.plan?.name || '—';
  const versionList = versions.slice(0, 6).map((version) => `<li>${esc(formatThai(version.effectiveFrom))} · ${version.source === 'seed' ? 'Starter' : 'Edited'}</li>`).join('');
  return `<header class="screen-head">
      <a class="back" href="#/settings">Settings</a>
      <p class="brand">Programme</p>
      <h1>Edit plan</h1>
      <p class="dayline">In use: ${esc(activeName)}</p>
    </header>
    <section class="panel">
      <h2>Switch plan</h2>
      <div class="switch-list">
        ${editor.plans.map((item) => `<div class="switch-row">
          <strong>${esc(item.name)}</strong>
          <small>${item.plannedSessions} sessions/week</small>
          <div class="row-actions">
            <button type="button" class="ghost" data-action="switch-plan" data-plan-id="${esc(item.id)}" data-scope="week">This week</button>
            <button type="button" class="ghost" data-action="switch-plan" data-plan-id="${esc(item.id)}" data-scope="forward">From now on</button>
          </div>
        </div>`).join('')}
      </div>
      <p class="hint">This week only returns to the previous plan next week. From now on stays until you switch again.</p>
    </section>
    <section class="panel">
      <h2>Versions</h2>
      <ul class="version-list">${versionList}</ul>
      <p class="hint">Older sessions keep the set counts from the version that was in effect that day.</p>
    </section>
    ${plan ? programmeEditor(editor, plan, session) : '<p class="empty">No plan</p>'}
    <div class="savebar">
      <label class="field">Effective from
        ${thaiDateField('effective', editor.effectiveFrom)}
      </label>
      <button type="button" class="primary" data-action="save-programme">Save as a new version</button>
      <button type="button" class="ghost" data-action="discard-programme">Discard unsaved edits</button>
      <a class="ghost linkish close-editor" href="#/settings">Back to Settings</a>
    </div>`;
}

function programmeEditor(editor, plan, session) {
  const planTabs = editor.plans.map((item) => `<button type="button" class="tab${item.id === plan.id ? ' is-on' : ''}" data-action="editor-plan" data-plan-id="${esc(item.id)}">${esc(item.name)}</button>`).join('');
  const sessionTabs = plan.sessions.map((item) => `<button type="button" class="tab${item.id === session?.id ? ' is-on' : ''}" data-action="editor-session" data-session-id="${esc(item.id)}">${esc(item.name)}</button>`).join('');
  const cuts = (plan.timeShortCutOrder || []).map((group, index) => `<li>
      <span>${esc(groupLabel(group))}</span>
      <span class="row-actions">
        <button type="button" data-action="move-cut" data-index="${index}" data-dir="-1" aria-label="Up">↑</button>
        <button type="button" data-action="move-cut" data-index="${index}" data-dir="1" aria-label="Down">↓</button>
        <button type="button" data-action="delete-cut" data-index="${index}" aria-label="Delete">✕</button>
      </span>
    </li>`).join('');
  return `<section class="panel">
      <h2>Edit the plan</h2>
      <div class="tabs">${planTabs}</div>
      <label class="field">Plan name
        <input data-edit="plan-name" value="${esc(plan.name)}">
      </label>
      <div class="inline-step">
        <span>Planned sessions</span>
        <button type="button" data-action="plan-count" data-dir="-1">−</button>
        <strong>${esc(plan.plannedSessions)}</strong>
        <button type="button" data-action="plan-count" data-dir="1">+</button>
      </div>
      <div class="inline-step">
        <span>Ramp-in weeks</span>
        <button type="button" data-action="ramp-step" data-dir="-1">−</button>
        <strong>${esc(editor.rampInWeeks)}</strong>
        <button type="button" data-action="ramp-step" data-dir="1">+</button>
      </div>
      <h3>Cut order when short on time</h3>
      <ol class="cut-list">${cuts || '<li class="empty">None yet</li>'}</ol>
      <div class="add-row">
        <input data-edit="new-cut" placeholder="Group id, e.g. hammer-curl" value="${esc(editor.newCut || '')}">
        <button type="button" data-action="add-cut">Add</button>
      </div>
      <div class="tabs">${sessionTabs}</div>
      <div class="row-actions text-actions">
        <button type="button" data-action="add-session">Add session</button>
        <button type="button" data-action="add-plan">Add plan</button>
      </div>
      ${session ? sessionEditor(editor, plan, session) : '<p class="empty">This plan has no sessions</p>'}
    </section>`;
}

function sessionEditor(editor, plan, session) {
  const index = plan.sessions.findIndex((item) => item.id === session.id);
  const slot = session.slots.find((item) => item.id === editor.slotId);
  return `<div class="session-edit">
    <label class="field">Session name
      <input data-edit="session-name" value="${esc(session.name)}">
    </label>
    <label class="field">Day name in CSV
      <input data-edit="session-day" value="${esc(session.dayName || '')}" placeholder="Mon">
    </label>
    <label class="field">Weekday
      <select data-edit="session-weekday">
        <option value=""${session.weekday ? '' : ' selected'}>Not set</option>
        ${WEEKDAY_OPTIONS.map(([value, label, en]) => `<option value="${value}"${Number(session.weekday) === value ? ' selected' : ''}>${label} · ${en}</option>`).join('')}
      </select>
    </label>
    <label class="field">Warm-up note
      <input data-edit="session-warmup" value="${esc(session.warmup || '')}" placeholder="Optional">
    </label>
    <div class="row-actions text-actions">
      <button type="button" data-action="move-session" data-dir="-1" ${index === 0 ? 'disabled' : ''}>Up</button>
      <button type="button" data-action="move-session" data-dir="1" ${index === plan.sessions.length - 1 ? 'disabled' : ''}>Down</button>
      <button type="button" class="danger slim" data-action="ask-delete-session-def">Delete session</button>
    </div>
    ${slot ? slotEditor(editor, plan, session, slot) : slotList(editor, session)}
  </div>`;
}

function slotList(editor, session) {
  const lib = new Map(editor.exerciseLibrary.map((exercise) => [exercise.id, exercise]));
  const rows = session.slots.map((slot, index) => {
    const exercise = lib.get(slot.exerciseId);
    return `<li>
      <button type="button" class="slot-link" data-action="edit-slot" data-slot-id="${esc(slot.id)}">
        <strong>${esc(exercise?.name || slot.exerciseId)}</strong>
        <small>${slot.sets} × ${slot.repsMin}–${slot.repsMax}${slot.superset ? ' · superset' : ''}${slot.timeShortGroup ? ` · cut: ${esc(groupLabel(slot.timeShortGroup))}` : ''}</small>
      </button>
      <span class="row-actions">
        <button type="button" data-action="move-slot" data-index="${index}" data-dir="-1" aria-label="Up">↑</button>
        <button type="button" data-action="move-slot" data-index="${index}" data-dir="1" aria-label="Down">↓</button>
      </span>
    </li>`;
  }).join('');
  return `<h3>Exercises</h3>
    <ul class="slot-list">${rows || '<li class="empty">No exercises yet</li>'}</ul>
    <button type="button" class="primary" data-action="add-slot">Add exercise</button>`;
}

function slotEditor(editor, plan, session, slot) {
  const exercise = editor.exerciseLibrary.find((item) => item.id === slot.exerciseId);
  const groups = [...new Set(session.slots.map((item) => item.superset).filter(Boolean))];
  const options = editor.exerciseLibrary.map((item) => `<option value="${esc(item.id)}"${item.id === slot.exerciseId ? ' selected' : ''}>${esc(item.name)}</option>`).join('');
  const creating = editor.creating;
  const createBlock = creating
    ? `<div class="create-box">
        <label class="field">Exercise name
          <input data-edit="new-name" value="${esc(creating.name)}">
        </label>
        <label class="field">How to log
          <select data-edit="new-tracking">${TRACKING_OPTIONS.map(([id, label]) => `<option value="${id}"${creating.tracking === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
        </label>
        <label class="field">Primary muscle
          <select data-edit="new-muscle">${MUSCLES.map(([id, label]) => `<option value="${id}"${creating.primaryMuscle === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
        </label>
        <label class="field">Load step (blank = default)
          <input inputmode="decimal" data-edit="new-load" value="${esc(creating.loadStepKg)}">
        </label>
        <label class="field">Assistance step (blank = default)
          <input inputmode="decimal" data-edit="new-assist" value="${esc(creating.assistStepKg)}">
        </label>
        <label class="field">Note on the card
          <input data-edit="new-note" value="${esc(creating.coachNote)}">
        </label>
        <div class="row-actions text-actions">
          <button type="button" class="primary" data-action="create-exercise">Use this exercise</button>
          <button type="button" class="ghost" data-action="cancel-create">Cancel</button>
        </div>
      </div>`
    : '<button type="button" class="ghost" data-action="start-create">New exercise</button>';
  const variants = (exercise?.variants || []).map((variant) => `<li><span>${esc(variant.name)}</span><button type="button" data-action="remove-variant" data-variant-id="${esc(variant.id)}">Remove</button></li>`).join('');
  return `<div class="slot-edit">
    <button type="button" class="back-btn" data-action="close-slot">← All exercises</button>
    <h3>Edit exercise</h3>
    <label class="field">Swap to
      <select data-edit="slot-exercise">${options}</select>
    </label>
    <p class="hint">Exercise id: ${esc(slot.exerciseId)}. History follows this id, so swapping back shows the old log.</p>
    ${createBlock}
    ${exercise ? `<label class="field">Display name
        <input data-edit="exercise-name" value="${esc(exercise.name)}">
      </label>
      <label class="field">How to log
        <select data-edit="exercise-tracking">${TRACKING_OPTIONS.map(([id, label]) => `<option value="${id}"${exercise.tracking === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
      </label>
      <label class="field">Primary muscle
        <select data-edit="exercise-muscle">${MUSCLES.map(([id, label]) => `<option value="${id}"${exercise.primaryMuscle === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
      </label>
      <label class="field">Secondary muscle (counts as half a set)
        <select data-edit="exercise-secondary">
          <option value=""${!exercise.secondaryMuscle ? ' selected' : ''}>None</option>
          ${MUSCLES.map(([id, label]) => `<option value="${id}"${exercise.secondaryMuscle === id ? ' selected' : ''}>${label}</option>`).join('')}
        </select>
      </label>
      <label class="field">Equipment
        <select data-edit="exercise-equipment">${EQUIPMENT_OPTIONS.map(([id, label]) => `<option value="${id}"${(exercise.equipment || '') === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
      </label>
      <label class="field">Load step for this exercise (blank = default, dumbbells 2 kg)
        <input inputmode="decimal" data-edit="exercise-load" value="${exercise.loadStepKg ?? ''}">
      </label>
      <label class="field">Hints when the range is completed (one per line)
        <textarea data-edit="exercise-hints">${esc((exercise.progressionHints || []).join('\n'))}</textarea>
      </label>
      <label class="field">Add time target when the range is completed (seconds, blank = none)
        <input inputmode="numeric" data-edit="exercise-time-step" value="${exercise.timeStepSeconds ?? ''}">
      </label>
      <label class="field">Assistance step for this exercise (blank = default)
        <input inputmode="decimal" data-edit="exercise-assist" value="${exercise.assistStepKg ?? ''}">
      </label>
      <label class="field">Note on the card
        <input data-edit="exercise-note" value="${esc(exercise.coachNote || '')}">
      </label>
      <h3>Variations (separate history)</h3>
      <ul class="variant-edit">${variants || '<li class="empty">None — this exercise has one history</li>'}</ul>
      <div class="add-row">
        <input data-edit="new-variant" placeholder="e.g. Hack Squat" value="${esc(editor.newVariant || '')}">
        <button type="button" data-action="add-variant">Add</button>
      </div>` : ''}
    <div class="triple">
      <label class="field">Sets<input inputmode="numeric" data-edit="slot-sets" value="${esc(slot.sets)}"></label>
      <label class="field">Reps min<input inputmode="numeric" data-edit="slot-min" value="${esc(slot.repsMin)}"></label>
      <label class="field">Reps max<input inputmode="numeric" data-edit="slot-max" value="${esc(slot.repsMax)}"></label>
    </div>
    <label class="field">Superset
      <select data-edit="slot-superset">
        <option value=""${!slot.superset ? ' selected' : ''}>Not paired</option>
        ${groups.map((group) => `<option value="${esc(group)}"${slot.superset === group ? ' selected' : ''}>${esc(group)}</option>`).join('')}
        <option value="__new__">New pair</option>
      </select>
    </label>
    <label class="field">Short-on-time group
      <select data-edit="slot-group">
        <option value=""${!slot.timeShortGroup ? ' selected' : ''}>Do not hide</option>
        ${(plan.timeShortCutOrder || []).map((group) => `<option value="${esc(group)}"${slot.timeShortGroup === group ? ' selected' : ''}>${esc(groupLabel(group))}</option>`).join('')}
      </select>
    </label>
    <button type="button" class="danger" data-action="delete-slot">Remove this exercise from the session</button>
  </div>`;
}

function plansSheet(state) {
  const plans = state.ctx.version?.plans || [];
  return `<div class="sheet-backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-labelledby="sheet-title">
      <h2 id="sheet-title">Change plan</h2>
      ${plans.map((plan) => `<div class="switch-row">
        <strong>${esc(plan.name)}</strong>
        <small>${plan.plannedSessions} sessions/week${plan.id === state.ctx.plan?.id ? ' · in use' : ''}</small>
        <div class="row-actions">
          <button type="button" class="ghost" data-action="switch-plan" data-plan-id="${esc(plan.id)}" data-scope="week">This week</button>
          <button type="button" class="ghost" data-action="switch-plan" data-plan-id="${esc(plan.id)}" data-scope="forward">From now on</button>
        </div>
      </div>`).join('')}
      <button type="button" class="ghost" data-action="close-sheet">Close</button>
    </div>`;
}

function confirmSheet(state) {
  const confirm = state.confirm;
  const testId = confirm.kind === 'shellfish' ? 'shellfish-warning' : confirm.kind === 'new-day' ? 'new-day-prompt' : 'confirm-sheet';
  const preview = confirm.preview;
  const previewHtml = preview
    ? `<ul data-testid="restore-preview"><li>Sessions ${preview.sessions}</li><li>Body days ${preview.bodyDays}</li><li>Food entries ${preview.foodEntries}</li><li>Backup date ${preview.exportedAt ? esc(formatThai(String(preview.exportedAt).slice(0, 10))) : 'No date'}</li></ul>`
    : '';
  return `<div class="sheet-backdrop" data-action="confirm-no"></div>
    <div class="sheet" role="dialog" data-testid="${testId}">
      <h2>${esc(confirm.title)}</h2>
      <p>${esc(confirm.body)}</p>
      ${previewHtml}
      <button type="button" class="danger" data-action="confirm-yes">${esc(confirm.yes)}</button>
      <button type="button" class="ghost" data-action="confirm-no">${esc(confirm.no || 'Cancel')}</button>
    </div>`;
}

function banner(state) {
  if (state.standalone) return '';
  return `<aside class="banner" data-testid="install-banner">
    <p>Add this to your home screen and open it only from the icon. A browser tab can lose data after about 7 days unused.</p>
    ${state.installEvent ? '<button type="button" data-action="install-app">Install</button>' : ''}
  </aside>`;
}

function timerBar(state) {
  if (!state.timer) return '';
  if (state.route.name !== 'today' && state.route.name !== 'session') return '';
  const left = Math.max(0, Math.round((state.timer.endsAt - Date.now()) / 1000));
  return `<div class="timer${left === 0 ? ' is-done' : ''}" data-testid="rest-timer">
    <div>
      <span>Rest</span>
      <strong data-testid="rest-remaining">${formatClock(left)}</strong>
    </div>
    <div class="row-actions">
      <button type="button" data-action="timer-step" data-dir="-15">−15</button>
      <button type="button" data-action="timer-step" data-dir="15">+15</button>
      <button type="button" data-action="timer-skip">Skip</button>
    </div>
  </div>`;
}

function nav(state) {
  const name = state.route.name === 'session' ? 'history' : state.route.name === 'programme' ? 'settings' : state.route.name;
  const items = [
    ['today', 'Today', '#/today'],
    ['food', 'Food', '#/food'],
    ['history', 'History', '#/history'],
    ['week', 'Week', '#/week'],
    ['body', 'Body', '#/body'],
    ['settings', 'Settings', '#/settings'],
  ];
  return `<nav class="nav">${items.map(([id, label, href]) => `<a href="${href}" class="${name === id ? 'is-on' : ''}" data-testid="nav-${id}">${icon(id)}<span>${label}</span></a>`).join('')}</nav>`;
}

function screen(state) {
  switch (state.route.name) {
    case 'today': return todayScreen(state);
    case 'history': return historyScreen(state);
    case 'session': return sessionScreen(state);
    case 'exercise': return exerciseScreen(state);
    case 'week': return weekScreen(state);
    case 'food': return foodScreen(state);
    case 'body': return bodyScreen(state);
    case 'settings': return settingsScreen(state);
    case 'programme': return programmeScreen(state);
    default: return todayScreen(state);
  }
}

export function renderApp(state) {
  if (state.error) {
    return `<main class="main"><p class="empty">${esc(state.error)}</p></main>`;
  }
  if (!state.ready) {
    return `<main class="main"><p class="empty">Opening the log…</p></main>`;
  }
  const testid = state.route.name === 'today' ? 'screen-today'
    : state.route.name === 'week' ? 'screen-week'
      : state.route.name === 'body' ? 'screen-body'
        : `screen-${state.route.name}`;
  return `${banner(state)}
    ${state.restoreError ? `<aside class="banner error" data-testid="restore-error">${esc(state.restoreError)}</aside>` : ''}
    <main class="main" data-testid="${testid}">${screen(state)}</main>
    ${timerBar(state)}
    ${nav(state)}
    ${state.sheet === 'plans' ? plansSheet(state) : ''}
    ${state.confirm ? confirmSheet(state) : ''}
    ${state.restoring ? '<div class="lock" data-testid="restore-lock">Importing…</div>' : ''}
    ${state.toast ? `<p class="toast" data-testid="error-toast">${esc(state.toast)}</p>` : ''}`;
}
