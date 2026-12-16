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
  'shoulder-pair': 'ไหล่ (Lateral + Rear / Face)',
  'db-ohp': 'DB OHP',
};

const WEEKDAY_OPTIONS = [
  [1, 'จันทร์', 'Mon'],
  [2, 'อังคาร', 'Tue'],
  [3, 'พุธ', 'Wed'],
  [4, 'พฤหัสบดี', 'Thu'],
  [5, 'ศุกร์', 'Fri'],
  [6, 'เสาร์', 'Sat'],
  [7, 'อาทิตย์', 'Sun'],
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
    return `<p class="finish-summary" data-testid="finish-summary">จบการฝึกแล้ว · ทำแล้ว ${done} เซต${minutes == null ? '' : ` · ใช้เวลา ${minutes} นาที`}</p>
      <button type="button" class="secondary" data-action="resume-session" data-log-id="${esc(log.id)}" data-testid="resume-workout">ทำต่อ</button>`;
  }
  return `<button type="button" class="primary" data-action="finish-session" data-log-id="${esc(log.id)}" data-testid="finish-workout">จบการฝึก</button>`;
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
    <button type="button" class="step" data-action="step" data-log-id="${esc(logId)}" data-slot-id="${esc(slotId)}" data-set-no="${setNo}" data-field="${field}" data-dir="-1" aria-label="ลด${esc(label)}">−</button>
    <label class="step-field">
      <input autocomplete="off" inputmode="${mode}" enterkeyhint="done" data-log-id="${esc(logId)}" data-slot-id="${esc(slotId)}" data-set-no="${setNo}" data-field="${field}" value="${numValue(value)}" aria-label="${esc(label)}">
      <span>${esc(label)}</span>
    </label>
    <button type="button" class="step" data-action="step" data-log-id="${esc(logId)}" data-slot-id="${esc(slotId)}" data-set-no="${setNo}" data-field="${field}" data-dir="1" aria-label="เพิ่ม${esc(label)}">+</button>
  </div>`;
}

function difficultyNote(exercise, target) {
  if (target?.reason !== 'add-difficulty') return '';
  const hints = (target.progressionHints || []).slice();
  if ((exercise.variants || []).length) {
    hints.push(`หรือไปท่าที่ยากขึ้น: ${(exercise.variants || []).map((variant) => variant.name).join(' / ')}`);
  }
  const next = target.nextSeconds != null
    ? `<p data-testid="next-time">เป้าครั้งหน้า ${esc(target.nextSeconds)} วิ</p>`
    : '';
  const detail = hints.length ? ` · ${esc(hints.join(' / '))}` : '';
  return `<p class="signal" data-testid="bw-signal">ทำครบแล้ว ครั้งหน้าเพิ่มความยาก${detail}</p>${next}`;
}

function exerciseCard(state, log, exercise) {
  const info = cardTarget(state, log, exercise);
  const equipment = exercise.equipment || libExercise(versionFor(state, log), exercise.exerciseId)?.equipment;
  const variantHref = exercise.variantId ? `/${encodeURIComponent(exercise.variantId)}` : '';
  const weightLabel = loadUnit(equipment);
  const fields = exercise.tracking === 'seconds'
    ? [['seconds', 'วิ']]
    : exercise.tracking === 'reps'
      ? [['reps', 'เรป']]
      : exercise.tracking === 'assist'
        ? [['assistKg', 'แรงช่วย กก.'], ['reps', 'เรป']]
        : [['loadKg', weightLabel], ['reps', 'เรป']];
  const activeIndex = exercise.sets.findIndex((set) => !set.confirmed);
  const sets = exercise.sets.map((set, index) => {
    if (set.confirmed) {
      return `<div class="set is-done">
        <span class="set-no">${set.setNo}</span>
        <strong>${esc(formatPerformed(set, exercise.tracking, equipment))}</strong>
        <button type="button" data-action="edit-set" data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-set-no="${set.setNo}">แก้</button>
      </div>`;
    }
    const current = index === activeIndex ? ' is-current' : '';
    return `<div class="set${current}">
      <div class="set-label">เซต ${set.setNo}</div>
      ${fields.map(([field, label]) => stepper(log.id, exercise.slotId, set.setNo, field, set[field], label)).join('')}
      <button type="button" class="confirm" data-action="confirm-set" data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-set-no="${set.setNo}">บันทึกเซต</button>
      <details class="note-field">
        <summary>โน้ต</summary>
        <input data-log-id="${esc(log.id)}" data-slot-id="${esc(exercise.slotId)}" data-set-no="${set.setNo}" data-field="notes" value="${esc(set.notes || '')}" placeholder="ไม่จำเป็น" enterkeyhint="done">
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
    <p class="target" data-testid="target-line"><span>เป้าวันนี้</span> ${esc(targetText(info.target))}</p>
    ${difficultyNote(exercise, info.target)}
    <p class="last" data-testid="last-time"><span>ครั้งที่แล้ว</span> ${esc(lastTimeText(info.history, exercise.tracking, equipment))}</p>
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
    return `<section class="superset"><p class="ss-label">ซูเปอร์เซต</p>${inner}</section>`;
  }).join('');
  const done = visible.reduce((sum, exercise) => sum + confirmedSets(exercise.sets).length, 0);
  const total = visible.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  const cutLabels = (log.timeShortCutOrder || []).map(groupLabel).join(' → ');
  return `<div class="session-tools">
      <button type="button" class="toggle${log.timeShort ? ' is-on' : ''}" data-action="toggle-short" data-log-id="${esc(log.id)}" aria-pressed="${log.timeShort}" data-testid="time-short">โหมดเวลาสั้น</button>
      <div class="rest-default" data-testid="rest-default">
        <button type="button" data-action="rest-default" data-dir="-1" aria-label="ลดเวลาพัก">−</button>
        <span>พัก ${esc(state.settings.restSeconds)} วิ</span>
        <button type="button" data-action="rest-default" data-dir="1" aria-label="เพิ่มเวลาพัก">+</button>
      </div>
    </div>
    ${cutLabels ? `<p class="cut-order">ลำดับที่ตัด: ${esc(cutLabels)}</p>` : ''}
    ${log.timeShort && hidden ? `<p class="hidden-note">ซ่อน ${hidden} ท่า</p>` : ''}
    <p class="progress" data-testid="set-progress">บันทึกแล้ว ${done}/${total} เซต <span data-testid="save-state">${esc(state.notice || '')}</span></p>
    ${finishBlock(log)}
    ${log.warmup ? `<p class="warmup"><span>วอร์มอัพ</span> ${esc(log.warmup)}</p>` : ''}
    ${cards}`;
}

