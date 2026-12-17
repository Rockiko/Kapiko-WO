import { weekdayMon1 } from './dates.js';
import { sessionCalendar } from './rules.js';

export const NUTRITION_START = '2026-12-21';

export function defaultNutritionVersion() {
  return {
    id: 'nut-seed',
    effectiveFrom: NUTRITION_START,
    trainingKcal: 2300,
    restKcal: 2100,
    proteinG: 170,
    proteinOnTargetG: 160,
    fatMinG: 60,
    fatMaxG: 70,
    fibreMinG: 25,
    fibreMaxG: 35,
    createdAt: '2026-12-21T00:00:00.000Z',
    source: 'seed',
  };
}

/** Null before the first effective date. A later version wins on the same date. */
export function nutritionTargetOn(versions, isoDate) {
  if (!versions?.length || !isoDate) return null;
  const eligible = versions.filter((version) => version.effectiveFrom <= isoDate);
  if (!eligible.length) return null;
  return eligible.slice().sort((a, b) => {
    if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom < b.effectiveFrom ? 1 : -1;
    if ((a.createdAt || '') !== (b.createdAt || '')) return (a.createdAt || '') < (b.createdAt || '') ? 1 : -1;
    if ((a.source === 'seed') !== (b.source === 'seed')) return a.source === 'seed' ? 1 : -1;
    return 0;
  })[0];
}

export function validateNutritionVersion(version, label = 'Food target') {
  const problems = [];
  if (!version || typeof version !== 'object') return [`${label} is not an object`];
  if (typeof version.effectiveFrom !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version.effectiveFrom)) {
    problems.push(`${label}: effective date is not valid`);
  }
  const finite = (key, name) => {
    const value = version[key];
    const number = Number(value);
    if (!Number.isFinite(number)) problems.push(`${label}: ${name} must be a number`);
    else if (number < 0) problems.push(`${label}: ${name} cannot be negative`);
    return number;
  };
  finite('trainingKcal', 'training calories');
  finite('restKcal', 'rest calories');
  const protein = finite('proteinG', 'protein');
  const floor = finite('proteinOnTargetG', 'protein minimum');
  if (Number.isFinite(protein) && Number.isFinite(floor) && floor > protein) {
    problems.push(`${label}: protein minimum is above the target`);
  }
  const fatMin = finite('fatMinG', 'fat low');
  const fatMax = finite('fatMaxG', 'fat high');
  if (Number.isFinite(fatMin) && Number.isFinite(fatMax) && fatMin > fatMax) problems.push(`${label}: fat range is reversed`);
  const fibreMin = finite('fibreMinG', 'fibre low');
  const fibreMax = finite('fibreMaxG', 'fibre high');
  if (Number.isFinite(fibreMin) && Number.isFinite(fibreMax) && fibreMin > fibreMax) problems.push(`${label}: fibre range is reversed`);
  return problems;
}

export function defaultTrainingWeekdays(plan) {
  const days = (plan?.sessions || [])
    .map((session) => Number(session.weekday))
    .filter((day) => day >= 1 && day <= 7);
  return days.length ? [...new Set(days)] : [1, 2, 4, 5];
}

export function defaultDayType(iso, plan) {
  return defaultTrainingWeekdays(plan).includes(weekdayMon1(iso)) ? 'training' : 'rest';
}

export function freezeFoodDay(date, plan, versions, days) {
  const existing = (days || []).find((day) => day.date === date);
  if (existing?.frozen) return existing;
  const target = nutritionTargetOn(versions, date);
  const dayType = existing?.dayType === 'training' || existing?.dayType === 'rest'
    ? existing.dayType
    : defaultDayType(date, plan);
  return {
    date,
    dayType,
    frozen: true,
    kcalTarget: target ? kcalTarget(target, dayType) : null,
    proteinTarget: target ? Number(target.proteinG) : null,
    proteinOnTargetG: target ? Number(target.proteinOnTargetG) : null,
  };
}

