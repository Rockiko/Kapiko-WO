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
    <input type="date" data-edit="${esc(edit)}" value="${esc(iso)}" aria-label="เลือกวันที่">
  </label>`;
}

export function numValue(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '';
}

const MEALS = [[1, 'มื้อ 1'], [2, 'มื้อ 2'], [3, 'มื้อ 3']];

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
      <h1>อาหาร</h1>
      ${thaiDateField('food-date', date)}
    </header>
    <div class="day-type" data-testid="day-type">
      <button type="button" class="${dayType === 'training' ? 'is-on' : ''}" data-action="set-day-type" data-day-type="training">วันฝึก</button>
      <button type="button" class="${dayType === 'rest' ? 'is-on' : ''}" data-action="set-day-type" data-day-type="rest">วันพัก</button>
    </div>
    ${target ? `<section class="stat" data-testid="food-targets">
      <p class="stat-k">แคลอรีที่เหลือ</p>
      <p class="stat-v" data-testid="kcal-remaining">${kcalLeft < 0 ? `เกิน ${esc(fmt(Math.abs(kcalLeft)))}` : esc(fmt(kcalLeft))}</p>
      <p class="stat-sub">เป้า ${esc(goal)} · กินแล้ว <span data-testid="day-kcal">${esc(fmt(totals.kcal))}</span></p>
      <p class="stat-k">โปรตีนที่เหลือ</p>
      <p class="stat-v" data-testid="protein-remaining">${esc(fmt(proteinLeft))}<span> ก.</span></p>
      <p class="stat-sub">${status === 'on-target' ? 'ถึงเกณฑ์แล้ว (ตั้งแต่ 160 ก.)' : `เป้า ${esc(target.proteinG)} ก. · ถึงเกณฑ์ตั้งแต่ ${esc(target.proteinOnTargetG)} ก.`}${totals.estimated ? ' · วันนี้เป็นค่าประมาณ' : ''}</p>
      <p class="hint">ไขมัน ${esc(target.fatMinG)}–${esc(target.fatMaxG)} ก. · คาร์บที่เหลือประมาณ ${esc(carbs)} ก. · ไฟเบอร์ ${esc(target.fibreMinG)}–${esc(target.fibreMaxG)} ก.</p>
      ${totals.fatG != null || totals.carbsG != null || totals.fibreG != null ? `<p class="hint">วันนี้${totals.carbsG == null ? '' : ` คาร์บ ${esc(fmt(totals.carbsG))}`} ${totals.fatG == null ? '' : `ไขมัน ${esc(fmt(totals.fatG))}`} ${totals.fibreG == null ? '' : `ไฟเบอร์ ${esc(fmt(totals.fibreG))}`}</p>` : ''}
    </section>` : '<p class="hint">ก่อน 21 ธ.ค. 2026 บันทึกได้ แต่ยังไม่แสดงเป้า</p>'}
    <label class="check"><input type="checkbox" data-edit="food-estimated" ${state.foodEstimated ? 'checked' : ''}> ประมาณ (ร้านอาหารหรืออาหารข้างทาง)</label>
    <div class="meals">
      ${MEALS.map(([id, label]) => `<button type="button" class="tab${Number(state.foodMeal) === id ? ' is-on' : ''}" data-action="pick-meal" data-meal="${id}">${label}</button>`).join('')}
    </div>
    <section data-testid="food-log">
      ${MEALS.map(([id, label]) => {
        const rows = entries.filter((entry) => Number(entry.meal) === id);
        return `<h2>${label}</h2>${rows.length ? rows.map((entry) => `<div class="food-row">
          <div><strong>${esc(entry.name)}</strong>${entry.shellfish ? ' <span class="flag">อาหารทะเลเปลือกแข็ง</span>' : ''}${entry.estimated ? ' <span class="flag">ประมาณ</span>' : ''}
            <small>${esc(fmt(entry.kcal))} kcal · โปรตีน ${esc(fmt(entry.proteinG))} ก.${entry.multiplier && entry.multiplier !== 1 ? ` · ${esc(entry.multiplier)}×` : ''}</small>
          </div>
          <button type="button" data-action="delete-entry" data-entry-id="${esc(entry.id)}" aria-label="ลบ">✕</button>
        </div>`).join('') : '<p class="empty">ยังไม่มีรายการ</p>'}`;
      }).join('')}
    </section>
    <div class="row-actions spread">
      <a class="ghost linkish" href="#/food/foods">ของฉัน</a>
      <a class="ghost linkish" href="#/food/quick">พิมพ์เร็ว</a>
      <a class="ghost linkish" href="#/food/barcode">บาร์โค้ด</a>
    </div>`;
}