function todayScreen(state) {
  const { ctx } = state;
  const log = logById(state, state.openLogId);
  const plan = ctx.plan;
  const sessions = plan?.sessions || [];
  const reminder = ctx.staleBackup
    ? `<aside class="remind" data-testid="backup-reminder">
        <p>${state.settings.lastBackupAt ? 'สำรองข้อมูลล่าสุดเกิน 7 วันแล้ว' : 'ยังไม่เคยสำรองข้อมูล'} — ส่งออก JSON เก็บไว้นอกเครื่อง กันข้อมูลหาย</p>
        <a href="#/settings">ส่งออก JSON</a>
      </aside>`
    : '';
  const ramp = ctx.ramp
    ? `<p class="ramp-note" data-testid="ramp-note"><strong data-testid="ramp-badge">ปรับตัว</strong> ${esc(RAMP_NOTE)}<span>หยุดทุกเซตโดยเหลือแรงอีก 2–3 ครั้ง</span></p>`
    : '';
  const weekLabel = ctx.week > 0 ? `สัปดาห์ที่ ${ctx.week}` : 'ก่อนวันเริ่มโปรแกรม';
  const head = `<header class="screen-head">
      <p class="brand">Daizuke</p>
      <h1>วันนี้</h1>
      <p class="dayline">${esc(weekdayTh(ctx.date))} ${esc(formatThai(ctx.date))}</p>
      <div class="pills">
        <span class="pill" data-testid="week-label">${esc(weekLabel)}</span>
        ${ctx.ramp ? '<span class="pill warn">ช่วงปรับตัว</span>' : ''}
        <button type="button" class="pill button" data-action="open-plans" data-testid="plan-name">${esc(plan?.name || 'ไม่มีแผน')}</button>
      </div>
    </header>`;

  if (!plan) {
    return `${head}${reminder}<p class="empty">ยังไม่มีแผนใช้การ</p>`;
  }
  if (!log) {
    const picks = sessions.length
      ? sessions.map((session) => `<button type="button" class="pick" data-action="start-session" data-session-id="${esc(session.id)}" data-testid="session-pick">${esc(session.name)}<small>${esc(weekdayName(session.weekday))} · ${esc(session.dayName || '')}</small></button>`).join('')
      : '<p class="empty">แผนนี้ยังไม่มีเซสชัน เพิ่มได้ที่ตั้งค่า → โปรแกรม</p>';
    return `${head}${reminder}
      <section class="rest" data-testid="rest-day">
        <h2>วันพัก</h2>
        <p>ไม่มีเซสชันในวันนี้ ถ้าจะฝึก เลือกเซสชันด้านล่าง</p>
        <div class="picks">${picks}</div>
      </section>`;
  }

  const other = sessions.filter((session) => session.id !== log.sessionId);
  const switcher = other.length
    ? `<details class="switcher"><summary>เปลี่ยนเซสชัน</summary><div class="picks">${other.map((session) => `<button type="button" class="pick" data-action="start-session" data-session-id="${esc(session.id)}">${esc(session.name)}<small>${esc(weekdayName(session.weekday))}</small></button>`).join('')}</div></details>`
    : '';
  return `${head}${reminder}${ramp}
    <h2 class="session-title" data-testid="session-name">${esc(log.sessionName)}</h2>
    <p class="hint" data-testid="logged-plan">${esc(log.planName || plan?.name || '')}</p>
    ${switcher}
    ${sessionBody(state, log)}`;
}

