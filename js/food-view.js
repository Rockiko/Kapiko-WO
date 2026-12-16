import { formatThai, weekdayTh } from './dates.js';
import { fmt } from './format.js';
import {
  carbRemainder,
  dailyTotals,
  dayTypeFor,
  kcalTarget,
  nutritionTargetOn,
  proteinStatus,
} from './nutrition.js';
import { esc } from './util.js';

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

const MEALS = [[1, 'Meal 1'], [2, 'Meal 2'], [3, 'Meal 3']];

export function foodScreen(state) {
  const panel = state.route.panel || 'home';
  if (panel === 'new' || panel === 'edit') return foodForm(state);
  if (panel === 'quick') return quickForm(state);
  if (panel === 'barcode') return barcodeForm(state);
  if (panel === 'foods') return foodsScreen(state);
  return foodHome(state);
}

function foodHome(state) {
  const date = state.foodDate || state.ctx.date;
  const entries = (state.foodEntries || []).filter((entry) => entry.date === date);
  const totals = dailyTotals(entries);
  const target = nutritionTargetOn(state.nutritionVersions, date);
  const dayType = dayTypeFor(date, state.ctx.plan, state.days);
  const goal = target ? kcalTarget(target, dayType) : null;
  const kcalLeft = goal == null ? null : Math.round((goal - totals.kcal) * 10) / 10;
  const proteinLeft = target ? Math.max(0, Math.round((target.proteinG - totals.proteinG) * 10) / 10) : null;
  const status = proteinStatus(totals.proteinG, target);
  const carbs = target ? carbRemainder(target, dayType) : null;
  return `<header class="screen-head">
      <p class="brand">Daizuke</p>
      <h1>Food</h1>
      ${thaiDateField('food-date', date)}
    </header>
    <div class="day-type" data-testid="day-type">
      <button type="button" class="${dayType === 'training' ? 'is-on' : ''}" data-action="set-day-type" data-day-type="training">Training day</button>
      <button type="button" class="${dayType === 'rest' ? 'is-on' : ''}" data-action="set-day-type" data-day-type="rest">Rest day</button>
    </div>
    ${target ? `<section class="stat" data-testid="food-targets">
      <p class="stat-k">Calories left</p>
      <p class="stat-v" data-testid="kcal-remaining">${kcalLeft < 0 ? `${esc(fmt(Math.abs(kcalLeft)))} over` : esc(fmt(kcalLeft))}</p>
      <p class="stat-sub">Target ${esc(goal)} · eaten <span data-testid="day-kcal">${esc(fmt(totals.kcal))}</span></p>
      <p class="stat-k">Protein left</p>
      <p class="stat-v" data-testid="protein-remaining">${esc(fmt(proteinLeft))}<span> g</span></p>
      <p class="stat-sub">${status === 'on-target' ? 'On target (from 160 g)' : `Target ${esc(target.proteinG)} g · on target from ${esc(target.proteinOnTargetG)} g`}${totals.estimated ? ' · today is estimated' : ''}</p>
      <p class="hint">Fat ${esc(target.fatMinG)}–${esc(target.fatMaxG)} g · carbs left about ${esc(carbs)} g · fibre ${esc(target.fibreMinG)}–${esc(target.fibreMaxG)} g</p>
      ${totals.fatG != null || totals.carbsG != null || totals.fibreG != null ? `<p class="hint">Today${totals.carbsG == null ? '' : ` carbs ${esc(fmt(totals.carbsG))}`} ${totals.fatG == null ? '' : `fat ${esc(fmt(totals.fatG))}`} ${totals.fibreG == null ? '' : `fibre ${esc(fmt(totals.fibreG))}`}</p>` : ''}
    </section>` : '<p class="hint">Before 21 Dec 2026 you can log food, but targets stay hidden</p>'}
    <label class="check"><input type="checkbox" data-edit="food-estimated" ${state.foodEstimated ? 'checked' : ''}> Estimated (restaurant or street food)</label>
    <div class="meals">
      ${MEALS.map(([id, label]) => `<button type="button" class="tab${Number(state.foodMeal) === id ? ' is-on' : ''}" data-action="pick-meal" data-meal="${id}">${label}</button>`).join('')}
    </div>
    <section data-testid="food-log">
      ${MEALS.map(([id, label]) => {
        const rows = entries.filter((entry) => Number(entry.meal) === id);
        return `<h2>${label}</h2>${rows.length ? rows.map((entry) => `<div class="food-row">
          <div><strong>${esc(entry.name)}</strong>${entry.shellfish ? ' <span class="flag">Shellfish</span>' : ''}${entry.estimated ? ' <span class="flag">Estimated</span>' : ''}
            <small>${esc(fmt(entry.kcal))} kcal · protein ${esc(fmt(entry.proteinG))} g${entry.multiplier && entry.multiplier !== 1 ? ` · ${esc(entry.multiplier)}×` : ''}</small>
          </div>
          <button type="button" data-action="delete-entry" data-entry-id="${esc(entry.id)}" aria-label="Delete">✕</button>
        </div>`).join('') : '<p class="empty">Nothing logged</p>'}`;
      }).join('')}
    </section>
    <div class="row-actions spread">
      <a class="ghost linkish" href="#/food/foods">My foods</a>
      <a class="ghost linkish" href="#/food/quick">Quick add</a>
      <a class="ghost linkish" href="#/food/barcode">Barcode</a>
    </div>`;
}