export function retargetFoodDay(date, dayType, versions) {
  const target = nutritionTargetOn(versions, date);
  return {
    date,
    dayType,
    frozen: true,
    kcalTarget: target ? kcalTarget(target, dayType) : null,
    proteinTarget: target ? Number(target.proteinG) : null,
    proteinOnTargetG: target ? Number(target.proteinOnTargetG) : null,
  };
}

export function dayTypeFor(iso, plan, days, cycleStart = null) {
  const saved = (days || []).find((day) => day.date === iso);
  if (saved?.dayType === 'training' || saved?.dayType === 'rest') return saved.dayType;
  if (cycleStart && iso >= cycleStart) {
    return sessionCalendar(plan, cycleStart).some((entry) => entry.weekday === weekdayMon1(iso)) ? 'training' : 'rest';
  }
  return defaultDayType(iso, plan);
}

/** Carbs left after protein and the middle of the fat range. */
export function carbRemainder(version, dayType) {
  const kcal = dayType === 'rest' ? Number(version.restKcal) : Number(version.trainingKcal);
  const fatMid = (Number(version.fatMinG) + Number(version.fatMaxG)) / 2;
  return Math.round((kcal - Number(version.proteinG) * 4 - fatMid * 9) / 4);
}

export function kcalTarget(version, dayType) {
  return dayType === 'rest' ? Number(version.restKcal) : Number(version.trainingKcal);
}

export function scaledAmount(base, multiplier) {
  if (base == null || base === '') return null;
  const n = Number(base);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * Number(multiplier) * 10) / 10;
}

export function dailyTotals(entries) {
  let kcal = 0;
  let proteinG = 0;
  let carbs = 0;
  let fat = 0;
  let fibre = 0;
  let hasCarbs = false;
  let hasFat = false;
  let hasFibre = false;
  const meals = new Set();
  let estimated = false;
  for (const entry of entries || []) {
    kcal += Number(entry.kcal) || 0;
    proteinG += Number(entry.proteinG) || 0;
    if (entry.carbsG != null && entry.carbsG !== '') {
      carbs += Number(entry.carbsG);
      hasCarbs = true;
    }
    if (entry.fatG != null && entry.fatG !== '') {
      fat += Number(entry.fatG);
      hasFat = true;
    }
    if (entry.fibreG != null && entry.fibreG !== '') {
      fibre += Number(entry.fibreG);
      hasFibre = true;
    }
    if (entry.meal != null) meals.add(String(entry.meal));
    if (entry.estimated) estimated = true;
  }
  const round = (n) => Math.round(n * 10) / 10;
  return {
    kcal: round(kcal),
    proteinG: round(proteinG),
    carbsG: hasCarbs ? round(carbs) : null,
    fatG: hasFat ? round(fat) : null,
    fibreG: hasFibre ? round(fibre) : null,
    mealsLogged: meals.size,
    estimated,
    count: (entries || []).length,
  };
}

/** On target from proteinOnTargetG upward, even when still short of the full protein goal. */
export function proteinStatus(grams, version) {
  if (grams == null || !version) return 'none';
  if (Number(grams) + 1e-9 >= Number(version.proteinOnTargetG)) return 'on-target';
  return 'low';
}

export function productFromOff(json) {
  const product = json?.product;
  if (!product) return null;
  const nutriments = product.nutriments || {};
  // Never mix serving and per-100 g values in the same result.
  const read = (key, suffix) => {
    const value = nutriments[key + suffix];
    if (value == null || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 10) / 10 : null;
  };
  const serving = read('energy-kcal', '_serving') != null && read('proteins', '_serving') != null;
  const suffix = serving ? '_serving' : '_100g';
  const num = (key) => read(key, suffix);
  if (num('energy-kcal') == null && num('proteins') == null) return null;
  const tags = product.allergens_tags || [];
  const shellfish = tags.some((tag) => /crustaceans|molluscs/.test(String(tag)));
  return {
    name: product.product_name_th || product.product_name || product.product_name_en || 'Unknown food',
    kcal: num('energy-kcal'),
    proteinG: num('proteins'),
    carbsG: num('carbohydrates'),
    fatG: num('fat'),
    fibreG: num('fiber'),
    shellfish,
    basis: serving ? 'serving' : '100g',
  };
}