function weekdayName(weekday) {
  return WEEKDAY_OPTIONS.find((item) => item[0] === weekday)?.[1] || 'ไม่ระบุวัน';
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
        <strong>${esc(session.sessionName || 'เซสชัน')}</strong>
        <small>${esc(session.planName || '')} · ${sets} เซต · <em data-testid="history-status">${esc(sessionHistoryStatus(session))}</em> · สัปดาห์ที่ ${esc(session.programmeWeek || '–')}</small>
      </a>`;
    }).join('')
    : '<p class="empty">ยังไม่มีเซสชันที่บันทึก เซตจะโผล่ที่นี่หลังกดบันทึกเซต</p>';
  return `<header class="screen-head"><p class="brand">Daizuke</p><h1>ประวัติ</h1></header><div class="hist-list">${list}</div>`;
}

function sessionScreen(state) {
  const log = state.sessions.find((session) => session.id === state.route.id);
  if (!log) {
    return `<header class="screen-head"><a class="back" href="#/history">กลับ</a><h1>ไม่พบเซสชัน</h1></header>`;
  }
  return `<header class="screen-head">
      <a class="back" href="#/history">ประวัติ</a>
      <h1>${esc(log.sessionName || 'เซสชัน')}</h1>
      <p class="dayline">${esc(weekdayTh(log.date))} ${esc(formatThai(log.date))} · สัปดาห์ที่ ${esc(log.programmeWeek || '–')}</p>
    </header>
    ${sessionBody(state, log)}
    <button type="button" class="danger" data-action="ask-delete-session" data-log-id="${esc(log.id)}">ลบเซสชันนี้</button>`;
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
    ? '1RM โดยประมาณ (Epley)'
    : metric === 'reps'
      ? (tracking === 'seconds' ? 'วินาทีสูงสุด' : 'เรปสูงสุด')
      : (tracking === 'assist' ? 'แรงช่วย (กก.) — ยิ่งต่ำยิ่งดี' : chartCaption(tracking, lib?.equipment));
  const table = emptyVariant
    ? '<p class="empty">เลือกตัวแปรของท่า เพื่อดูประวัติแยกกัน</p>'
    : shown.length
      ? `<table class="grid"><thead><tr><th>วันที่</th><th>เซสชัน</th><th>เซตที่ดีที่สุด</th><th>รวม</th></tr></thead><tbody>
          ${shown.map((row) => {
            const best = bestSet(row.exercise.sets, tracking);
            const total = totalWork(row.exercise.sets, tracking);
            const unit = tracking === 'seconds' ? ' วิ' : '';
            return `<tr><td><a href="#/history/${encodeURIComponent(row.session.id)}">${esc(formatThai(row.session.date))}</a></td><td>${esc(row.session.sessionName || '')}</td><td>${esc(best ? formatPerformed(best, tracking, lib?.equipment || row.exercise.equipment) : '–')}</td><td>${esc(total)}${esc(unit)}</td></tr>`;
          }).join('')}
        </tbody></table>`
      : '<p class="empty">ยังไม่มีเซตที่ยืนยันของท่านี้</p>';
  return `<header class="screen-head">
      <a class="back" href="#/today">วันนี้</a>
      <p class="brand">ประวัติท่า</p>
      <h1>${esc(title)}</h1>
      <p class="dayline">${esc(muscleName(lib?.primaryMuscle || shown[0]?.exercise.primaryMuscle))}</p>
    </header>
    ${chips}
    <section class="chart-card" data-testid="exercise-chart">
      <h2>${esc(metricLabel)}</h2>
      <div class="meals">
        <button type="button" class="${metric === 'load' ? 'is-on' : ''}" data-action="chart-metric" data-metric="load">${tracking === 'assist' ? 'แรงช่วย' : 'น้ำหนัก'}</button>
        <button type="button" class="${metric === 'reps' ? 'is-on' : ''}" data-action="chart-metric" data-metric="reps">${tracking === 'seconds' ? 'วินาที' : 'เรป'}</button>
        <button type="button" class="${metric === 'e1rm' ? 'is-on' : ''}" data-action="chart-metric" data-metric="e1rm">1RM</button>
      </div>
      ${lowerBetter ? '<p class="hint">เส้นนี้คือแรงช่วย ยิ่งต่ำยิ่งดี</p>' : ''}
      ${metric === 'e1rm' ? '<p class="hint" data-testid="e1rm-note">ค่าประมาณเพื่อดูแนวโน้มเท่านั้น เซตยังเหลือแรงสำรอง</p>' : ''}
      ${metric === 'e1rm' && tracking === 'assist' ? '<p class="hint">คิดจากน้ำหนักตัวเฉลี่ย 7 วัน ลบแรงช่วย ถ้าช่วงนั้นไม่มีตาชั่ง ใช้ครั้งล่าสุดก่อนหน้านั้น</p>' : ''}
      ${emptyVariant ? '' : (points.length ? lineChartSvg([{ name: metricLabel, color: '#dff25a', points }], { aria: metricLabel }) : '<p class="empty">ยังไม่มีจุดบนกราฟ</p>')}
    </section>
    ${table}`;
}

function lineChart(points) {
  if (!points.length) return '<p class="empty">ยังไม่มีจุดบนกราฟ</p>';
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
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="กราฟ">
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
    dayTypeFor,
    nutritionTargetOn,
    dailyTotals,
    kcalTarget,
  );
  const list = (title, items) => (items.length ? `<p><strong>${title}</strong> ${items.map((item) => esc(item)).join(', ')}</p>` : '');
  const muscles = (title, items) => (items.length
    ? `<p><strong>${title}</strong> ${items.map((item) => `${esc(muscleName(item.id))} ${fmtSets(item.count)}`).join(', ')}</p>`
    : '');
  return `<section class="panel" data-testid="week-insight">
    <h2>สรุปสัปดาห์</h2>
    <p>เซสชัน ${done}/${planned}</p>
    ${list('พัฒนาแล้ว', progress.progressed)}
    ${list('ค้าง 3 ครั้งขึ้นไป', progress.stalled)}
    ${list('ถอย', progress.regressed)}
    ${adherence.warn ? muscles('ต่ำกว่าแผน', adherence.under) : '<p class="hint">ยังไม่เตือนกลุ่มกล้ามเนื้อ จนกว่าจะมีเซตที่บันทึก</p>'}
    ${food ? `<p><strong>อาหาร</strong> เฉลี่ย ${esc(fmt(food.kcal))} / ${esc(fmt(food.kcalTarget))} kcal · โปรตีน ${esc(fmt(food.protein))} / ${esc(fmt(food.proteinTarget))} ก. จาก ${food.days} วัน</p>` : '<p class="hint">ยังไม่มีบันทึกอาหารในสัปดาห์นี้</p>'}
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
  const low = Number(state.settings.muscleLow ?? 8);
  const high = Number(state.settings.muscleHigh ?? 20);
  const planned = plannedMuscleSets(active.plan, version?.exerciseLibrary || [], Math.max(week, 1), version?.rampInWeeks ?? 2);
  const adherence = adherenceWarnings(counts, planned);
  const rows = ordered.length
    ? ordered.map((id) => {
      const count = counts[id] || 0;
      const band = state.settings.muscleBands?.[id] || { low, high };
      const short = adherence.warn && adherence.under.some((item) => item.id === id);
      const mark = short ? ' · ต่ำกว่าแผน' : '';
      return `<li><span>${esc(muscleName(id))}${mark}<small>อ้างอิง ${esc(band.low)}–${esc(band.high)}</small></span><strong>${fmtSets(count)}</strong></li>`;
    }).join('')
    : '<li class="empty">ยังไม่มีเซตที่ยืนยันในสัปดาห์นี้</li>';
  const title = week > 0 ? `สัปดาห์ที่ ${week}` : 'ก่อนเริ่มโปรแกรม';
  return `<header class="screen-head">
      <p class="brand">Daizuke</p>
      <h1>สัปดาห์</h1>
      <div class="week-nav">
        <button type="button" data-action="week-shift" data-dir="-1" aria-label="สัปดาห์ก่อน">‹</button>
        <div>
          <strong data-testid="week-title">${esc(title)}</strong>
          <small>${esc(formatThai(start))} – ${esc(formatThai(end))}</small>
        </div>
        <button type="button" data-action="week-shift" data-dir="1" aria-label="สัปดาห์ถัดไป">›</button>
      </div>
    </header>
    ${insightCard(state, start, end, done, active.plannedSessions, adherence)}
    <section class="stat" data-testid="weekly">
      <p class="stat-k">เซสชันที่ฝึก / แผน</p>
      <p class="stat-v" data-testid="planned-count">${done}<span>/${active.plannedSessions}</span></p>
      <p class="stat-sub">${esc(active.plan?.name || 'ไม่มีแผน')} · แผน ${active.plannedSessions} วัน</p>
    </section>
    <section class="stat">
      <p class="stat-k">น้ำหนักเฉลี่ย 7 วัน</p>
      <p class="stat-v">${avg == null ? '–' : esc(fmt(avg))}<span> กก.</span></p>
      <p class="stat-sub">เทียบสัปดาห์ก่อน ${esc(signedKg(change))}</p>
    </section>
    <section class="panel">
      <h2>เซตหนักต่อกลุ่มกล้ามเนื้อ</h2>
      <ul class="muscles">${rows}</ul>
    </section>`;
}

