import { defaultNutritionVersion, validateNutritionVersion } from './nutrition.js';

export const BACKUP_FORMAT = 'daizuke-gym-backup';

export function migrateBackup(data) {
  const settings = {
    muscleLow: 8,
    muscleHigh: 20,
    ...(data.settings || {}),
  };
  return {
    settings,
    versions: data.programmeVersions || data.versions || [],
    assignments: Array.isArray(data.planAssignments) ? data.planAssignments : (data.assignments || []),
    sessions: data.sessions || [],
    body: data.body || [],
    foods: data.foods || [],
    foodEntries: data.foodEntries || [],
    days: data.days || [],
    nutritionVersions: data.nutritionVersions?.length ? data.nutritionVersions : [defaultNutritionVersion()],
    exportedAt: data.exportedAt || data.exported_at || null,
  };
}

function exportSettings(settings) {
  const copy = { ...(settings || {}) };
  delete copy.syncUrl;
  delete copy.syncToken;
  delete copy.token;
  delete copy.sync;
  return copy;
}

export function serializeBackup(state, exportedAt) {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    formatVersion: 2,
    exportedAt,
    exported_at: exportedAt,
    settings: exportSettings(state.settings),
    programmeVersions: state.versions,
    planAssignments: state.assignments,
    sessions: state.sessions,
    body: state.body,
    foods: state.foods || [],
    foodEntries: state.foodEntries || [],
    days: state.days || [],
    nutritionVersions: state.nutritionVersions || [],
  }, null, 2);
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Problems found in a backup. Empty means the file can replace stored data. */
export function validateRestoredData(data) {
  const problems = [];
  if (!data || typeof data !== 'object') return ['The file is empty'];
  if (!data.settings || !isIsoDate(data.settings.startDate)) problems.push('Missing a valid programme start date');
  if (data.formatVersion != null && data.formatVersion !== 1 && data.formatVersion !== 2) {
    problems.push(`File version ${data.formatVersion} is not supported`);
  }
  if (!Array.isArray(data.sessions)) problems.push('Missing the session list');
  const seen = new Set();
  (data.sessions || []).forEach((session, index) => {
    const label = `Session ${index + 1}`;
    if (!session || typeof session !== 'object') {
      problems.push(`${label} is not an object`);
      return;
    }
    if (typeof session.id !== 'string' || !session.id) problems.push(`${label} has no id`);
    else if (seen.has(session.id)) problems.push(`Session id ${session.id} is duplicated`);
    else seen.add(session.id);
    if (!isIsoDate(session.date)) problems.push(`${label} has no valid date`);
    if (!Array.isArray(session.exercises)) {
      problems.push(`${session.id || label} has no exercise list`);
      return;
    }
    session.exercises.forEach((exercise, exerciseIndex) => {
      if (!exercise || typeof exercise.exerciseId !== 'string' || !exercise.exerciseId) {
        problems.push(`Exercise ${exerciseIndex + 1} in ${session.id || label} has no exercise id`);
      }
      if (!Array.isArray(exercise?.sets)) {
        problems.push(`Exercise ${exerciseIndex + 1} in ${session.id || label} has no sets`);
        return;
      }
      exercise.sets.forEach((set, setIndex) => {
        const setLabel = `Set ${set?.setNo || setIndex + 1}`;
        if (!set || typeof set !== 'object') {
          problems.push(`${setLabel} in ${session.id || label} is not an object`);
          return;
        }
        if (!Number.isFinite(Number(set.setNo)) || Number(set.setNo) <= 0) {
          problems.push(`${setLabel} in ${session.id || label} has no set number`);
        }
        if (!session.id || set.sessionId === '' || set.sessionId == null && Object.prototype.hasOwnProperty.call(set, 'sessionId') || (set.sessionId && set.sessionId !== session.id)) {
          problems.push(`${setLabel} does not match its session id`);
        }
      });
    });
  });
  (data.body || []).forEach((entry, index) => {
    if (!entry || !isIsoDate(entry.date)) problems.push(`Body entry ${index + 1} has no date`);
  });
  const foodIds = new Set((data.foods || []).map((food) => food?.id).filter(Boolean));
  (data.foods || []).forEach((food, index) => {
    if (!food?.id) problems.push(`Food ${index + 1} has no id`);
  });
  (data.foodEntries || []).forEach((entry, index) => {
    if (!entry?.id) problems.push(`Meal ${index + 1} has no id`);
    if (!entry || !isIsoDate(entry.date)) problems.push(`Meal ${index + 1} has no date`);
    if (entry?.foodId && !foodIds.has(entry.foodId)) problems.push(`Meal ${entry.id || index + 1} points at a food that is not in the file`);
  });
  (data.days || []).forEach((day, index) => {
    if (!day || !isIsoDate(day.date)) problems.push(`Day type ${index + 1} has no date`);
    if (day && day.dayType && day.dayType !== 'training' && day.dayType !== 'rest') {
      problems.push(`Day type ${day.date || index + 1} is not valid`);
    }
  });
  const numberField = (value, label) => {
    if (value == null || value === '') return;
    const number = Number(value);
    if (!Number.isFinite(number)) problems.push(`${label} is not a number`);
    else if (number < 0) problems.push(`${label} cannot be negative`);
  };
  (data.sessions || []).forEach((session) => {
    (session?.exercises || []).forEach((exercise) => {
      (exercise?.sets || []).forEach((set) => {
        const where = `Session ${session?.id || '?'} set ${set?.setNo || '?'}`;
        numberField(set?.loadKg, `${where} field loadKg`);
        numberField(set?.assistKg, `${where} field assistKg`);
        numberField(set?.seconds, `${where} field seconds`);
        if (set?.reps != null && set.reps !== '') {
          const reps = Number(set.reps);
          if (!Number.isInteger(reps)) problems.push(`${where} field reps must be a whole number`);
          else if (reps < 0) problems.push(`${where} field reps cannot be negative`);
        }
      });
    });
  });
  (data.body || []).forEach((entry, index) => {
    ['bodyWeightKg', 'waistCm', 'chestCm', 'armCm', 'thighCm'].forEach((field) => {
      numberField(entry?.[field], `Body entry ${index + 1} field ${field}`);
    });
  });
  (data.foodEntries || []).forEach((entry, index) => {
    ['kcal', 'proteinG', 'carbsG', 'fatG', 'fibreG'].forEach((field) => {
      numberField(entry?.[field], `Meal ${index + 1} field ${field}`);
    });
  });
  if (data.settings) {
    numberField(data.settings.loadStepKg, 'Setting loadStepKg');
    numberField(data.settings.assistStepKg, 'Setting assistStepKg');
    numberField(data.settings.restSeconds, 'Setting restSeconds');
  }
  const planIds = new Set();
  const versionIds = new Set();
  (data.versions || []).forEach((version, index) => {
    if (!version || typeof version.id !== 'string' || !version.id) {
      problems.push(`Programme version ${index + 1} has no id`);
      return;
    }
    if (versionIds.has(version.id)) problems.push(`Programme id ${version.id} is duplicated`);
    versionIds.add(version.id);
    if (version.plans != null && !Array.isArray(version.plans)) {
      problems.push(`Programme ${version.id} field plans must be a list`);
      return;
    }
    (version.plans || []).forEach((plan, planIndex) => {
      if (!plan || typeof plan.id !== 'string' || !plan.id) {
        problems.push(`Plan ${planIndex + 1} in ${version.id} has no id`);
        return;
      }
      planIds.add(plan.id);
      if (plan.sessions != null && !Array.isArray(plan.sessions)) {
        problems.push(`Plan ${plan.id} field sessions must be a list`);
      }
    });
    if (version.exerciseLibrary != null && !Array.isArray(version.exerciseLibrary)) {
      problems.push(`Programme ${version.id} field exerciseLibrary must be a list`);
    }
  });
  (data.assignments || []).forEach((assignment, index) => {
    if (!assignment?.planId || !planIds.has(assignment.planId)) {
      problems.push(`Plan switch ${index + 1} points at a plan that is not in the file`);
    }
  });
  const nutritionIds = new Set();
  (data.nutritionVersions || []).forEach((version, index) => {
    if (version?.id) {
      if (nutritionIds.has(version.id)) problems.push(`Food target id ${version.id} is duplicated`);
      nutritionIds.add(version.id);
    }
    problems.push(...validateNutritionVersion(version, `Food target ${index + 1}`).map((item) => item));
  });
  const foodSeen = new Set();
  (data.foods || []).forEach((food) => {
    if (!food?.id) return;
    if (foodSeen.has(food.id)) problems.push(`Food id ${food.id} is duplicated`);
    foodSeen.add(food.id);
  });
  const entrySeen = new Set();
  (data.foodEntries || []).forEach((entry) => {
    if (!entry?.id) return;
    if (entrySeen.has(entry.id)) problems.push(`Meal id ${entry.id} is duplicated`);
    entrySeen.add(entry.id);
  });
  return problems;
}

