import { describe, expect, it } from 'vitest';
import { getEasterSunday, getFrenchPublicHolidayName } from '../src/engine/time/holidays';
import {
  addCalendarDays,
  formatParisDateISO,
  formatParisTime,
  getParisDayBounds,
  getParisWeekday,
  isValidCalendarDate,
  parisDateTimeToUnix,
} from '../src/engine/time/paris';

describe('French holidays & Easter', () => {
  it('computes exact Gregorian Easter Sunday for 2026, 2027, 2028', () => {
    expect(getEasterSunday(2026)).toBe('2026-04-05');
    expect(getEasterSunday(2027)).toBe('2027-03-28');
    expect(getEasterSunday(2028)).toBe('2028-04-16');
  });

  it('recognizes fixed and mobile French public holidays', () => {
    expect(getFrenchPublicHolidayName('2026-12-25')).toBe('Jour de Noël');
    expect(getFrenchPublicHolidayName('2027-01-01')).toBe("Jour de l'An");
    expect(getFrenchPublicHolidayName('2027-03-29')).toBe('Lundi de Pâques');
    expect(getFrenchPublicHolidayName('2026-12-14')).toBeNull();
  });
});

describe('Europe/Paris <-> UTC conversion (host-timezone independent)', () => {
  it('converts winter CET (UTC+1) accurately', () => {
    const ts = parisDateTimeToUnix('2026-12-14', '08:30');
    expect(ts).toBe(Date.UTC(2026, 11, 14, 7, 30, 0) / 1000);
    expect(formatParisTime(ts)).toBe('08:30');
    expect(formatParisDateISO(ts)).toBe('2026-12-14');
    expect(getParisWeekday('2026-12-14')).toBe(1); // Monday
  });

  it('handles spring-forward DST on Sunday 28 March 2027 (23h day)', () => {
    const bounds = getParisDayBounds('2027-03-28');
    expect(bounds.durationMin).toBe(23 * 60);
    // 00:30 CET = 23:30 UTC previous day
    expect(parisDateTimeToUnix('2027-03-28', '00:30')).toBe(Date.UTC(2027, 2, 27, 23, 30, 0) / 1000);
    // 10:00 CEST = 08:00 UTC
    const morning = parisDateTimeToUnix('2027-03-28', '10:00');
    expect(morning).toBe(Date.UTC(2027, 2, 28, 8, 0, 0) / 1000);
    expect(formatParisTime(morning)).toBe('10:00');
    expect(getParisWeekday('2027-03-28')).toBe(0); // Sunday
    // Nonexistent DST spring-forward gap must throw explicitly
    expect(() => parisDateTimeToUnix('2027-03-28', '02:30')).toThrow(RangeError);
  });

  it('validates Gregorian calendar dates strictly', () => {
    expect(isValidCalendarDate('2026-12-14')).toBe(true);
    expect(isValidCalendarDate('2027-02-28')).toBe(true);
    expect(isValidCalendarDate('2027-02-29')).toBe(false);
    expect(isValidCalendarDate('2027-02-99')).toBe(false);
    expect(isValidCalendarDate('2027-13-01')).toBe(false);
    expect(isValidCalendarDate('not-a-date')).toBe(false);
  });

  it('handles fall-back DST on Sunday 25 October 2026 (25h day)', () => {
    const bounds = getParisDayBounds('2026-10-25');
    expect(bounds.durationMin).toBe(25 * 60);
    expect(addCalendarDays('2027-02-28', 1)).toBe('2027-03-01');
  });
});