function bodyChart(state) {
  const weight = movingAverage(state.body, 'bodyWeightKg', 7);
  const waist = (state.body || [])
    .filter((entry) => entry.waistCm != null && entry.waistCm !== '')
    .map((entry) => ({ label: formatThai(entry.date), y: Number(entry.waistCm) }));
  if (!weight.length && !waist.length) return '<p class="empty">บันทึกน้ำหนักหรือรอบเอวก่อน เส้นจะขึ้นที่นี่</p>';
  return lineChartSvg([
    { color: '#dff25a', points: weight.map((point) => ({ label: formatThai(point.date), y: point.y })) },
    { color: '#8be7ff', points: weight.map((point) => ({ label: formatThai(point.date), y: point.avg })) },
    { color: '#ffc14d', points: waist },
  ], { aria: 'น้ำหนักและรอบเอว' });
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
  return `<header class="screen-head"><p class="brand">Daizuke</p><h1>ร่างกาย</h1>
      <p class="dayline">ชั่งเช้า ก่อนกิน · เอววัดรายสัปดาห์</p>
    </header>
    <form class="stack" data-testid="body">
      <label class="field">วันที่
        ${thaiDateField('body-date', date)}
      </label>
      <label class="field">น้ำหนักเช้า (กก.)
        <input inputmode="decimal" data-edit="body-weight" value="${numValue(entry.bodyWeightKg)}">
      </label>
      <label class="field">รอบเอว (ซม.)
        <input inputmode="decimal" data-edit="body-waist" value="${numValue(entry.waistCm)}">
      </label>
      <label class="field">รอบอก (ซม.) ไม่บังคับ
        <input inputmode="decimal" data-edit="body-chest" value="${numValue(entry.chestCm)}">
      </label>
      <label class="field">รอบแขน (ซม.) ไม่บังคับ
        <input inputmode="decimal" data-edit="body-arm" value="${numValue(entry.armCm)}">
      </label>
      <label class="field">รอบขา (ซม.) ไม่บังคับ
        <input inputmode="decimal" data-edit="body-thigh" value="${numValue(entry.thighCm)}">
      </label>
      <p class="autosave">${esc(state.notice || 'บันทึกอัตโนมัติ')}</p>
    </form>
    <section class="stat">
      <p class="stat-k">เฉลี่ย 7 วัน</p>
      <p class="stat-v" data-testid="weight-average">${avg == null ? '–' : esc(fmt(avg))}<span> กก.</span></p>
      <p class="stat-sub">เทียบสัปดาห์ก่อน ${esc(signedKg(change))}</p>
    </section>
    <section class="chart-card" data-testid="body-chart">
      <h2>น้ำหนัก เฉลี่ย 7 วัน และรอบเอว</h2>
      ${bodyChart(state)}
      <p class="hint"><span class="swatch weight"></span> น้ำหนัก <span class="swatch avg"></span> เฉลี่ย 7 วัน <span class="swatch waist"></span> เอว</p>
    </section>
    <section class="panel">
      <h2>รอบเอวล่าสุด</h2>
      <p class="waist">${latestWaist ? `${esc(fmt(latestWaist.waistCm))} ซม. · ${esc(formatThai(latestWaist.date))}` : 'ยังไม่ได้บันทึก'}</p>
    </section>
    <ul class="recent">${recent.map((item) => `<li><span>${esc(formatThai(item.date))}</span><span>${item.bodyWeightKg == null ? '' : `${esc(fmt(item.bodyWeightKg))} กก.`}</span><span>${item.waistCm == null ? '' : `${esc(fmt(item.waistCm))} ซม.`}</span></li>`).join('')}</ul>`;
}

function nutritionFields(draft) {
  if (!draft) return '';
  const field = (label, key) => `<label class="field">${label}<input inputmode="decimal" data-edit="nut-${key}" value="${numValue(draft[key])}"></label>`;
  return `${field('วันฝึก (kcal)', 'trainingKcal')}
    ${field('วันพัก (kcal)', 'restKcal')}
    ${field('โปรตีน (ก.)', 'proteinG')}
    ${field('โปรตีนถึงเกณฑ์ตั้งแต่ (ก.)', 'proteinOnTargetG')}
    ${field('ไขมันต่ำ (ก.)', 'fatMinG')}
    ${field('ไขมันสูง (ก.)', 'fatMaxG')}
    ${field('ไฟเบอร์ต่ำ (ก.)', 'fibreMinG')}
    ${field('ไฟเบอร์สูง (ก.)', 'fibreMaxG')}
    <label class="field">มีผลตั้งแต่ ${thaiDateField('nut-effective', draft.effectiveFrom || '2026-12-21')}</label>`;
}

