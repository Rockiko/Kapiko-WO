export const TRAINING_COLUMNS = [
  'date',
  'programme_week',
  'session',
  'exercise',
  'variant',
  'set_no',
  'load_kg',
  'assist_kg',
  'reps',
  'seconds',
  'plan_name',
  'notes',
  'exercise_id',
  'rep_min',
  'rep_max',
];

export const BODY_COLUMNS = ['date', 'body_weight_kg', 'waist_cm', 'chest_cm', 'arm_cm', 'thigh_cm'];

export const NUTRITION_COLUMNS = [
  'date',
  'day_type',
  'kcal',
  'protein_g',
  'carbs_g',
  'fat_g',
  'fibre_g',
  'meals_logged',
  'estimated_flag',
  'body_weight_kg',
];

function csvCell(value) {
  if (value == null || value === '') return '';
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(columns, rows) {
  const lines = [columns.join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => csvCell(row[column])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function withBom(csv) {
  return `\uFEFF${csv}`;
}

/**
 * One row per confirmed set.
 * `session` is the programme day name plus the session name (Mon Upper A)
 * so the day name and the workout both survive in the single column.
 */
export function trainingRows(sessions) {
  const sorted = (sessions || []).slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.updatedAt || '') < (b.updatedAt || '') ? -1 : 1;
  });
  const rows = [];
  for (const session of sorted) {
    const day = session.dayName || '';
    const sessionLabel = [day, session.sessionName || ''].filter(Boolean).join(' ');
    for (const exercise of session.exercises || []) {
      for (const set of exercise.sets || []) {
        if (set.confirmed !== true) continue;
        rows.push({
          date: session.date,
          programme_week: session.programmeWeek ?? '',
          session: sessionLabel,
          exercise: exercise.name || '',
          variant: exercise.variantName || '',
          set_no: set.setNo,
          load_kg: set.loadKg ?? '',
          assist_kg: set.assistKg ?? '',
          reps: set.reps ?? '',
          seconds: set.seconds ?? '',
          plan_name: session.planName || '',
          notes: set.notes || '',
          exercise_id: exercise.exerciseId || '',
          rep_min: exercise.repsMin ?? '',
          rep_max: exercise.repsMax ?? '',
        });
      }
    }
  }
  return rows;
}

function hasBody(entry) {
  return ['bodyWeightKg', 'waistCm', 'chestCm', 'armCm', 'thighCm'].some((key) => entry[key] != null && entry[key] !== '');
}

export function bodyRows(entries) {
  return (entries || [])
    .filter(hasBody)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((entry) => ({
      date: entry.date,
      body_weight_kg: entry.bodyWeightKg ?? '',
      waist_cm: entry.waistCm ?? '',
      chest_cm: entry.chestCm ?? '',
      arm_cm: entry.armCm ?? '',
      thigh_cm: entry.thighCm ?? '',
    }));
}

export function nutritionRows(entries, body, dayTypeOf) {
  const dates = [...new Set((entries || []).map((entry) => entry.date))].sort();
  return dates.map((date) => {
    const dayEntries = entries.filter((entry) => entry.date === date);
    const totals = dayEntries.reduce((sum, entry) => {
      sum.kcal += Number(entry.kcal) || 0;
      sum.protein += Number(entry.proteinG) || 0;
      if (entry.carbsG != null && entry.carbsG !== '') {
        sum.carbs += Number(entry.carbsG);
        sum.hasCarbs = true;
      }
      if (entry.fatG != null && entry.fatG !== '') {
        sum.fat += Number(entry.fatG);
        sum.hasFat = true;
      }
      if (entry.fibreG != null && entry.fibreG !== '') {
        sum.fibre += Number(entry.fibreG);
        sum.hasFibre = true;
      }
      sum.meals.add(String(entry.meal));
      if (entry.estimated) sum.estimated = true;
      return sum;
    }, { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0, hasCarbs: false, hasFat: false, hasFibre: false, meals: new Set(), estimated: false });
    const weight = (body || []).find((item) => item.date === date && item.bodyWeightKg != null);
    const round = (n) => Math.round(n * 10) / 10;
    return {
      date,
      day_type: dayTypeOf(date),
      kcal: round(totals.kcal),
      protein_g: round(totals.protein),
      carbs_g: totals.hasCarbs ? round(totals.carbs) : '',
      fat_g: totals.hasFat ? round(totals.fat) : '',
      fibre_g: totals.hasFibre ? round(totals.fibre) : '',
      meals_logged: totals.meals.size,
      estimated_flag: totals.estimated ? 1 : 0,
      body_weight_kg: weight ? weight.bodyWeightKg : '',
    };
  });
}

export function trainingCsv(sessions) {
  return withBom(toCsv(TRAINING_COLUMNS, trainingRows(sessions)));
}

export function bodyCsv(entries) {
  return withBom(toCsv(BODY_COLUMNS, bodyRows(entries)));
}

export function nutritionCsv(entries, body, dayTypeOf) {
  return withBom(toCsv(NUTRITION_COLUMNS, nutritionRows(entries, body, dayTypeOf)));
}
