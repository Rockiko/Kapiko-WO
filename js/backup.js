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
  if (!data || typeof data !== 'object') return ['ไฟล์ว่าง'];
  if (!data.settings || !isIsoDate(data.settings.startDate)) problems.push('ไม่มีวันเริ่มโปรแกรมที่ถูกต้อง');
  if (data.formatVersion != null && data.formatVersion !== 1 && data.formatVersion !== 2) {
    problems.push(`รุ่นไฟล์ ${data.formatVersion} ยังไม่รองรับ`);
  }
  if (!Array.isArray(data.sessions)) problems.push('ไม่มีรายการเซสชัน');
  const seen = new Set();
  (data.sessions || []).forEach((session, index) => {
    const label = `เซสชันลำดับที่ ${index + 1}`;
    if (!session || typeof session !== 'object') {
      problems.push(`${label} ไม่ใช่ข้อมูล`);
      return;
    }
    if (typeof session.id !== 'string' || !session.id) problems.push(`${label} ไม่มีรหัส`);
    else if (seen.has(session.id)) problems.push(`รหัสเซสชัน ${session.id} ซ้ำ`);
    else seen.add(session.id);
    if (!isIsoDate(session.date)) problems.push(`${label} ไม่มีวันที่ที่ถูกต้อง`);
    if (!Array.isArray(session.exercises)) {
      problems.push(`${session.id || label} ไม่มีรายการท่า`);
      return;
    }
    session.exercises.forEach((exercise, exerciseIndex) => {
      if (!exercise || typeof exercise.exerciseId !== 'string' || !exercise.exerciseId) {
        problems.push(`ท่าที่ ${exerciseIndex + 1} ใน ${session.id || label} ไม่มีรหัสท่า`);
      }
      if (!Array.isArray(exercise?.sets)) {
        problems.push(`ท่าที่ ${exerciseIndex + 1} ใน ${session.id || label} ไม่มีเซต`);
        return;
      }
      exercise.sets.forEach((set, setIndex) => {
        const setLabel = `เซตที่ ${set?.setNo || setIndex + 1}`;
        if (!set || typeof set !== 'object') {
          problems.push(`${setLabel} ใน ${session.id || label} ไม่ใช่ข้อมูล`);
          return;
        }
        if (!Number.isFinite(Number(set.setNo)) || Number(set.setNo) <= 0) {
          problems.push(`${setLabel} ใน ${session.id || label} ไม่มีเลขเซต`);
        }
        if (!session.id || set.sessionId === '' || set.sessionId == null && Object.prototype.hasOwnProperty.call(set, 'sessionId') || (set.sessionId && set.sessionId !== session.id)) {
          problems.push(`${setLabel} ไม่มีรหัสเซสชันที่ตรงกัน`);
        }
      });
    });
  });
  (data.body || []).forEach((entry, index) => {
    if (!entry || !isIsoDate(entry.date)) problems.push(`ร่างกายลำดับที่ ${index + 1} ไม่มีวันที่`);
  });
  const foodIds = new Set((data.foods || []).map((food) => food?.id).filter(Boolean));
  (data.foods || []).forEach((food, index) => {
    if (!food?.id) problems.push(`อาหารลำดับที่ ${index + 1} ไม่มีรหัส`);
  });
  (data.foodEntries || []).forEach((entry, index) => {
    if (!entry?.id) problems.push(`มื้อลำดับที่ ${index + 1} ไม่มีรหัส`);
    if (!entry || !isIsoDate(entry.date)) problems.push(`มื้อลำดับที่ ${index + 1} ไม่มีวันที่`);
    if (entry?.foodId && !foodIds.has(entry.foodId)) problems.push(`มื้อ ${entry.id || index + 1} อ้างอาหารที่ไม่มีในไฟล์`);
  });
  (data.days || []).forEach((day, index) => {
    if (!day || !isIsoDate(day.date)) problems.push(`ชนิดวันลำดับที่ ${index + 1} ไม่มีวันที่`);
    if (day && day.dayType && day.dayType !== 'training' && day.dayType !== 'rest') {
      problems.push(`ชนิดวัน ${day.date || index + 1} ไม่ถูกต้อง`);
    }
  });
  const numberField = (value, label) => {
    if (value == null || value === '') return;
    const number = Number(value);
    if (!Number.isFinite(number)) problems.push(`${label} ไม่ใช่ตัวเลข`);
    else if (number < 0) problems.push(`${label} ติดลบไม่ได้`);
  };
  (data.sessions || []).forEach((session) => {
    (session?.exercises || []).forEach((exercise) => {
      (exercise?.sets || []).forEach((set) => {
        const where = `เซสชัน ${session?.id || '?'} เซต ${set?.setNo || '?'}`;
        numberField(set?.loadKg, `${where} ฟิลด์ loadKg`);
        numberField(set?.assistKg, `${where} ฟิลด์ assistKg`);
        numberField(set?.seconds, `${where} ฟิลด์ seconds`);
        if (set?.reps != null && set.reps !== '') {
          const reps = Number(set.reps);
          if (!Number.isInteger(reps)) problems.push(`${where} ฟิลด์ reps ต้องเป็นจำนวนเต็ม`);
          else if (reps < 0) problems.push(`${where} ฟิลด์ reps ติดลบไม่ได้`);
        }
      });
    });
  });
  (data.body || []).forEach((entry, index) => {
    ['bodyWeightKg', 'waistCm', 'chestCm', 'armCm', 'thighCm'].forEach((field) => {
      numberField(entry?.[field], `ร่างกายลำดับที่ ${index + 1} ฟิลด์ ${field}`);
    });
  });
  (data.foodEntries || []).forEach((entry, index) => {
    ['kcal', 'proteinG', 'carbsG', 'fatG', 'fibreG'].forEach((field) => {
      numberField(entry?.[field], `มื้อลำดับที่ ${index + 1} ฟิลด์ ${field}`);
    });
  });
  if (data.settings) {
    numberField(data.settings.loadStepKg, 'ตั้งค่า loadStepKg');
    numberField(data.settings.assistStepKg, 'ตั้งค่า assistStepKg');
    numberField(data.settings.restSeconds, 'ตั้งค่า restSeconds');
  }
  const planIds = new Set();
  const versionIds = new Set();
  (data.versions || []).forEach((version, index) => {
    if (!version || typeof version.id !== 'string' || !version.id) {
      problems.push(`โปรแกรมเวอร์ชันลำดับที่ ${index + 1} ไม่มีรหัส`);
      return;
    }
    if (versionIds.has(version.id)) problems.push(`รหัสโปรแกรม ${version.id} ซ้ำ`);
    versionIds.add(version.id);
    if (version.plans != null && !Array.isArray(version.plans)) {
      problems.push(`โปรแกรม ${version.id} ฟิลด์ plans ต้องเป็นรายการ`);
      return;
    }
    (version.plans || []).forEach((plan, planIndex) => {
      if (!plan || typeof plan.id !== 'string' || !plan.id) {
        problems.push(`แผนลำดับที่ ${planIndex + 1} ใน ${version.id} ไม่มีรหัส`);
        return;
      }
      planIds.add(plan.id);
      if (plan.sessions != null && !Array.isArray(plan.sessions)) {
        problems.push(`แผน ${plan.id} ฟิลด์ sessions ต้องเป็นรายการ`);
      }
    });
    if (version.exerciseLibrary != null && !Array.isArray(version.exerciseLibrary)) {
      problems.push(`โปรแกรม ${version.id} ฟิลด์ exerciseLibrary ต้องเป็นรายการ`);
    }
  });
  (data.assignments || []).forEach((assignment, index) => {
    if (!assignment?.planId || !planIds.has(assignment.planId)) {
      problems.push(`การสลับแผนลำดับที่ ${index + 1} ชี้ไปแผนที่ไม่มีในไฟล์`);
    }
  });
  const nutritionIds = new Set();
  (data.nutritionVersions || []).forEach((version, index) => {
    if (version?.id) {
      if (nutritionIds.has(version.id)) problems.push(`รหัสเป้าอาหาร ${version.id} ซ้ำ`);
      nutritionIds.add(version.id);
    }
    problems.push(...validateNutritionVersion(version, `เป้าอาหารลำดับที่ ${index + 1}`).map((item) => item));
  });
  const foodSeen = new Set();
  (data.foods || []).forEach((food) => {
    if (!food?.id) return;
    if (foodSeen.has(food.id)) problems.push(`รหัสอาหาร ${food.id} ซ้ำ`);
    foodSeen.add(food.id);
  });
  const entrySeen = new Set();
  (data.foodEntries || []).forEach((entry) => {
    if (!entry?.id) return;
    if (entrySeen.has(entry.id)) problems.push(`รหัสมื้อ ${entry.id} ซ้ำ`);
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
  return `ไม่ได้นำเข้า เพราะไฟล์มีจุดผิดพลาด ข้อมูลเดิมยังอยู่\n${problems.map((item) => `- ${item}`).join('\n')}`;
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('ไฟล์ไม่ใช่ JSON');
  }
  if (!data || data.format !== BACKUP_FORMAT) {
    throw new Error('ไฟล์นี้ไม่ใช่ข้อมูลสำรองของ Daizuke Gym');
  }
  if (data.formatVersion !== 1 && data.formatVersion !== 2) {
    throw new Error(formatRestoreError(['รุ่นไฟล์ไม่รองรับ']));
  }
  const arrayProblems = [];
  ['programmeVersions', 'sessions', 'body'].forEach((key) => {
    if (!Array.isArray(data[key])) arrayProblems.push(`ฟิลด์ ${key} ต้องเป็นรายการ`);
  });
  ['planAssignments', 'foods', 'foodEntries', 'days', 'nutritionVersions'].forEach((key) => {
    if (data[key] != null && !Array.isArray(data[key])) arrayProblems.push(`ฟิลด์ ${key} ต้องเป็นรายการ`);
  });
  if (arrayProblems.length) throw new Error(formatRestoreError(arrayProblems));
  if (!data.settings || !data.settings.startDate) {
    throw new Error('ไฟล์สำรองไม่มีค่าตั้งต้น');
  }
  const restored = migrateBackup(data);
  const problems = validateRestoredData(restored);
  if (problems.length) throw new Error(formatRestoreError(problems));
  return restored;
}
