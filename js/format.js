export const MUSCLES = [
  ['chest', 'อก'],
  ['back', 'หลัง'],
  ['quads', 'ต้นขาหน้า'],
  ['hamstrings', 'ต้นขาหลัง'],
  ['shoulders', 'ไหล่'],
  ['side-delt', 'ไหล่ด้านข้าง'],
  ['rear-delt', 'ไหล่ด้านหลัง'],
  ['biceps', 'ไบเซป'],
  ['triceps', 'ไตรเซป'],
  ['calves', 'น่อง'],
  ['glutes', 'ก้น'],
  ['core', 'แกนกลาง'],
  ['grip', 'แรงกำ'],
];

export const EQUIPMENT_OPTIONS = [
  ['', 'ไม่ระบุ'],
  ['dumbbell', 'ดัมเบล'],
  ['barbell', 'บาร์เบล'],
  ['machine', 'เครื่อง'],
  ['cable', 'เคเบิล'],
  ['bodyweight', 'น้ำหนักตัว'],
];

export function loadUnit(equipment) {
  return equipment === 'dumbbell' ? 'กก./ข้าง' : 'กก.';
}

export const TRACKING_OPTIONS = [
  ['load', 'น้ำหนัก (kg)'],
  ['assist', 'แรงช่วย (kg)'],
  ['reps', 'เรปอย่างเดียว'],
  ['seconds', 'วินาที'],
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
  const unit = tracking === 'seconds' ? ' วิ' : '';
  if (min === max) return `${min}${unit}`;
  return `${min}–${max}${unit}`;
}

export function formatPerformed(set, tracking, equipment) {
  const unit = equipment === 'dumbbell' ? 'กก./ข้าง' : 'kg';
  if (tracking === 'load') return `${fmt(set.loadKg)} ${unit} × ${fmt(set.reps)}`;
  if (tracking === 'assist') return `ช่วย ${fmt(set.assistKg)} kg × ${fmt(set.reps)}`;
  if (tracking === 'seconds') return `${fmt(set.seconds)} วิ`;
  return `${fmt(set.reps)} เรป`;
}

export function targetText(target) {
  const range = target.repsMin === target.repsMax
    ? String(target.repsMin)
    : `${target.repsMin}–${target.repsMax}`;
  const unit = target.tracking === 'seconds' ? 'วินาที' : 'เรป';
  if (target.reason === 'first') return `กรอบ ${range} ${unit}`;
  if (target.reason === 'add-load') return `${fmt(target.loadKg)} kg · เริ่มที่ ${target.repsMin} เรป`;
  if (target.reason === 'reduce-assist') return `แรงช่วย ${fmt(target.assistKg)} kg · เริ่มที่ ${target.repsMin} เรป`;
  if (target.reason === 'assist-floor') return 'แรงช่วย 0 kg · เพิ่มเรปในกรอบ ' + range;
  if (target.tracking === 'load' && target.loadKg != null) return `${fmt(target.loadKg)} kg · เพิ่มเรปในกรอบ ${range}`;
  if (target.tracking === 'assist' && target.assistKg != null) return `แรงช่วย ${fmt(target.assistKg)} kg · เพิ่มเรปในกรอบ ${range}`;
  if (target.reason === 'add-difficulty' && target.nextSeconds != null) return `เป้าครั้งหน้า ${target.nextSeconds} วิ`;
  if (target.reason === 'top-hold') return `ถึงบนกรอบแล้ว · ${range} ${unit}`;
  if (target.tracking === 'seconds') return `เพิ่มเวลาในกรอบ ${range} วินาที`;
  return `เพิ่มเรปในกรอบ ${range}`;
}

export function lastTimeText(item, tracking, equipment) {
  if (!item) return 'ยังไม่มีประวัติ';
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
  if (n > 0) return `+${text} กก.`;
  if (n < 0) return `−${text} กก.`;
  return '0 กก.';
}

export function chartCaption(tracking, equipment) {
  if (tracking === 'assist') return 'แรงช่วย (กก.) — ยิ่งต่ำยิ่งดี';
  if (tracking === 'seconds') return 'วินาทีสูงสุด';
  if (tracking === 'reps') return 'เรปสูงสุด';
  return equipment === 'dumbbell' ? 'น้ำหนักสูงสุด (กก./ข้าง)' : 'น้ำหนักสูงสุด (กก.)';
}