function settingsScreen(state) {
  const when = state.settings.lastBackupAt
    ? formatBackup(state.settings.lastBackupAt)
    : 'ยังไม่เคย';
  const persist = state.persistGranted === true
    ? 'ได้รับแล้ว'
    : state.persistGranted === false
      ? 'เบราว์เซอร์ยังไม่ให้เก็บถาวร'
      : 'กำลังขอ';
  return `<header class="screen-head"><p class="brand">Daizuke</p><h1>ตั้งค่า</h1></header>
    <section class="panel">
      <h2>ค่าที่ใช้ตอนฝึก</h2>
      <label class="field">ขั้นน้ำหนักเริ่มต้น (กก.)
        <input inputmode="decimal" data-edit="setting-load" value="${esc(state.settings.loadStepKg)}">
      </label>
      <label class="field">ขั้นแรงช่วยเริ่มต้น (กก.)
        <input inputmode="decimal" data-edit="setting-assist" value="${esc(state.settings.assistStepKg)}">
      </label>
      <label class="field">เวลาพักเริ่มต้น (วินาที)
        <input inputmode="numeric" data-edit="setting-rest" value="${esc(state.settings.restSeconds)}">
      </label>
      <label class="field">วันเริ่มโปรแกรม
        ${thaiDateField('setting-start', state.settings.startDate)}
      </label>
      <label class="field">เซตต่อกล้าม ต่ำกว่านี้ถือว่าน้อย
        <input inputmode="decimal" data-edit="setting-muscle-low" value="${numValue(state.settings.muscleLow ?? 8)}">
      </label>
      <label class="field">เซตต่อกล้าม สูงกว่านี้ถือว่ามาก
        <input inputmode="decimal" data-edit="setting-muscle-high" value="${numValue(state.settings.muscleHigh ?? 20)}">
      </label>
      <p class="hint">ตัวเลขนี้เป็นช่วงอ้างอิงเท่านั้น การเตือนในสัปดาห์เทียบกับเซตที่แผนกำหนดไว้ในสัปดาห์นั้น</p>
      ${MUSCLES.map(([id, label]) => {
        const band = state.settings.muscleBands?.[id] || { low: state.settings.muscleLow ?? 8, high: state.settings.muscleHigh ?? 20 };
        return `<div class="inline-step"><span>${label}</span>
          <input inputmode="decimal" aria-label="${label} ต่ำ" data-edit="band-low" data-muscle="${id}" value="${numValue(band.low)}">
          <input inputmode="decimal" aria-label="${label} สูง" data-edit="band-high" data-muscle="${id}" value="${numValue(band.high)}">
        </div>`;
      }).join('')}
      <p class="hint">สัปดาห์ที่ 1 เริ่มวันนี้ และยาว 7 วัน ควรเป็นวันจันทร์</p>
    </section>
    <section class="panel">
      <h2>โปรแกรม</h2>
      <a class="big-link" href="#/programme">แก้ไขโปรแกรม</a>
      <p class="hint">เพิ่ม ลบ สลับท่า จัดเซต และสลับแผนได้ในแอป ประวัติผูกกับรหัสท่า ไม่หายเมื่อเปลี่ยนชื่อ</p>
      <button type="button" class="ghost" data-action="ask-reload-seed">โหลดโปรแกรมตั้งต้นเป็นเวอร์ชันใหม่</button>
    </section>
    <section class="panel">
      <h2>เป้าอาหาร</h2>
      ${nutritionFields(state.nutritionDraft)}
      <button type="button" class="primary" data-action="save-nutrition">บันทึกเป้า มีผลตั้งแต่วันที่เลือก</button>
      <p class="hint">ก่อนวันที่มีผล จะบันทึกอาหารได้แต่ไม่แสดงเป้า โปรตีนถึงเกณฑ์ตั้งแต่ค่าขั้นต่ำ</p>
    </section>
    <section class="panel" data-testid="backup-panel">
      <h2>สำรองข้อมูล</h2>
      <p class="hint" data-testid="last-backup">สำรองล่าสุด: ${esc(when)} · การเตือน 7 วันนับจากไฟล์ JSON</p>
      <p class="hint">ไฟล์ที่ดาวน์โหลดคือสำเนาที่ปลอดภัย ปุ่มด้านล่างย้อนได้แค่ครั้งล่าสุด</p>
      <button type="button" class="primary" data-action="export-json">ส่งออก JSON</button>
      <button type="button" class="secondary" data-action="undo-restore" data-testid="undo-restore" ${state.hasUndo ? '' : 'disabled'}>ย้อนกลับไปก่อนนำเข้า</button>
      <button type="button" class="ghost" data-action="pick-import">นำเข้า / กู้คืน JSON</button>
      <input id="import-file" type="file" accept="application/json,.json" hidden>
      <button type="button" class="ghost" data-action="export-training">ส่งออก CSV การฝึก</button>
      <button type="button" class="ghost" data-action="export-body">ส่งออก CSV ร่างกาย</button>
      <button type="button" class="ghost" data-action="export-nutrition">ส่งออก CSV อาหาร</button>
      <p class="hint">CSV เป็น UTF-8 มี BOM เปิดใน Excel ได้เลย คอลัมน์การฝึก: date, programme_week, session, exercise, variant, set_no, load_kg, assist_kg, reps, seconds, plan_name, notes</p>
    </section>
    <section class="panel" data-testid="sync-panel">
      <h2>ซิงก์ Google Sheets</h2>
      <p class="hint">ปิดอยู่จนกว่าจะใส่ลิงก์กับโทเคน สมุดบนเครื่องยังทำงานได้ตามปกติ ชีตเป็นสำเนาทางเดียว ไม่ได้ดึงกลับมา</p>
      <label class="field">ลิงก์ Web App
        <input type="url" inputmode="url" autocomplete="off" data-edit="sync-url" value="${esc(state.sync?.url || '')}" placeholder="https://script.google.com/macros/s/…/exec">
      </label>
      <label class="field">โทเคน
        <input type="password" autocomplete="off" data-edit="sync-token" value="${esc(state.sync?.token || '')}">
      </label>
      <button type="button" class="secondary" data-action="sync-test" data-testid="sync-test">ทดสอบการเชื่อมต่อ</button>
      <button type="button" class="primary" data-action="sync-now" data-testid="sync-now">ซิงก์ตอนนี้</button>
      <button type="button" class="ghost" data-action="sync-all" data-testid="sync-all">ส่งข้อมูลทั้งหมดขึ้นครั้งแรก</button>
      <p class="hint" data-testid="sync-status">ซิงก์ล่าสุด: ${esc(state.sync?.lastOkAt ? formatBackup(state.sync.lastOkAt) : 'ยังไม่เคย')}</p>
      <p class="hint" data-testid="sync-pending">ค้างส่ง ${esc(state.syncPending || 0)} รายการ</p>
      ${state.sync?.lastError ? `<p class="hint warn" data-testid="sync-error">${esc(state.sync.lastError)}</p>` : '<p class="hint" data-testid="sync-error"></p>'}
      <details class="help">
        <summary>วิธีตั้งค่าบน Google Sheet ส่วนตัว</summary>
        <ol>
          <li>สร้าง Google Sheet ใหม่ในบัญชีส่วนตัว</li>
          <li>Extensions → Apps Script แล้ววางไฟล์ Code.gs ทั้งไฟล์</li>
          <li>ตั้งโทเคนสุ่มใน Project Settings → Script properties ชื่อ DAIZUKE_TOKEN หรือในตัวแปร SYNC_TOKEN</li>
          <li>Deploy → New deployment → Web app, Execute as: Me, Who has access: Anyone</li>
          <li>คัดลอกลิงก์ /exec กับโทเคนมาใส่ที่นี่ แล้วกดทดสอบ</li>
          <li>กดส่งข้อมูลทั้งหมดครั้งแรก จากนั้นรายการใหม่จะตามขึ้นเอง</li>
        </ol>
        <p class="hint">ฟรี ไม่มีค่าใช้จ่าย ไม่ต้องเปิดบิล Google Cloud ข้อมูลไปที่ชีตของคุณเท่านั้น อย่าแชร์ลิงก์กับโทเคน ไฟล์ JSON ที่ส่งออกไม่มีโทเคน</p>
      </details>
    </section>
    <section class="panel">
      <h2>ติดตั้งที่หน้าจอโฮม</h2>
      <p class="hint">iPhone: ปุ่มแชร์ แล้วเลือก เพิ่มไปยังหน้าจอโฮม จากนั้นเปิดจากไอคอนเท่านั้น</p>
      <p class="hint">Android: เมนูของ Chrome แล้วเลือก ติดตั้งแอป หรือ เพิ่มไปยังหน้าจอหลัก</p>
      ${state.installEvent ? '<button type="button" class="primary" data-action="install-app">ติดตั้ง</button>' : ''}
      <p class="hint">ที่เก็บถาวร: ${esc(persist)}</p>
      <p class="hint" data-testid="app-version">รุ่น ${esc(APP_VERSION)}</p>
    </section>`;
}

