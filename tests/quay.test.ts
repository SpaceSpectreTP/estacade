import { describe, expect, it } from 'vitest';
import { ROSCOFF_BATZ_CONFIG } from '../src/config/roscoff-batz';
import {
  buildDayRibbon,
  buildFeedbackMessage,
  classifyDeltaFromHw,
  evaluateDay,
  evaluateQuayAtTimestamp,
  findNextCrossing,
} from '../src/engine/quay/evaluate';
import { getWindowExtrema } from '../src/engine/tide/window';
import { addCalendarDays, parisDateTimeToUnix } from '../src/engine/time/paris';

describe('quay classification rules & invariants', () => {
  it('enforces exact ±3h rule with ±20 min uncertainty bounds', () => {
    const rule = ROSCOFF_BATZ_CONFIG.rule;
    // Positive side (after HW)
    expect(classifyDeltaFromHw(0, rule)).toBe('vieux-port');
    expect(classifyDeltaFromHw(159, rule)).toBe('vieux-port'); // PM + 2h39
    expect(classifyDeltaFromHw(160, rule)).toBe('vieux-port'); // PM + 2h40
    expect(classifyDeltaFromHw(161, rule)).toBe('limite');
    expect(classifyDeltaFromHw(180, rule)).toBe('limite'); // PM + 3h00
    expect(classifyDeltaFromHw(200, rule)).toBe('limite'); // PM + 3h20
    expect(classifyDeltaFromHw(201, rule)).toBe('estacade'); // PM + 3h21

    // Negative side (before HW)
    expect(classifyDeltaFromHw(-159, rule)).toBe('vieux-port');
    expect(classifyDeltaFromHw(-161, rule)).toBe('limite');
    expect(classifyDeltaFromHw(-180, rule)).toBe('limite');
    expect(classifyDeltaFromHw(-201, rule)).toBe('estacade');
  });

  it('evaluates Roscoff->Batz at departure and Batz->Roscoff at arrival (+15 min)', () => {
    const outDay = evaluateDay('2026-12-14', 'roscoff-to-batz');
    const retDay = evaluateDay('2026-12-14', 'batz-to-roscoff');

    const cOut = outDay.crossings[0]!;
    expect(cOut.roscoffEvalTs).toBe(cOut.departure.ts);
    expect(cOut.leaveOldPortByTs).not.toBeNull();
    // On 2026-12-14, PM is ~08:48, so 08:30 is squarely Vieux Port (extraWalk = 0 -> leave by 08:25)
    expect(cOut.status).toBe('vieux-port');
    expect(cOut.leaveOldPortByLabel).toBe('08:25');

    // At 15:30 on 2026-12-14, BM is ~15:17 -> squarely Estacade (+10 min walk -> leave by 15:15)
    const cEstacade = outDay.crossings.find((c) => c.departure.timeLabel === '15:30')!;
    expect(cEstacade.status).toBe('estacade');
    expect(cEstacade.extraWalkMin).toBe(10);
    expect(cEstacade.leaveOldPortByLabel).toBe('15:15');

    const cRet = retDay.crossings[0]!;
    expect(cRet.roscoffEvalTs).toBe(cRet.arrival.ts);
    expect(cRet.arrival.ts - cRet.departure.ts).toBe(15 * 60);
    expect(cRet.leaveOldPortByTs).toBeNull();
  });

  it('handles midnight-straddling High Water cleanly (Dec 19 2026 PM ~00:48)', () => {
    const beforeMidnight = parisDateTimeToUnix('2026-12-18', '23:30');
    const afterMidnight = parisDateTimeToUnix('2026-12-19', '01:00');
    const q1 = evaluateQuayAtTimestamp(beforeMidnight);
    const q2 = evaluateQuayAtTimestamp(afterMidnight);
    expect(q1.status).toBe('vieux-port');
    expect(q2.status).toBe('vieux-port');
    expect(Math.abs(q1.nearestHwTs - q2.nearestHwTs)).toBeLessThan(10);
  });

  it('property invariant: minute-by-minute never jumps Vieux Port <-> Estacade without Limite', () => {
    // 1) Test continuous 30-day sweep using precomputed HWs across Dec 2026 - Jan 2027 + DST Mar 2027
    const windows = [
      { start: parisDateTimeToUnix('2026-12-14', '00:00'), days: 30 },
      { start: parisDateTimeToUnix('2027-03-27', '00:00'), days: 4 },
    ];
    for (const w of windows) {
      const end = w.start + w.days * 24 * 3600;
      const hws = getWindowExtrema(w.start - 10 * 3600, end + 10 * 3600).filter(
        (e) => e.type === 'PM',
      );
      const totalMins = w.days * 24 * 60;
      let prev = evaluateQuayAtTimestamp(w.start, ROSCOFF_BATZ_CONFIG, undefined, hws).status;
      for (let m = 1; m <= totalMins; m++) {
        const cur = evaluateQuayAtTimestamp(w.start + m * 60, ROSCOFF_BATZ_CONFIG, undefined, hws)
          .status;
        const illegalJump =
          (prev === 'vieux-port' && cur === 'estacade') ||
          (prev === 'estacade' && cur === 'vieux-port');
        expect(illegalJump, `Illegal jump ${prev} -> ${cur} at +${m} min`).toBe(false);
        prev = cur;
      }
    }

    // 2) Also verify production buildDayRibbon transitions across 10 days incl. DST day 2027-03-28
    for (let d = 0; d < 10; d++) {
      const dateStr = addCalendarDays('2027-03-22', d);
      const { segments, durationMin } = buildDayRibbon(dateStr);
      expect(segments[0]?.startMin).toBe(0);
      expect(segments[segments.length - 1]?.endMin).toBe(durationMin);
      for (let i = 1; i < segments.length; i++) {
        const a = segments[i - 1]!.status;
        const b = segments[i]!.status;
        expect((a === 'vieux-port' && b === 'estacade') || (a === 'estacade' && b === 'vieux-port')).toBe(
          false,
        );
      }
    }
  });

  it('finds next non-cancelled crossing and formats structured feedback payload', () => {
    const day = evaluateDay('2026-12-20', 'roscoff-to-batz'); // Sunday: 08:30 cancelled
    const nowMorning = parisDateTimeToUnix('2026-12-20', '08:00');
    const next = findNextCrossing(day.crossings, nowMorning);
    expect(next?.departure.timeLabel).toBe('10:00');

    const msg = buildFeedbackMessage(next!, 'estacade');
    expect(msg).toContain('2026-12-20');
    expect(msg).toContain('Roscoff → Île de Batz');
    expect(msg).toContain('Réel : Estacade');
    expect(msg).toContain('PM ');
    expect(msg).toContain('h = ');
    expect(msg).toContain('coef. ≈');
  });
});
