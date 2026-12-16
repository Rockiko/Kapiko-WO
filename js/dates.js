/** Calendar helpers. Programme dates are YYYY-MM-DD in the local calendar. */

export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, days) {
  const dt = parseISODate(iso);
  dt.setDate(dt.getDate() + days);
  return todayISO(dt);
}

export function daysBetween(fromIso, toIso) {
  const ms = parseISODate(toIso) - parseISODate(fromIso);
  return Math.round(ms / 86400000);
}

/** 1 = Monday … 7 = Sunday. */
export function weekdayMon1(iso) {
  const day = parseISODate(iso).getDay();
  return day === 0 ? 7 : day;
}

/**
 * Week 1 is the 7 days beginning on startDate.
 * 14 Dec 2026 → week 1 through 20 Dec; 28 Dec → week 3.
 * Dates before the start date are week 0.
 */
export function programmeWeek(iso, startDate) {
  const diff = daysBetween(startDate, iso);
  if (diff < 0) return 0;
  return Math.floor(diff / 7) + 1;
}

/** First day of the programme week that contains iso. Pre-start weeks step back by 7. */
export function programmeWeekStart(iso, startDate) {
  const diff = daysBetween(startDate, iso);
  const steps = Math.floor(diff / 7);
  return addDays(startDate, steps * 7);
}

export function programmeWeekEnd(iso, startDate) {
  return addDays(programmeWeekStart(iso, startDate), 6);
}

export const EN_WEEKDAYS_FULL = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const EN_WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Kept name: callers still say formatThai. Output is English, e.g. 16 Dec 2026. */
export function formatThai(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${EN_MONTHS[m - 1]} ${y}`;
}

export function weekdayTh(iso) {
  return EN_WEEKDAYS_FULL[weekdayMon1(iso)];
}

export function weekdayEn(iso) {
  return EN_WEEKDAYS[weekdayMon1(iso)];
}