function formatBackup(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${formatThai(date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0'))} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function programmeScreen(state) {
  const editor = state.editor;
  if (!editor) return `<header class="screen-head"><h1>โปรแกรม</h1></header><p class="empty">กำลังเตรียมตัวแก้ไข</p>`;
  const plan = editor.plans.find((item) => item.id === editor.planId) || editor.plans[0];
  const session = plan?.sessions.find((item) => item.id === editor.sessionId) || plan?.sessions[0] || null;
  const versions = state.versions.slice().sort((a, b) => (a.effectiveFrom === b.effectiveFrom
    ? (a.createdAt < b.createdAt ? 1 : -1)
    : a.effectiveFrom < b.effectiveFrom ? 1 : -1));
  const activeName = state.ctx.plan?.name || '—';
  const versionList = versions.slice(0, 6).map((version) => `<li>${esc(formatThai(version.effectiveFrom))} · ${version.source === 'seed' ? 'ตั้งต้น' : 'แก้ไข'}</li>`).join('');
  return `<header class="screen-head">
      <a class="back" href="#/settings">ตั้งค่า</a>
      <p class="brand">โปรแกรม</p>
      <h1>แก้ไขแผน</h1>
      <p class="dayline">กำลังใช้: ${esc(activeName)}</p>
    </header>
    <section class="panel">
      <h2>สลับแผน</h2>
      <div class="switch-list">
        ${editor.plans.map((item) => `<div class="switch-row">
          <strong>${esc(item.name)}</strong>
          <small>${item.plannedSessions} เซสชัน/สัปดาห์</small>
          <div class="row-actions">
            <button type="button" data-action="switch-plan" data-plan-id="${esc(item.id)}" data-scope="week">สัปดาห์นี้</button>
            <button type="button" data-action="switch-plan" data-plan-id="${esc(item.id)}" data-scope="forward">จากนี้ไป</button>
          </div>
        </div>`).join('')}
      </div>
      <p class="hint">สัปดาห์นี้เท่านั้น จะกลับไปแผนเดิมสัปดาห์หน้า จากนี้ไปมีผลจนถึงครั้งที่สลับอีก</p>
    </section>
    <section class="panel">
      <h2>เวอร์ชัน</h2>
      <ul class="version-list">${versionList}</ul>
      <p class="hint">เซสชันเก่าแสดงจำนวนเซตตามเวอร์ชันที่มีผลในวันนั้น</p>
    </section>
    ${plan ? programmeEditor(editor, plan, session) : '<p class="empty">ไม่มีแผน</p>'}
    <div class="savebar">
      <label class="field">มีผลตั้งแต่
        ${thaiDateField('effective', editor.effectiveFrom)}
      </label>
      <button type="button" class="primary" data-action="save-programme">บันทึกเป็นเวอร์ชันใหม่</button>
      <button type="button" class="ghost" data-action="discard-programme">ทิ้งการแก้ที่ยังไม่บันทึก</button>
    </div>`;
}

function programmeEditor(editor, plan, session) {
  const planTabs = editor.plans.map((item) => `<button type="button" class="tab${item.id === plan.id ? ' is-on' : ''}" data-action="editor-plan" data-plan-id="${esc(item.id)}">${esc(item.name)}</button>`).join('');
  const sessionTabs = plan.sessions.map((item) => `<button type="button" class="tab${item.id === session?.id ? ' is-on' : ''}" data-action="editor-session" data-session-id="${esc(item.id)}">${esc(item.name)}</button>`).join('');
  const cuts = (plan.timeShortCutOrder || []).map((group, index) => `<li>
      <span>${esc(groupLabel(group))}</span>
      <span class="row-actions">
        <button type="button" data-action="move-cut" data-index="${index}" data-dir="-1" aria-label="ขึ้น">↑</button>
        <button type="button" data-action="move-cut" data-index="${index}" data-dir="1" aria-label="ลง">↓</button>
        <button type="button" data-action="delete-cut" data-index="${index}" aria-label="ลบ">✕</button>
      </span>
    </li>`).join('');
  return `<section class="panel">
      <h2>แก้เนื้อแผน</h2>
      <div class="tabs">${planTabs}</div>
      <label class="field">ชื่อแผน
        <input data-edit="plan-name" value="${esc(plan.name)}">
      </label>
      <div class="inline-step">
        <span>จำนวนเซสชันตามแผน</span>
        <button type="button" data-action="plan-count" data-dir="-1">−</button>
        <strong>${esc(plan.plannedSessions)}</strong>
        <button type="button" data-action="plan-count" data-dir="1">+</button>
      </div>
      <div class="inline-step">
        <span>สัปดาห์ปรับตัว</span>
        <button type="button" data-action="ramp-step" data-dir="-1">−</button>
        <strong>${esc(editor.rampInWeeks)}</strong>
        <button type="button" data-action="ramp-step" data-dir="1">+</button>
      </div>
      <h3>ลำดับตัดเมื่อเวลาสั้น</h3>
      <ol class="cut-list">${cuts || '<li class="empty">ยังไม่มี</li>'}</ol>
      <div class="add-row">
        <input data-edit="new-cut" placeholder="รหัสกลุ่ม เช่น hammer-curl" value="${esc(editor.newCut || '')}">
        <button type="button" data-action="add-cut">เพิ่ม</button>
      </div>
      <div class="tabs">${sessionTabs}</div>
      <div class="row-actions spread">
        <button type="button" data-action="add-session">เพิ่มเซสชัน</button>
        <button type="button" data-action="add-plan">เพิ่มแผน</button>
      </div>
      ${session ? sessionEditor(editor, plan, session) : '<p class="empty">แผนนี้ยังไม่มีเซสชัน</p>'}
    </section>`;
}

function sessionEditor(editor, plan, session) {
  const index = plan.sessions.findIndex((item) => item.id === session.id);
  const slot = session.slots.find((item) => item.id === editor.slotId);
  return `<div class="session-edit">
    <label class="field">ชื่อเซสชัน
      <input data-edit="session-name" value="${esc(session.name)}">
    </label>
    <label class="field">ชื่อวันใน CSV
      <input data-edit="session-day" value="${esc(session.dayName || '')}" placeholder="Mon">
    </label>
    <label class="field">วันในตาราง
      <select data-edit="session-weekday">
        <option value=""${session.weekday ? '' : ' selected'}>ยังไม่ระบุ</option>
        ${WEEKDAY_OPTIONS.map(([value, label, en]) => `<option value="${value}"${Number(session.weekday) === value ? ' selected' : ''}>${label} · ${en}</option>`).join('')}
      </select>
    </label>
    <label class="field">โน้ตวอร์มอัพ
      <input data-edit="session-warmup" value="${esc(session.warmup || '')}" placeholder="เว้นว่างได้">
    </label>
    <div class="row-actions">
      <button type="button" data-action="move-session" data-dir="-1" ${index === 0 ? 'disabled' : ''}>ขึ้น</button>
      <button type="button" data-action="move-session" data-dir="1" ${index === plan.sessions.length - 1 ? 'disabled' : ''}>ลง</button>
      <button type="button" class="danger slim" data-action="ask-delete-session-def">ลบเซสชัน</button>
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
        <small>${slot.sets} × ${slot.repsMin}–${slot.repsMax}${slot.superset ? ' · ซูเปอร์เซต' : ''}${slot.timeShortGroup ? ` · ตัด: ${esc(groupLabel(slot.timeShortGroup))}` : ''}</small>
      </button>
      <span class="row-actions">
        <button type="button" data-action="move-slot" data-index="${index}" data-dir="-1" aria-label="ขึ้น">↑</button>
        <button type="button" data-action="move-slot" data-index="${index}" data-dir="1" aria-label="ลง">↓</button>
      </span>
    </li>`;
  }).join('');
  return `<h3>ท่าในเซสชัน</h3>
    <ul class="slot-list">${rows || '<li class="empty">ยังไม่มีท่า</li>'}</ul>
    <button type="button" class="primary" data-action="add-slot">เพิ่มท่า</button>`;
}