export function summarizeBackup(data) {
  return {
    sessions: Array.isArray(data?.sessions) ? data.sessions.length : 0,
    bodyDays: Array.isArray(data?.body) ? data.body.length : 0,
    foodEntries: Array.isArray(data?.foodEntries) ? data.foodEntries.length : 0,
    exportedAt: data?.exportedAt || data?.exported_at || null,
  };
}

export function formatRestoreError(problems) {
  return `Not imported. The file has problems and your data is still here.\n${problems.map((item) => `- ${item}`).join('\n')}`;
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The file is not JSON');
  }
  if (!data || data.format !== BACKUP_FORMAT) {
    throw new Error('This file is not a Daizuke Gym backup');
  }
  if (data.formatVersion !== 1 && data.formatVersion !== 2) {
    throw new Error(formatRestoreError(['File version is not supported']));
  }
  const arrayProblems = [];
  ['programmeVersions', 'sessions', 'body'].forEach((key) => {
    if (!Array.isArray(data[key])) arrayProblems.push(`Field ${key} must be a list`);
  });
  ['planAssignments', 'foods', 'foodEntries', 'days', 'nutritionVersions'].forEach((key) => {
    if (data[key] != null && !Array.isArray(data[key])) arrayProblems.push(`Field ${key} must be a list`);
  });
  if (arrayProblems.length) throw new Error(formatRestoreError(arrayProblems));
  if (!data.settings || !data.settings.startDate) {
    throw new Error('The backup has no settings');
  }
  const restored = migrateBackup(data);
  const problems = validateRestoredData(restored);
  if (problems.length) throw new Error(formatRestoreError(problems));
  return restored;
}
