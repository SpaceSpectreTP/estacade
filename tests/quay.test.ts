import { describe, expect, it } from 'vitest';
import { ROSCOFF_BATZ_CONFIG } from '../src/config/roscoff-batz';
import {
  buildDayRibbon,
  buildFeedbackMessage,
  classifyDeltaFromHw,
  evaluateDay,
  evaluateQuayAtTimestamp,
  findActiveOrNextCrossing,
  findNextCrossing,
  formatDeltaFromHw,
  formatSurgeCm,
  getNoEstacadeAdvice,
  getTomorrowFirstCrossing,
} from '../src/engine/quay/evaluate';
import { classifyHeightProbit, normalCdf, normalInvCdf, projectSurge } from '../src/engine/quay/probit';
import { getWindowExtrema } from '../src/engine/tide/window';
import { addCalendarDays, parisDateTimeToUnix } from '../src/engine/time/paris';
import type { LiveSurgeObservation, QuayRuleHeightProbit } from '../src/engine/types';

const PROBIT_RULE = ROSCOFF_BATZ_CONFIG.rule as QuayRuleHeightProbit;

describe('v2 height-probit quay model & invariants', () => {
  it('computes accurate normal CDF / inverse CDF round-trip', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.6448536)).toBeCloseTo(0.95, 5);
    expect(normalCdf(-1.2815516)).toBeCloseTo(0.1, 5);
    for (const p of [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99]) {
      expect(normalCdf(normalInvCdf(p))).toBeCloseTo(p, 5);
    }
  });

  it('enforces asymmetric Bayesian height thresholds and narrows uncertainty band with live SHOM surge', () => {
    const astroRes = classifyHeightProbit(5.2, PROBIT_RULE.sigmaAstroMeters, PROBIT_RULE);
    const liveRes = classifyHeightProbit(5.2, 0.03, PROBIT_RULE);

    expect(astroRes.status).toBe('limite');
    expect(liveRes.status).toBe('limite');
    expect(astroRes.probVieuxPort).toBeCloseTo(0.5, 5);

    // Live gauge shrinks the uncertain height band compared to pure astro
    const astroBandWidth = astroRes.bandHighMeters - astroRes.bandLowMeters;
    const liveBandWidth = liveRes.bandHighMeters - liveRes.bandLowMeters;
    expect(liveBandWidth).toBeLessThan(astroBandWidth);

    // Asymmetric loss: Vieux Port bar is further above 5.20m than Estacade bar is below 5.20m
    expect(liveRes.bandHighMeters - 5.2).toBeGreaterThan(5.2 - liveRes.bandLowMeters);
    expect(classifyHeightProbit(5.75, 0.03, PROBIT_RULE).status).toBe('vieux-port');
    expect(classifyHeightProbit(4.65, 0.03, PROBIT_RULE).status).toBe('estacade');
  });

  it('projects live SHOM surge smoothly (C0 continuous across horizon bounds, zero jump)', () => {
    const obsTs = parisDateTimeToUnix('2026-12-14', '10:00');
    const surge: LiveSurgeObservation = {
      stationId: 54,
      observedAtTs: obsTs,
      observedHeightMeters: 7.45,
      astroHeightMeters: 7.05,
      surgeMeters: 0.4,
      sampleCount: 5,
    };

    const atNow = projectSurge(surge, obsTs, PROBIT_RULE);
    expect(atNow.isLiveApplied).toBe(true);
    expect(atNow.appliedSurgeMeters).toBeCloseTo(0.4, 3);
    expect(atNow.sigmaPrevMeters).toBeCloseTo(PROBIT_RULE.sigmaSensorMeters, 3);

    const at3h = projectSurge(surge, obsTs + 3 * 3600, PROBIT_RULE);
    expect(at3h.appliedSurgeMeters).toBeLessThan(atNow.appliedSurgeMeters);
    expect(at3h.appliedSurgeMeters).toBeGreaterThan(0.25);
    expect(at3h.sigmaPrevMeters).toBeGreaterThan(atNow.sigmaPrevMeters);
    expect(at3h.sigmaPrevMeters).toBeLessThan(PROBIT_RULE.sigmaAstroMeters);

    // Verify smooth C0 continuity minute-by-minute across both -45m and +12h horizon boundaries
    let prevH = projectSurge(surge, obsTs - 60 * 60, PROBIT_RULE).appliedSurgeMeters;
    let prevSig = projectSurge(surge, obsTs - 60 * 60, PROBIT_RULE).sigmaPrevMeters;
    for (let m = -59; m <= 13 * 60; m++) {
      const cur = projectSurge(surge, obsTs + m * 60, PROBIT_RULE);
      expect(Math.abs(cur.appliedSurgeMeters - prevH)).toBeLessThan(0.03);
      expect(Math.abs(cur.sigmaPrevMeters - prevSig)).toBeLessThan(0.015);
      prevH = cur.appliedSurgeMeters;
      prevSig = cur.sigmaPrevMeters;
    }

    const farFuture = projectSurge(surge, obsTs + 15 * 3600, PROBIT_RULE);
    expect(farFuture.isLiveApplied).toBe(false);
    expect(farFuture.appliedSurgeMeters).toBe(0);
    expect(farFuture.sigmaPrevMeters).toBe(PROBIT_RULE.sigmaAstroMeters);
  });

  it('keeps legacy ±3h rule helper working for comparison', () => {
    const legacy = { kind: 'hw-window' as const, beforeMin: 180, afterMin: 180, uncertaintyMin: 20 };
    expect(classifyDeltaFromHw(0, legacy)).toBe('vieux-port');
    expect(classifyDeltaFromHw(160, legacy)).toBe('vieux-port');
    expect(classifyDeltaFromHw(180, legacy)).toBe('limite');
    expect(classifyDeltaFromHw(201, legacy)).toBe('estacade');
  });

  it('evaluates Roscoff->Batz and Batz->Roscoff with live surge and turnaround pairing safety', () => {
    const outDay = evaluateDay('2026-12-14', 'roscoff-to-batz');
    const retDay = evaluateDay('2026-12-14', 'batz-to-roscoff');

    const cOut = outDay.crossings[0]!;
    expect(cOut.roscoffEvalTs).toBe(cOut.departure.ts);
    expect(cOut.leaveOldPortByTs).not.toBeNull();
    // On 2026-12-14, PM is ~08:48 (~8.4 m), so 08:30 is squarely Vieux Port (extraWalk = 0 -> leave by 08:25)
    expect(cOut.status).toBe('vieux-port');
    expect(cOut.leaveOldPortByLabel).toBe('08:25');

    // At 15:30 on 2026-12-14, BM is ~15:17 (~1.5 m) -> squarely Estacade (+10 min walk -> leave by 15:15)
    const cEstacade = outDay.crossings.find((c) => c.departure.timeLabel === '15:30')!;
    expect(cEstacade.status).toBe('estacade');
    expect(cEstacade.extraWalkMin).toBe(10);
    expect(cEstacade.leaveOldPortByLabel).toBe('15:15');

    // Batz -> Roscoff
    const cRet = retDay.crossings[0]!;
    expect(cRet.roscoffEvalTs).toBe(cRet.arrival.ts);
    expect(cRet.arrival.ts - cRet.departure.ts).toBe(15 * 60);
    expect(cRet.leaveOldPortByTs).toBeNull();
    expect(cRet.vieuxPortArrivalMinLabel).toBe('08:00');
    expect(cRet.vieuxPortArrivalMaxLabel).toBe('08:00');

    const cRetEst = retDay.crossings.find((c) => c.departure.timeLabel === '16:00')!;
    expect(cRetEst.status).toBe('estacade');
    expect(cRetEst.vieuxPortArrivalMinLabel).toBe('16:25');
    expect(cRetEst.vieuxPortArrivalMaxLabel).toBe('16:25');

    // Tide curve matches crossings canonically
    expect(outDay.tideCurve.length).toBeGreaterThanOrEqual(90);
    for (const c of [...outDay.crossings, ...retDay.crossings]) {
      expect(c.roscoffEvalTs - c.nearestHwTs).toBe(c.deltaFromHwMin * 60);
    }

    // Applying a strong positive live surge shifts effective water height upwards
    const obsTs = parisDateTimeToUnix('2026-12-14', '11:00');
    const bigSurge: LiveSurgeObservation = {
      stationId: 54,
      observedAtTs: obsTs,
      observedHeightMeters: 7.2,
      astroHeightMeters: 6.7,
      surgeMeters: 0.5,
      sampleCount: 5,
    };
    const boostedDay = evaluateDay('2026-12-14', 'roscoff-to-batz', ROSCOFF_BATZ_CONFIG, undefined, bigSurge);
    expect(boostedDay.liveSurgeApplied).toBe(true);
    const boosted1130 = boostedDay.crossings.find((c) => c.departure.timeLabel === '11:30')!;
    const astro1130 = outDay.crossings.find((c) => c.departure.timeLabel === '11:30')!;
    expect(boosted1130.waterHeightMeters).toBeGreaterThan(astro1130.waterHeightMeters + 0.4);
  });

  it('computes comparative no-estacade advice, tomorrow preview, and spring-tide warning at coef >= 100', () => {
    const outDay = evaluateDay('2026-12-14', 'roscoff-to-batz');
    const now1505 = parisDateTimeToUnix('2026-12-14', '15:05');
    const nextOut = findNextCrossing(outDay.crossings, now1505);
    const adviceOut = getNoEstacadeAdvice(outDay.crossings, nextOut, now1505);
    expect(adviceOut.kind).toBe('later-vieux-port');
    expect(adviceOut.crossing?.departure.timeLabel).toBe('18:30');

    const tomorrow = getTomorrowFirstCrossing('2026-12-14', 'roscoff-to-batz');
    expect(tomorrow?.date).toBe('2026-12-15');
    expect(tomorrow?.crossing.departure.timeLabel).toBe('08:30');
    expect(tomorrow?.crossing.status).toBe('vieux-port');

    // Reference schedule date (April 10, 2027) still provides crossings + tidal windows + honest flag
    const aprilDay = evaluateDay('2027-04-10', 'roscoff-to-batz');
    expect(aprilDay.inVerifiedPeriod).toBe(true);
    expect(aprilDay.isReferenceSchedule).toBe(true);
    expect(aprilDay.crossings.length).toBe(10);
    expect(aprilDay.vieuxPortWindows.length).toBeGreaterThanOrEqual(1);

    // Out-of-range year 2028 still computes tidal windows cleanly with empty crossings
    const farDay = evaluateDay('2028-04-10', 'roscoff-to-batz');
    expect(farDay.inVerifiedPeriod).toBe(false);
    expect(farDay.crossings).toHaveLength(0);
    expect(farDay.vieuxPortWindows.length).toBeGreaterThanOrEqual(1);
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

  it('property invariant: minute-by-minute never jumps Vieux Port <-> Estacade without Limite (astro & live surge)', () => {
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

    // Verify with an extreme +0.65m storm surge across 10 days incl. DST day 2027-03-28
    const stormSurge: LiveSurgeObservation = {
      stationId: 54,
      observedAtTs: parisDateTimeToUnix('2027-03-28', '08:00'),
      observedHeightMeters: 6.5,
      astroHeightMeters: 5.85,
      surgeMeters: 0.65,
      sampleCount: 5,
    };
    for (let d = 0; d < 10; d++) {
      const dateStr = addCalendarDays('2027-03-22', d);
      const { segments, durationMin } = buildDayRibbon(
        dateStr,
        ROSCOFF_BATZ_CONFIG,
        undefined,
        stormSurge,
      );
      expect(segments[0]?.startMin).toBe(0);
      expect(segments[segments.length - 1]?.endMin).toBe(durationMin);
      for (let i = 1; i < segments.length; i++) {
        const a = segments[i - 1]!.status;
        const b = segments[i]!.status;
        expect(
          (a === 'vieux-port' && b === 'estacade') || (a === 'estacade' && b === 'vieux-port'),
        ).toBe(false);
      }
    }
  });

  it('formats delta, surge cm, and structured feedback payload cleanly', () => {
    expect(formatDeltaFromHw(-195)).toBe('PM − 3h15');
    expect(formatDeltaFromHw(42)).toBe('PM + 0h42');
    expect(formatSurgeCm(0.144)).toBe('+14 cm');
    expect(formatSurgeCm(-0.082)).toBe('−8 cm');
    expect(formatSurgeCm(0.002)).toBe('0 cm');

    const day = evaluateDay('2026-12-20', 'roscoff-to-batz');
    const nowMorning = parisDateTimeToUnix('2026-12-20', '08:00');
    const next = findNextCrossing(day.crossings, nowMorning);
    expect(next?.departure.timeLabel).toBe('10:00');

    const msg = buildFeedbackMessage(next!, 'estacade');
    expect(msg).toContain('2026-12-20');
    expect(msg).toContain('Roscoff → Île de Batz');
    expect(msg).toContain('Réel : Estacade');
    expect(msg).toContain('h = ');
  });

  it('keeps an in-transit Batz->Roscoff boat active until docking and rounds Vieux Port windows strictly inward', () => {
    const retDay = evaluateDay('2026-12-14', 'batz-to-roscoff');
    // At 10:35, the 10:30 boat from Batz is mid-crossing (arrives 10:45) -> must stay active!
    const at1035 = parisDateTimeToUnix('2026-12-14', '10:35');
    const resMid = findActiveOrNextCrossing(retDay.crossings, at1035, 'batz-to-roscoff');
    expect(resMid.inTransit).toBe(true);
    expect(resMid.crossing?.departure.timeLabel).toBe('10:30');

    // At 18:05, the last boat of the day (18:00) is mid-crossing -> must NOT jump to "last boat gone"
    const at1805 = parisDateTimeToUnix('2026-12-14', '18:05');
    const resLast = findActiveOrNextCrossing(retDay.crossings, at1805, 'batz-to-roscoff');
    expect(resLast.inTransit).toBe(true);
    expect(resLast.crossing?.departure.timeLabel).toBe('18:00');

    // After docking + 3 min margin (18:19), day is finished
    const at1819 = parisDateTimeToUnix('2026-12-14', '18:19');
    const resDone = findActiveOrNextCrossing(retDay.crossings, at1819, 'batz-to-roscoff');
    expect(resDone.inTransit).toBe(false);
    expect(resDone.crossing).toBeNull();

    // Roscoff -> Batz does NOT hold departed boats (you can no longer board)
    const outDay = evaluateDay('2026-12-14', 'roscoff-to-batz');
    const at1005 = parisDateTimeToUnix('2026-12-14', '10:05');
    const resOut = findActiveOrNextCrossing(outDay.crossings, at1005, 'roscoff-to-batz');
    expect(resOut.inTransit).toBe(false);
    expect(resOut.crossing?.departure.timeLabel).toBe('11:30');

    // Inward rounding invariant: every displayed Vieux Port window boundary is strictly 'vieux-port'
    for (const d of ['2026-12-14', '2026-12-18', '2026-12-24', '2027-03-28']) {
      const dayEval = evaluateDay(d, 'roscoff-to-batz');
      for (const w of dayEval.vieuxPortWindows) {
        const startEval = evaluateQuayAtTimestamp(parisDateTimeToUnix(d, w.startLabel));
        const endEval = evaluateQuayAtTimestamp(parisDateTimeToUnix(d, w.endLabel));
        expect(startEval.status, `${d} window start ${w.startLabel}`).toBe('vieux-port');
        expect(endEval.status, `${d} window end ${w.endLabel}`).toBe('vieux-port');
      }
    }

    // Tomorrow preview crossing into indicative 2027 reference season marks isReferenceSchedule
    const mar31Tomorrow = getTomorrowFirstCrossing('2027-03-31', 'roscoff-to-batz');
    expect(mar31Tomorrow?.date).toBe('2027-04-01');
    expect(mar31Tomorrow?.isReferenceSchedule).toBe(true);
  });
});
