import { describe, expect, it } from 'vitest';
import * as d from '../../src/lib/dates';

describe('dates', () => {
  it('knows weekdays, including every Monday of 2026 and 2027', () => {
    expect(d.weekday('2026-12-07')).toBe(1); // Monday
    expect(d.weekday('1970-01-01')).toBe(4); // Thursday
    expect(d.weekday('2027-01-01')).toBe(5); // Friday
    let day = '2026-01-05'; // first Monday of 2026
    for (let i = 0; i < 104; i++) {
      expect(d.weekday(day)).toBe(1);
      expect(d.weekdayMonFirst(day)).toBe(0);
      day = d.addDays(day, 7);
    }
  });
  it('adds days across month, year and leap-day boundaries', () => {
    expect(d.addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(d.addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(d.addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(d.addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(d.addDays('2026-03-31', 30)).toBe('2026-04-30');
  });
  it('builds Monday-first month grids with whole weeks', () => {
    for (let i = 0; i < 48; i++) {
      const ym = d.addMonths('2026-01', i);
      const g = d.monthGrid(ym);
      expect(g.length % 7).toBe(0);
      const first = g.findIndex((x) => x !== null);
      expect(d.weekdayMonFirst(g[first]!)).toBe(first);
      expect(g.filter(Boolean).length).toBe(d.daysInMonth(+ym.slice(0, 4), +ym.slice(5)));
    }
    // December 2026 starts on a Tuesday
    expect(d.monthGrid('2026-12')[0]).toBeNull();
    expect(d.monthGrid('2026-12')[1]).toBe('2026-12-01');
    // February 2027 starts on a Monday: no padding
    expect(d.monthGrid('2027-02')[0]).toBe('2027-02-01');
  });
  it('moves months across years', () => {
    expect(d.addMonths('2026-12', 1)).toBe('2027-01');
    expect(d.addMonths('2026-01', -1)).toBe('2025-12');
    expect(d.addMonths('2026-05', -17)).toBe('2024-12');
  });
  it('formats times and works out leave-by across midnight', () => {
    expect(d.fmtTime('00:30')).toBe('12:30 am');
    expect(d.fmtTime('12:00')).toBe('12:00 pm');
    expect(d.fmtTime('16:05:00')).toBe('4:05 pm');
    expect(d.leaveBy('2026-12-07', '05:00', 40)).toEqual({ date: '2026-12-07', time: '04:20' });
    expect(d.leaveBy('2026-12-07', '00:30', 60)).toEqual({ date: '2026-12-06', time: '23:30' });
    expect(d.leaveBy('2027-01-01', '00:15', 30)).toEqual({ date: '2026-12-31', time: '23:45' });
  });
  it('validates input', () => {
    expect(d.isDateStr('2026-02-29')).toBe(false);
    expect(d.isDateStr('2028-02-29')).toBe(true);
    expect(d.isDateStr('2026-13-01')).toBe(false);
    expect(d.isDateStr('')).toBe(false);
    expect(d.isTimeStr('24:00')).toBe(false);
    expect(d.isTimeStr('23:59')).toBe(true);
    expect(d.fmtDate('nonsense')).toBe('');
  });
  it('uses the phone’s local date for today', () => {
    expect(d.todayStr(new Date(2026, 11, 7, 23, 59))).toBe('2026-12-07');
    expect(d.todayStr(new Date(2026, 11, 8, 0, 1))).toBe('2026-12-08');
  });
});
