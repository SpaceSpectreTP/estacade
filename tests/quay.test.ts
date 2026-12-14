import { describe, expect, it } from 'vitest';
import { ROSCOFF_BATZ_CONFIG } from '../src/config/roscoff-batz';
import {
  buildDayRibbon,
  buildFeedbackMessage,
  classifyDeltaFromHw,
  evaluateDay,
  evaluateQuayAtTimestamp,
  findNextCrossing,
  formatDeltaFromHw,
  getNoEstacadeAdvice,
  getTomorrowFirstCrossing,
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
    // Vieux Port arrival equals boat arrival when no estacade walk
    expect(cRet.vieuxPortArrivalMinLabel).toBe('08:00');
    expect(cRet.vieuxPortArrivalMaxLabel).toBe('08:00');

    // At 16:00 from Batz on Dec 14 -> arrival 16:15 Estacade -> Vieux Port arrival ~16:25!
    const cRetEst = retDay.crossings.find((c) => c.departure.timeLabel === '16:00')!;
    expect(cRetEst.status).toBe('estacade');
    expect(cRetEst.vieuxPortArrivalMinLabel).toBe('16:25');
    expect(cRetEst.vieuxPortArrivalMaxLabel).toBe('16:25');

    // At 18:00 from Batz on Dec 14 -> arrival 18:15 Limite -> range 18:15..18:25!
    const cRetLim = retDay.crossings.find((c) => c.departure.timeLabel === '18:00')!;
    expect(cRetLim.status).toBe('limite');
    expect(cRetLim.vieuxPortArrivalMinLabel).toBe('18:15');
    expect(cRetLim.vieuxPortArrivalMaxLabel).toBe('18:25');

    // Delta arithmetic consistency: displayed HW time and deltaFromHwMin never disagree by 1 min
    expect(cEstacade.nearestHwTimeLabel).toBe('21:08');
    expect(formatDeltaFromHw(cEstacade.deltaFromHwMin)).toBe('PM − 5h38');
    for (const c of [...outDay.crossings, ...retDay.crossings]) {
      expect(c.roscoffEvalTs - c.nearestHwTs).toBe(c.deltaFromHwMin * 60);
    }
  });

  it('computes comparative no-estacade advice, tomorrow preview, and out-of-period tide windows', () => {
    // Mon Dec 14 15:05 Roscoff -> Batz: next boat 15:30 Estacade, next Vieux Port is 18:30
    const outDay = evaluateDay('2026-12-14', 'roscoff-to-batz');
    const now1505 = parisDateTimeToUnix('2026-12-14', '15:05');
    const nextOut = findNextCrossing(outDay.crossings, now1505);
    const adviceOut = getNoEstacadeAdvice(outDay.crossings, nextOut, now1505);
    expect(adviceOut.kind).toBe('later-vieux-port');
    expect(adviceOut.crossing?.departure.timeLabel).toBe('18:30');

    // Mon Dec 14 15:35 Batz -> Roscoff: 16:00 & 17:00 Estacade, 18:00 Limite -> only-uncertain
    const retDay = evaluateDay('2026-12-14', 'batz-to-roscoff');
    const now1535 = parisDateTimeToUnix('2026-12-14', '15:35');
    const nextRet = findNextCrossing(retDay.crossings, now1535);
    const adviceRet = getNoEstacadeAdvice(retDay.crossings, nextRet, now1535);
    expect(adviceRet.kind).toBe('only-uncertain');
    expect(adviceRet.crossing?.departure.timeLabel).toBe('18:00');

    // Evening preview for tomorrow (Dec 15)
    const tomorrow = getTomorrowFirstCrossing('2026-12-14', 'roscoff-to-batz');
    expect(tomorrow?.date).toBe('2026-12-15');
    expect(tomorrow?.crossing.departure.timeLabel).toBe('08:30');
    expect(tomorrow?.crossing.status).toBe('vieux-port');

    // April 10, 2027 (outside verified schedule) still returns Vieux Port tidal windows!
    const aprilDay = evaluateDay('2027-04-10', 'roscoff-to-batz');
    expect(aprilDay.inVerifiedPeriod).toBe(false);
    expect(aprilDay.vieuxPortWindows.length).toBeGreaterThanOrEqual(1);
    expect(aprilDay.extrema.length).toBeGreaterThanOrEqual(3);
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
