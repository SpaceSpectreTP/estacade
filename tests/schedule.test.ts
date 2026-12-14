import { describe, expect, it } from 'vitest';
import { ROSCOFF_BATZ_CONFIG } from '../src/config/roscoff-batz';
import { resolveDaySchedule } from '../src/engine/schedule/winter';

describe('Roscoff-Batz 4-season timetables (verified winter + 2026 reference seasons)', () => {
  it('returns 8 active departures each way on Monday 2026-12-14 (verified winter)', () => {
    const out = resolveDaySchedule('2026-12-14', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    const ret = resolveDaySchedule('2026-12-14', 'batz-to-roscoff', ROSCOFF_BATZ_CONFIG);
    expect(out.hasSchedule).toBe(true);
    expect(out.inVerifiedPeriod).toBe(true);
    expect(out.isReferenceSchedule).toBe(false);
    expect(out.departures.filter((d) => !d.cancelled)).toHaveLength(8);
    expect(ret.departures.filter((d) => !d.cancelled)).toHaveLength(8);
  });

  it('cancels 08:30 (Roscoff) and 07:45 (Batz) on Sunday 2026-12-20 in winter', () => {
    const out = resolveDaySchedule('2026-12-20', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    const ret = resolveDaySchedule('2026-12-20', 'batz-to-roscoff', ROSCOFF_BATZ_CONFIG);
    expect(out.departures.filter((d) => !d.cancelled)).toHaveLength(7);
    expect(out.departures[0]).toMatchObject({ time: '08:30', cancelled: true });
    expect(ret.departures.filter((d) => !d.cancelled)).toHaveLength(7);
    expect(ret.departures[0]).toMatchObject({ time: '07:45', cancelled: true });
  });

  it('cancels first sailings on Christmas 2026-12-25 and Easter weekend 2027-03-28/29', () => {
    for (const date of ['2026-12-25', '2027-01-01', '2027-03-28', '2027-03-29']) {
      const out = resolveDaySchedule(date, 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
      const ret = resolveDaySchedule(date, 'batz-to-roscoff', ROSCOFF_BATZ_CONFIG);
      expect(out.inVerifiedPeriod).toBe(true);
      expect(out.departures.filter((d) => !d.cancelled)).toHaveLength(7);
      expect(ret.departures.filter((d) => !d.cancelled)).toHaveLength(7);
      expect(out.departures[0]?.cancelled).toBe(true);
      expect(ret.departures[0]?.cancelled).toBe(true);
    }
    const easterMon = resolveDaySchedule('2027-03-29', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(easterMon.holidayName).toBe('Lundi de Pâques');
    expect(easterMon.departures[0]?.cancelReason).toContain('Lundi de Pâques');
  });

  it('serves honest indicative 2026-reference schedules for spring, summer, and autumn 2027', () => {
    const springSun = resolveDaySchedule('2027-04-11', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(springSun.hasSchedule).toBe(true);
    expect(springSun.inVerifiedPeriod).toBe(false);
    expect(springSun.isReferenceSchedule).toBe(true);
    expect(springSun.departures).toHaveLength(10);
    // No Sunday 08:30 cancellation outside winter
    expect(springSun.departures[0]?.cancelled).toBe(false);

    const summer = resolveDaySchedule('2027-07-20', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(summer.hasSchedule).toBe(true);
    expect(summer.isReferenceSchedule).toBe(true);
    expect(summer.departures).toHaveLength(25);

    const autumnOut = resolveDaySchedule('2027-09-15', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(autumnOut.hasSchedule).toBe(true);
    expect(autumnOut.isReferenceSchedule).toBe(true);
    expect(autumnOut.departures).toHaveLength(11);
    expect(autumnOut.departures.map((d) => d.time)).toContain('11:45');
    expect(autumnOut.departures.map((d) => d.time)).toContain('17:20');

    const autumnRet = resolveDaySchedule('2027-09-15', 'batz-to-roscoff', ROSCOFF_BATZ_CONFIG);
    expect(autumnRet.hasSchedule).toBe(true);
    expect(autumnRet.departures).toHaveLength(11);
    expect(autumnRet.departures.map((d) => d.time)).toContain('11:20');
    expect(autumnRet.departures.map((d) => d.time)).toContain('17:45');
  });

  it('returns empty schedule cleanly outside configured range and on invalid calendar dates', () => {
    const out2028 = resolveDaySchedule('2028-04-01', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(out2028.hasSchedule).toBe(false);
    expect(out2028.inVerifiedPeriod).toBe(false);
    expect(out2028.departures).toHaveLength(0);

    const badDate = resolveDaySchedule('2027-02-99', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(badDate.hasSchedule).toBe(false);
    expect(badDate.departures).toHaveLength(0);
  });
});
