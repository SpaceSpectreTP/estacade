import { describe, expect, it } from 'vitest';
import { ROSCOFF_BATZ_CONFIG } from '../src/config/roscoff-batz';
import { resolveDaySchedule } from '../src/engine/schedule/winter';

describe('Roscoff-Batz dated winter schedule (2026-10-15 -> 2027-03-31)', () => {
  it('returns 8 active departures each way on Monday 2026-12-14', () => {
    const out = resolveDaySchedule('2026-12-14', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    const ret = resolveDaySchedule('2026-12-14', 'batz-to-roscoff', ROSCOFF_BATZ_CONFIG);
    expect(out.inVerifiedPeriod).toBe(true);
    expect(out.departures.filter((d) => !d.cancelled)).toHaveLength(8);
    expect(ret.departures.filter((d) => !d.cancelled)).toHaveLength(8);
  });

  it('cancels 08:30 (Roscoff) and 07:45 (Batz) on Sunday 2026-12-20', () => {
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

  it('returns out-of-verified-period cleanly after 2027-03-31 and on invalid calendar dates', () => {
    const apr1 = resolveDaySchedule('2027-04-01', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(apr1.inVerifiedPeriod).toBe(false);
    expect(apr1.departures).toHaveLength(0);

    const badDate = resolveDaySchedule('2027-02-99', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG);
    expect(badDate.inVerifiedPeriod).toBe(false);
    expect(badDate.departures).toHaveLength(0);
  });
});