function foodsScreen(state) {
  const foods = state.foods || [];
  return `<header class="screen-head">
      <a class="back" href="#/food">Food</a>
      <h1>My foods</h1>
      <p class="dayline">Tap a multiplier once to log it in meal ${esc(state.foodMeal || 1)}</p>
    </header>
    ${foods.map((food) => `<article class="card" data-food-name="${esc(food.name)}">
      <strong>${esc(food.name)}</strong>
      ${food.shellfish ? '<p class="flag">Shellfish flag</p>' : ''}
      <p class="hint">${esc(fmt(food.kcal))} kcal · protein ${esc(fmt(food.proteinG))} g per 1×</p>
      <div class="meals">
        ${[0.5, 1, 1.5, 2].map((mult) => `<button type="button" data-action="log-food" data-food-id="${esc(food.id)}" data-multiplier="${mult}">${mult}×</button>`).join('')}
      </div>
    </article>`).join('') || '<p class="empty">No saved foods yet</p>'}
    <a class="primary" href="#/food/new">Add food</a>`;
}

function macroFields(draft, prefix) {
  return `<label class="field">Calories
      <input inputmode="decimal" data-edit="${prefix}-kcal" value="${numValue(draft.kcal)}" required>
    </label>
    <label class="field">Protein (g)
      <input inputmode="decimal" data-edit="${prefix}-protein" value="${numValue(draft.proteinG)}">
    </label>
    <label class="field">Carbs (g) optional
      <input inputmode="decimal" data-edit="${prefix}-carbs" value="${numValue(draft.carbsG)}">
    </label>
    <label class="field">Fat (g) optional
      <input inputmode="decimal" data-edit="${prefix}-fat" value="${numValue(draft.fatG)}">
    </label>
    <label class="field">Fibre (g) optional
      <input inputmode="decimal" data-edit="${prefix}-fibre" value="${numValue(draft.fibreG)}">
    </label>
    <label class="check"><input type="checkbox" data-edit="${prefix}-shellfish" ${draft.shellfish ? 'checked' : ''}> Shellfish</label>
    <p class="hint">Flag shrimp, shellfish, crab, oyster sauce, or shrimp paste. Do not flag fish or fish sauce.</p>`;
}

function foodForm(state) {
  const draft = state.foodDraft || {};
  return `<header class="screen-head"><a class="back" href="#/food/foods">My foods</a><h1>Add food</h1></header>
    <label class="field">Name
      <input data-edit="food-name" value="${esc(draft.name || '')}">
    </label>
    ${macroFields(draft, 'food')}
    <button type="button" class="primary" data-action="save-food">Save food</button>`;
}

function quickForm(state) {
  const draft = state.foodDraft || {};
  return `<header class="screen-head"><a class="back" href="#/food">Food</a><h1>Quick add</h1></header>
    <label class="field">Name
      <input data-edit="quick-name" value="${esc(draft.name || '')}" placeholder="Quick meal">
    </label>
    ${macroFields(draft, 'quick')}
    <button type="button" class="primary" data-action="save-quick">Log this meal</button>`;
}

function barcodeForm(state) {
  const draft = state.foodDraft || {};
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return `<header class="screen-head"><a class="back" href="#/food">Food</a><h1>Barcode</h1></header>
    ${offline ? '<p class="remind" data-testid="barcode-offline">Offline. Enter calories and protein yourself.</p>' : ''}
    <p class="hint">${esc(state.barcodeMessage || '')}</p>
    ${state.scanning ? '<video data-testid="barcode-video" autoplay playsinline muted></video>' : ''}
    <div class="row-actions">
      <button type="button" data-action="start-scan">Scan camera</button>
      <button type="button" data-action="stop-scan">Stop</button>
    </div>
    <label class="field">Barcode digits
      <input inputmode="numeric" data-edit="barcode-code" value="${esc(draft.barcode || '')}">
    </label>
    <button type="button" class="ghost" data-action="lookup-barcode">Look up on Open Food Facts</button>
    <label class="field">Name
      <input data-edit="barcode-name" value="${esc(draft.name || '')}">
    </label>
    ${macroFields(draft, 'barcode')}
    <button type="button" class="primary" data-action="save-barcode-food">Save to my foods</button>
    <button type="button" class="ghost" data-action="log-barcode">Log this meal</button>`;
}
