// All calendar maths uses plain "YYYY-MM-DD" strings and UTC day numbers,
// so it never shifts by a day because of time zones, midnight or daylight saving.

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function isDateStr(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function isTimeStr(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = /^(\d{2}):(\d{2})(:\d{2})?$/.exec(s);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function toDayNumber(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function fromDayNumber(n: number): string {
  const dt = new Date(n * DAY_MS);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Today's date on this phone, in its own local time. */
export function todayStr(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(s: string, n: number): string {
  return fromDayNumber(toDayNumber(s) + n);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(s: string): number {
  // Day 0 (1970-01-01) was a Thursday.
  return (((toDayNumber(s) + 4) % 7) + 7) % 7;
}

/** 0 = Monday … 6 = Sunday, for Monday-first calendars. */
export function weekdayMonFirst(s: string): number {
  return (weekday(s) + 6) % 7;
}

export function monthKey(s: string): string {
  return s.slice(0, 7);
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

/** Cells for a Monday-first month grid: null for padding, else a date string. Always whole weeks. */
export function monthGrid(ym: string): (string | null)[] {
  const [y, m] = ym.split('-').map(Number);
  const first = `${y}-${pad(m)}-01`;
  const lead = weekdayMonFirst(first);
  const n = daysInMonth(y, m);
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= n; d++) cells.push(`${y}-${pad(m)}-${pad(d)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function monthLabel(ym: string): { month: string; year: string } {
  const [y, m] = ym.split('-').map(Number);
  return { month: MONTHS_LONG[m - 1], year: String(y) };
}

export function fmtDate(s: string, style: 'short' | 'day' | 'long' | 'weekday' | 'dm' = 'short'): string {
  if (!isDateStr(s)) return '';
  const [y, m, d] = s.split('-').map(Number);
  const wd = weekday(s);
  switch (style) {
    case 'day':
      return `${WEEKDAYS[wd]} ${d} ${MONTHS[m - 1]}`;
    case 'long':
      return `${WEEKDAYS[wd]}, ${d} ${MONTHS[m - 1]} ${y}`;
    case 'weekday':
      return WEEKDAYS_LONG[wd];
    case 'dm':
      return `${d} ${MONTHS[m - 1]}`;
    default:
      return `${d} ${MONTHS[m - 1]} ${y}`;
  }
}

export function timeToMin(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function minToTime(min: number): string {
  const x = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
}

export function fmtTime(t: string): string {
  if (!isTimeStr(t)) return '';
  const [h, m] = t.split(':').map(Number);
  const ap = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${ap}`;
}

/** When to leave, given start time and travel minutes. Crosses midnight correctly. */
export function leaveBy(date: string, start: string, travelMin: number): { date: string; time: string } {
  const abs = toDayNumber(date) * 1440 + timeToMin(start) - Math.max(0, travelMin || 0);
  const day = Math.floor(abs / 1440);
  return { date: fromDayNumber(day), time: minToTime(abs - day * 1440) };
}

/** Absolute minutes since 1970 (local wall-clock), for comparing events across days. */
export function absMinutes(date: string, time: string): number {
  return toDayNumber(date) * 1440 + timeToMin(time);
}

export function relativeDay(s: string, today: string = todayStr()): string {
  const diff = toDayNumber(s) - toDayNumber(today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return fmtDate(s, 'day');
}