function foodsScreen(state) {
  const foods = state.foods || [];
  return `<header class="screen-head">
      <a class="back" href="#/food">อาหาร</a>
      <h1>ของฉัน</h1>
      <p class="dayline">แตะตัวคูณครั้งเดียวเพื่อบันทึกลงมื้อ ${esc(state.foodMeal || 1)}</p>
    </header>
    ${foods.map((food) => `<article class="card" data-food-name="${esc(food.name)}">
      <strong>${esc(food.name)}</strong>
      ${food.shellfish ? '<p class="flag">ธงอาหารทะเลเปลือกแข็ง</p>' : ''}
      <p class="hint">${esc(fmt(food.kcal))} kcal · โปรตีน ${esc(fmt(food.proteinG))} ก. ต่อ 1×</p>
      <div class="meals">
        ${[0.5, 1, 1.5, 2].map((mult) => `<button type="button" data-action="log-food" data-food-id="${esc(food.id)}" data-multiplier="${mult}">${mult}×</button>`).join('')}
      </div>
    </article>`).join('') || '<p class="empty">ยังไม่มีอาหารที่บันทึกไว้</p>'}
    <a class="primary" href="#/food/new">เพิ่มอาหาร</a>`;
}

function macroFields(draft, prefix) {
  return `<label class="field">แคลอรี
      <input inputmode="decimal" data-edit="${prefix}-kcal" value="${numValue(draft.kcal)}" required>
    </label>
    <label class="field">โปรตีน (ก.)
      <input inputmode="decimal" data-edit="${prefix}-protein" value="${numValue(draft.proteinG)}">
    </label>
    <label class="field">คาร์บ (ก.) ไม่บังคับ
      <input inputmode="decimal" data-edit="${prefix}-carbs" value="${numValue(draft.carbsG)}">
    </label>
    <label class="field">ไขมัน (ก.) ไม่บังคับ
      <input inputmode="decimal" data-edit="${prefix}-fat" value="${numValue(draft.fatG)}">
    </label>
    <label class="field">ไฟเบอร์ (ก.) ไม่บังคับ
      <input inputmode="decimal" data-edit="${prefix}-fibre" value="${numValue(draft.fibreG)}">
    </label>
    <label class="check"><input type="checkbox" data-edit="${prefix}-shellfish" ${draft.shellfish ? 'checked' : ''}> อาหารทะเลเปลือกแข็ง</label>
    <p class="hint">ติดธงถ้ามีส่วนผสมของกุ้ง หอย ปู น้ำมันหอย หรือกะปิ ไม่ต้องติดธงปลาหรือน้ำปลา</p>`;
}

function foodForm(state) {
  const draft = state.foodDraft || {};
  return `<header class="screen-head"><a class="back" href="#/food/foods">ของฉัน</a><h1>เพิ่มอาหาร</h1></header>
    <label class="field">ชื่อ
      <input data-edit="food-name" value="${esc(draft.name || '')}">
    </label>
    ${macroFields(draft, 'food')}
    <button type="button" class="primary" data-action="save-food">บันทึกอาหาร</button>`;
}

function quickForm(state) {
  const draft = state.foodDraft || {};
  return `<header class="screen-head"><a class="back" href="#/food">อาหาร</a><h1>พิมพ์เร็ว</h1></header>
    <label class="field">ชื่อ
      <input data-edit="quick-name" value="${esc(draft.name || '')}" placeholder="ทานด่วน">
    </label>
    ${macroFields(draft, 'quick')}
    <button type="button" class="primary" data-action="save-quick">บันทึกมื้อนี้</button>`;
}

function barcodeForm(state) {
  const draft = state.foodDraft || {};
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return `<header class="screen-head"><a class="back" href="#/food">อาหาร</a><h1>บาร์โค้ด</h1></header>
    ${offline ? '<p class="remind" data-testid="barcode-offline">ออฟไลน์อยู่ ใส่แคลอรีและโปรตีนเอง</p>' : ''}
    <p class="hint">${esc(state.barcodeMessage || '')}</p>
    ${state.scanning ? '<video data-testid="barcode-video" autoplay playsinline muted></video>' : ''}
    <div class="row-actions">
      <button type="button" data-action="start-scan">สแกนกล้อง</button>
      <button type="button" data-action="stop-scan">หยุด</button>
    </div>
    <label class="field">ตัวเลขบาร์โค้ด
      <input inputmode="numeric" data-edit="barcode-code" value="${esc(draft.barcode || '')}">
    </label>
    <button type="button" class="ghost" data-action="lookup-barcode">ค้นจาก Open Food Facts</button>
    <label class="field">ชื่อ
      <input data-edit="barcode-name" value="${esc(draft.name || '')}">
    </label>
    ${macroFields(draft, 'barcode')}
    <button type="button" class="primary" data-action="save-barcode-food">เก็บในของฉัน</button>
    <button type="button" class="ghost" data-action="log-barcode">บันทึกมื้อนี้</button>`;
}
