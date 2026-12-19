import { formatThai, weekdayTh } from './dates.js';
import { esc } from './util.js';

export const MUSCLES = [
  ['chest', 'Chest'],
  ['back', 'Back'],
  ['quads', 'Quads'],
  ['hamstrings', 'Hamstrings'],
  ['shoulders', 'Shoulders'],
  ['side-delt', 'Side delt'],
  ['rear-delt', 'Rear delt'],
  ['biceps', 'Biceps'],
  ['triceps', 'Triceps'],
  ['calves', 'Calves'],
  ['glutes', 'Glutes'],
  ['core', 'Core'],
  ['grip', 'Grip'],
];

export const EQUIPMENT_OPTIONS = [
  ['', 'Not set'],
  ['dumbbell', 'Dumbbell'],
  ['barbell', 'Barbell'],
  ['machine', 'Machine'],
  ['cable', 'Cable'],
  ['bodyweight', 'Bodyweight'],
];

export function loadUnit(equipment) {
  return equipment === 'dumbbell' ? 'kg/side' : 'kg';
}

export const TRACKING_OPTIONS = [
  ['load', 'Load (kg)'],
  ['assist', 'Assistance (kg)'],
  ['reps', 'Reps only'],
  ['seconds', 'Seconds'],
];

const MUSCLE_NAME = Object.fromEntries(MUSCLES);

export function muscleName(id) {
  return MUSCLE_NAME[id] || id || '—';
}

export function fmt(value) {
  if (value == null || value === '') return '–';
  const n = Number(value);
  if (!Number.isFinite(n)) return '–';
  return String(Math.round(n * 100) / 100);
}

export function rangeText(min, max, tracking) {
  const unit = tracking === 'seconds' ? ' s' : '';
  if (min === max) return `${min}${unit}`;
  return `${min}–${max}${unit}`;
}

export function formatPerformed(set, tracking, equipment) {
  const unit = equipment === 'dumbbell' ? 'kg/side' : 'kg';
  if (tracking === 'load') return `${fmt(set.loadKg)} ${unit} × ${fmt(set.reps)}`;
  if (tracking === 'assist') return `assist ${fmt(set.assistKg)} kg × ${fmt(set.reps)}`;
  if (tracking === 'seconds') return `${fmt(set.seconds)} s`;
  return `${fmt(set.reps)} reps`;
}

export function targetText(target) {
  const range = target.repsMin === target.repsMax
    ? String(target.repsMin)
    : `${target.repsMin}–${target.repsMax}`;
  const unit = target.tracking === 'seconds' ? 'seconds' : 'reps';
  if (target.reason === 'first') return `range ${range} ${unit}`;
  if (target.reason === 'add-load') return `${fmt(target.loadKg)} kg · start at ${target.repsMin} reps`;
  if (target.reason === 'reduce-assist') return `assist ${fmt(target.assistKg)} kg · start at ${target.repsMin} reps`;
  if (target.reason === 'assist-floor') return 'assist 0 kg · add reps in range ' + range;
  if (target.tracking === 'load' && target.loadKg != null) return `${fmt(target.loadKg)} kg · add reps in range ${range}`;
  if (target.tracking === 'assist' && target.assistKg != null) return `assist ${fmt(target.assistKg)} kg · add reps in range ${range}`;
  if (target.reason === 'add-difficulty' && target.nextSeconds != null) return `next target ${target.nextSeconds} s`;
  if (target.reason === 'top-hold') return `top of range · ${range} ${unit}`;
  if (target.tracking === 'seconds') return `add time in range ${range} seconds`;
  return `add reps in range ${range}`;
}

export function lastTimeText(item, tracking, equipment) {
  if (!item) return 'No history yet';
  return item.sets.map((set) => formatPerformed(set, tracking, equipment)).join(' · ');
}

export function formatClock(seconds) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function signedKg(value) {
  if (value == null) return '—';
  const n = Number(value);
  const text = (Math.round(Math.abs(n) * 10) / 10).toString();
  if (n > 0) return `+${text} kg`;
  if (n < 0) return `−${text} kg`;
  return '0 kg';
}

export function chartCaption(tracking, equipment) {
  if (tracking === 'assist') return 'Assistance (kg) — lower is better';
  if (tracking === 'seconds') return 'Best seconds';
  if (tracking === 'reps') return 'Best reps';
  return equipment === 'dumbbell' ? 'Best load (kg/side)' : 'Best load (kg)';
}

export function thaiDateField(edit, iso) {
  return `<label class="date-field">
    <span>${esc(weekdayTh(iso))} ${esc(formatThai(iso))}</span>
    <input type="date" data-edit="${esc(edit)}" value="${esc(iso)}" aria-label="Choose date">
  </label>`;
}

export function numValue(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '';
}