function slotEditor(editor, plan, session, slot) {
  const exercise = editor.exerciseLibrary.find((item) => item.id === slot.exerciseId);
  const groups = [...new Set(session.slots.map((item) => item.superset).filter(Boolean))];
  const options = editor.exerciseLibrary.map((item) => `<option value="${esc(item.id)}"${item.id === slot.exerciseId ? ' selected' : ''}>${esc(item.name)}</option>`).join('');
  const creating = editor.creating;
  const createBlock = creating
    ? `<div class="create-box">
        <label class="field">ชื่อท่า (อังกฤษ)
          <input data-edit="new-name" value="${esc(creating.name)}">
        </label>
        <label class="field">วิธีบันทึก
          <select data-edit="new-tracking">${TRACKING_OPTIONS.map(([id, label]) => `<option value="${id}"${creating.tracking === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
        </label>
        <label class="field">กล้ามเนื้อหลัก
          <select data-edit="new-muscle">${MUSCLES.map(([id, label]) => `<option value="${id}"${creating.primaryMuscle === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
        </label>
        <label class="field">ขั้นน้ำหนัก (ว่าง = ค่าเริ่มต้น)
          <input inputmode="decimal" data-edit="new-load" value="${esc(creating.loadStepKg)}">
        </label>
        <label class="field">ขั้นแรงช่วย (ว่าง = ค่าเริ่มต้น)
          <input inputmode="decimal" data-edit="new-assist" value="${esc(creating.assistStepKg)}">
        </label>
        <label class="field">โน้ตบนการ์ด
          <input data-edit="new-note" value="${esc(creating.coachNote)}">
        </label>
        <div class="row-actions">
          <button type="button" class="primary" data-action="create-exercise">ใช้ท่านี้</button>
          <button type="button" class="ghost" data-action="cancel-create">ยกเลิก</button>
        </div>
      </div>`
    : '<button type="button" class="ghost" data-action="start-create">สร้างท่าใหม่</button>';
  const variants = (exercise?.variants || []).map((variant) => `<li><span>${esc(variant.name)}</span><button type="button" data-action="remove-variant" data-variant-id="${esc(variant.id)}">ลบ</button></li>`).join('');
  return `<div class="slot-edit">
    <button type="button" class="back-btn" data-action="close-slot">← ท่าทั้งหมด</button>
    <h3>แก้ท่า</h3>
    <label class="field">สลับเป็นท่า
      <select data-edit="slot-exercise">${options}</select>
    </label>
    <p class="hint">รหัสท่า: ${esc(slot.exerciseId)} · ประวัติตามรหัสนี้ ถ้าสลับกลับมาจะเห็นของเดิม</p>
    ${createBlock}
    ${exercise ? `<label class="field">ชื่อที่แสดง
        <input data-edit="exercise-name" value="${esc(exercise.name)}">
      </label>
      <label class="field">วิธีบันทึก
        <select data-edit="exercise-tracking">${TRACKING_OPTIONS.map(([id, label]) => `<option value="${id}"${exercise.tracking === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
      </label>
      <label class="field">กล้ามเนื้อหลัก
        <select data-edit="exercise-muscle">${MUSCLES.map(([id, label]) => `<option value="${id}"${exercise.primaryMuscle === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
      </label>
      <label class="field">กล้ามเนื้อรอง (นับครึ่งเซต)
        <select data-edit="exercise-secondary">
          <option value=""${!exercise.secondaryMuscle ? ' selected' : ''}>ไม่มี</option>
          ${MUSCLES.map(([id, label]) => `<option value="${id}"${exercise.secondaryMuscle === id ? ' selected' : ''}>${label}</option>`).join('')}
        </select>
      </label>
      <label class="field">อุปกรณ์
        <select data-edit="exercise-equipment">${EQUIPMENT_OPTIONS.map(([id, label]) => `<option value="${id}"${(exercise.equipment || '') === id ? ' selected' : ''}>${label}</option>`).join('')}</select>
      </label>
      <label class="field">ขั้นน้ำหนักของท่านี้ (ว่าง = ค่าเริ่มต้น ดัมเบล 2 กก.)
        <input inputmode="decimal" data-edit="exercise-load" value="${exercise.loadStepKg ?? ''}">
      </label>
      <label class="field">คำใบ้เมื่อทำครบกรอบ (บรรทัดละข้อ)
        <textarea data-edit="exercise-hints">${esc((exercise.progressionHints || []).join('\n'))}</textarea>
      </label>
      <label class="field">เพิ่มเป้าเวลาเมื่อครบกรอบ (วินาที, ว่าง = ไม่เพิ่ม)
        <input inputmode="numeric" data-edit="exercise-time-step" value="${exercise.timeStepSeconds ?? ''}">
      </label>
      <label class="field">ขั้นแรงช่วยของท่านี้ (ว่าง = ค่าเริ่มต้น)
        <input inputmode="decimal" data-edit="exercise-assist" value="${exercise.assistStepKg ?? ''}">
      </label>
      <label class="field">โน้ตบนการ์ด
        <input data-edit="exercise-note" value="${esc(exercise.coachNote || '')}">
      </label>
      <h3>ตัวแปร (ประวัติแยกกัน)</h3>
      <ul class="variant-edit">${variants || '<li class="empty">ไม่มี — ท่านี้มีประวัติเดียว</li>'}</ul>
      <div class="add-row">
        <input data-edit="new-variant" placeholder="เช่น Hack Squat" value="${esc(editor.newVariant || '')}">
        <button type="button" data-action="add-variant">เพิ่ม</button>
      </div>` : ''}
    <div class="triple">
      <label class="field">เซต<input inputmode="numeric" data-edit="slot-sets" value="${esc(slot.sets)}"></label>
      <label class="field">เรปต่ำ<input inputmode="numeric" data-edit="slot-min" value="${esc(slot.repsMin)}"></label>
      <label class="field">เรปสูง<input inputmode="numeric" data-edit="slot-max" value="${esc(slot.repsMax)}"></label>
    </div>
    <label class="field">ซูเปอร์เซต
      <select data-edit="slot-superset">
        <option value=""${!slot.superset ? ' selected' : ''}>ไม่จับคู่</option>
        ${groups.map((group) => `<option value="${esc(group)}"${slot.superset === group ? ' selected' : ''}>${esc(group)}</option>`).join('')}
        <option value="__new__">จับคู่ใหม่</option>
      </select>
    </label>
    <label class="field">กลุ่มเวลาสั้น
      <select data-edit="slot-group">
        <option value=""${!slot.timeShortGroup ? ' selected' : ''}>ไม่ซ่อน</option>
        ${(plan.timeShortCutOrder || []).map((group) => `<option value="${esc(group)}"${slot.timeShortGroup === group ? ' selected' : ''}>${esc(groupLabel(group))}</option>`).join('')}
      </select>
    </label>
    <button type="button" class="danger" data-action="delete-slot">เอากลุ่มนี้ออกจากเซสชัน</button>
  </div>`;
}

function plansSheet(state) {
  const plans = state.ctx.version?.plans || [];
  return `<div class="sheet-backdrop" data-action="close-sheet"></div>
    <div class="sheet" role="dialog" aria-labelledby="sheet-title">
      <h2 id="sheet-title">เปลี่ยนแผน</h2>
      ${plans.map((plan) => `<div class="switch-row">
        <strong>${esc(plan.name)}</strong>
        <small>${plan.plannedSessions} เซสชัน/สัปดาห์${plan.id === state.ctx.plan?.id ? ' · กำลังใช้' : ''}</small>
        <div class="row-actions">
          <button type="button" data-action="switch-plan" data-plan-id="${esc(plan.id)}" data-scope="week">สัปดาห์นี้</button>
          <button type="button" data-action="switch-plan" data-plan-id="${esc(plan.id)}" data-scope="forward">จากนี้ไป</button>
        </div>
      </div>`).join('')}
      <button type="button" class="ghost" data-action="close-sheet">ปิด</button>
    </div>`;
}

function confirmSheet(state) {
  const confirm = state.confirm;
  const testId = confirm.kind === 'shellfish' ? 'shellfish-warning' : confirm.kind === 'new-day' ? 'new-day-prompt' : 'confirm-sheet';
  const preview = confirm.preview;
  const previewHtml = preview
    ? `<ul data-testid="restore-preview"><li>เซสชัน ${preview.sessions}</li><li>วันร่างกาย ${preview.bodyDays}</li><li>มื้ออาหาร ${preview.foodEntries}</li><li>วันที่สำรอง ${preview.exportedAt ? esc(formatThai(String(preview.exportedAt).slice(0, 10))) : 'ไม่มีวันที่'}</li></ul>`
    : '';
  return `<div class="sheet-backdrop" data-action="confirm-no"></div>
    <div class="sheet" role="dialog" data-testid="${testId}">
      <h2>${esc(confirm.title)}</h2>
      <p>${esc(confirm.body)}</p>
      ${previewHtml}
      <button type="button" class="danger" data-action="confirm-yes">${esc(confirm.yes)}</button>
      <button type="button" class="ghost" data-action="confirm-no">${esc(confirm.no || 'ยกเลิก')}</button>
    </div>`;
}

function banner(state) {
  if (state.standalone) return '';
  return `<aside class="banner" data-testid="install-banner">
    <p>ติดตั้งที่หน้าจอโฮม แล้วเปิดจากไอคอนเท่านั้น ถ้าใช้ในแท็บเบราว์เซอร์ ข้อมูลอาจหายเมื่อไม่ได้เปิดประมาณ 7 วัน</p>
    ${state.installEvent ? '<button type="button" data-action="install-app">ติดตั้ง</button>' : ''}
  </aside>`;
}

function timerBar(state) {
  if (!state.timer) return '';
  if (state.route.name !== 'today' && state.route.name !== 'session') return '';
  const left = Math.max(0, Math.round((state.timer.endsAt - Date.now()) / 1000));
  return `<div class="timer${left === 0 ? ' is-done' : ''}" data-testid="rest-timer">
    <div>
      <span>พัก</span>
      <strong data-testid="rest-remaining">${formatClock(left)}</strong>
    </div>
    <div class="row-actions">
      <button type="button" data-action="timer-step" data-dir="-15">−15</button>
      <button type="button" data-action="timer-step" data-dir="15">+15</button>
      <button type="button" data-action="timer-skip">ข้าม</button>
    </div>
  </div>`;
}

function nav(state) {
  const name = state.route.name === 'session' ? 'history' : state.route.name === 'programme' ? 'settings' : state.route.name;
  const items = [
    ['today', 'วันนี้', '#/today'],
    ['food', 'อาหาร', '#/food'],
    ['history', 'ประวัติ', '#/history'],
    ['week', 'สัปดาห์', '#/week'],
    ['body', 'ร่างกาย', '#/body'],
    ['settings', 'ตั้งค่า', '#/settings'],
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
    return `<main class="main"><p class="empty">กำลังเปิดสมุดฝึก…</p></main>`;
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
    ${state.restoring ? '<div class="lock" data-testid="restore-lock">กำลังนำเข้า…</div>' : ''}
    ${state.toast ? `<p class="toast" data-testid="error-toast">${esc(state.toast)}</p>` : ''}`;
}
