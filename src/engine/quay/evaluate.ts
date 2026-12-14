import { ROSCOFF_BATZ_CONFIG } from '../../config/roscoff-batz';
import { resolveDaySchedule } from '../schedule/winter';
import { predictHeight, ROSCOFF_MODEL, type HarmonicModel } from '../tide/harmonic';
import { findNearestHighWater, getWindowExtrema } from '../tide/window';
import {
  addCalendarDays,
  formatParisTime,
  getParisDayBounds,
  parisDateTimeToUnix,
} from '../time/paris';
import type {
  ConfidenceLevel,
  DaySummary,
  Direction,
  EvaluatedCrossing,
  LiveSurgeObservation,
  NoEstacadeAdvice,
  QuayId,
  QuayRuleHwWindow,
  QuayStatus,
  QuayWindowSummary,
  RibbonSegment,
  RouteConfig,
  TideCurvePoint,
} from '../types';
import { classifyHeightProbit, projectSurge } from './probit';

export function classifyDeltaFromHw(deltaMin: number, rule: QuayRuleHwWindow): QuayStatus {
  const innerBefore = -(rule.beforeMin - rule.uncertaintyMin);
  const innerAfter = rule.afterMin - rule.uncertaintyMin;
  const outerBefore = -(rule.beforeMin + rule.uncertaintyMin);
  const outerAfter = rule.afterMin + rule.uncertaintyMin;

  if (deltaMin >= innerBefore && deltaMin <= innerAfter) {
    return 'vieux-port';
  }
  if (deltaMin >= outerBefore && deltaMin <= outerAfter) {
    return 'limite';
  }
  return 'estacade';
}

export interface QuayEvalResult {
  status: QuayStatus;
  confidence: ConfidenceLevel;
  probVieuxPort: number;
  deltaFromHwMin: number;
  nearestHwTs: number;
  nearestHwHeight: number;
  nearestHwCoeff: number;
  waterHeightMeters: number;
  astroHeightMeters: number;
  appliedSurgeMeters: number;
  isLiveSurgeApplied: boolean;
  bandLowMeters: number;
  bandHighMeters: number;
}

export function evaluateQuayAtTimestamp(
  evalTs: number,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
  precomputedHws?: readonly { ts: number; height: number; coeff?: number }[],
  liveSurge: LiveSurgeObservation | null = null,
): QuayEvalResult {
  let hw: { ts: number; height: number; coeff?: number };
  if (precomputedHws && precomputedHws.length > 0) {
    let best = precomputedHws[0]!;
    let bestDist = Math.abs(best.ts - evalTs);
    for (let i = 1; i < precomputedHws.length; i++) {
      const candidate = precomputedHws[i]!;
      const dist = Math.abs(candidate.ts - evalTs);
      if (dist < bestDist) {
        best = candidate;
        bestDist = dist;
      }
    }
    hw = best;
  } else {
    hw = findNearestHighWater(evalTs, model);
  }

  // Round HW to the nearest whole minute so displayed HW time and deltaFromHwMin never disagree by 1 min
  const roundedHwTs = Math.round(hw.ts / 60) * 60;
  const deltaFromHwMin = Math.round((evalTs - roundedHwTs) / 60);
  const astroHeightMeters = predictHeight(evalTs, model);

  if (config.rule.kind === 'height-probit') {
    const proj = projectSurge(liveSurge, evalTs, config.rule);
    const waterHeightMeters = astroHeightMeters + proj.appliedSurgeMeters;
    const probit = classifyHeightProbit(waterHeightMeters, proj.sigmaPrevMeters, config.rule);
    const confidence: ConfidenceLevel = probit.status === 'limite' ? 'uncertain' : 'estimated';

    return {
      status: probit.status,
      confidence,
      probVieuxPort: probit.probVieuxPort,
      deltaFromHwMin,
      nearestHwTs: roundedHwTs,
      nearestHwHeight: hw.height,
      nearestHwCoeff: hw.coeff ?? 70,
      waterHeightMeters,
      astroHeightMeters,
      appliedSurgeMeters: proj.appliedSurgeMeters,
      isLiveSurgeApplied: proj.isLiveApplied,
      bandLowMeters: probit.bandLowMeters,
      bandHighMeters: probit.bandHighMeters,
    };
  }

  const status = classifyDeltaFromHw(deltaFromHwMin, config.rule);
  const confidence: ConfidenceLevel = status === 'limite' ? 'uncertain' : 'estimated';
  const probVieuxPort = status === 'vieux-port' ? 0.96 : status === 'estacade' ? 0.04 : 0.5;

  return {
    status,
    confidence,
    probVieuxPort,
    deltaFromHwMin,
    nearestHwTs: roundedHwTs,
    nearestHwHeight: hw.height,
    nearestHwCoeff: hw.coeff ?? 70,
    waterHeightMeters: astroHeightMeters,
    astroHeightMeters,
    appliedSurgeMeters: 0,
    isLiveSurgeApplied: false,
    bandLowMeters: 4.85,
    bandHighMeters: 5.65,
  };
}

/** Build contiguous 24h ribbon segments for the Roscoff quay state across an Europe/Paris calendar day. */
export function buildDayRibbon(
  dateStr: string,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
  liveSurge: LiveSurgeObservation | null = null,
): { segments: RibbonSegment[]; durationMin: number; startTs: number } {
  const { startTs, endTs, durationMin } = getParisDayBounds(dateStr);
  const extrema = getWindowExtrema(startTs - 8 * 3600, endTs + 8 * 3600, model);
  const hws = extrema.filter((e) => e.type === 'PM');

  const statusAtMinute = (minuteOffset: number): QuayStatus => {
    const t = startTs + minuteOffset * 60;
    return evaluateQuayAtTimestamp(t, config, model, hws, liveSurge).status;
  };

  const segments: RibbonSegment[] = [];
  let curStart = 0;
  let curStatus = statusAtMinute(0);
  for (let m = 1; m < durationMin; m++) {
    const st = statusAtMinute(m);
    if (st !== curStatus) {
      segments.push({ startMin: curStart, endMin: m, status: curStatus });
      curStart = m;
      curStatus = st;
    }
  }
  segments.push({ startMin: curStart, endMin: durationMin, status: curStatus });
  return { segments, durationMin, startTs };
}

/**
 * Sample canonical water height & quay status across operating hours (06:00–21:00 Paris wall time)
 * every 10 minutes so the SVG tide chart and sailing rows can never disagree.
 */
export function buildDayTideCurve(
  dateStr: string,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
  precomputedHws?: readonly { ts: number; height: number; coeff?: number }[],
  liveSurge: LiveSurgeObservation | null = null,
): TideCurvePoint[] {
  const { startTs, durationMin } = getParisDayBounds(dateStr);
  const viewStartTs = parisDateTimeToUnix(dateStr, '06:00');
  const viewEndTs = parisDateTimeToUnix(dateStr, '21:00');
  const viewStartMin = Math.round((viewStartTs - startTs) / 60);
  const viewEndMin = Math.min(durationMin, Math.round((viewEndTs - startTs) / 60));

  const points: TideCurvePoint[] = [];
  for (let m = viewStartMin; m <= viewEndMin; m += 10) {
    const ts = startTs + m * 60;
    const ev = evaluateQuayAtTimestamp(ts, config, model, precomputedHws, liveSurge);
    points.push({
      ts,
      minuteOfDay: m,
      astroHeight: ev.astroHeightMeters,
      effectiveHeight: ev.waterHeightMeters,
      status: ev.status,
      probVieuxPort: ev.probVieuxPort,
    });
  }
  return points;
}

/** Round inward (ceil on start, floor on end) to 5-minute marks so announced Vieux Port windows never promise an uncertain minute. */
function roundInwardWindowStart(tsSec: number): number {
  return Math.ceil(tsSec / 300) * 300;
}

function roundInwardWindowEnd(tsSec: number): number {
  return Math.floor(tsSec / 300) * 300;
}

/**
 * Extract plain-French Vieux Port windows clipped to operating hours (07:30–20:00 Paris wall time)
 * and rounded strictly inward so every minute inside the announced range is guaranteed 'vieux-port'.
 */
export function extractVieuxPortWindows(
  segments: RibbonSegment[],
  dayStartTs: number,
  durationMin: number,
  dateStr?: string,
): QuayWindowSummary[] {
  const serviceStartMin = dateStr
    ? Math.max(0, Math.round((parisDateTimeToUnix(dateStr, '07:30') - dayStartTs) / 60))
    : 450;
  const serviceEndMin = dateStr
    ? Math.min(durationMin, Math.round((parisDateTimeToUnix(dateStr, '20:00') - dayStartTs) / 60))
    : Math.min(durationMin, 1200);

  const out: QuayWindowSummary[] = [];
  for (const s of segments) {
    if (s.status !== 'vieux-port') continue;
    const clippedStartMin = Math.max(s.startMin, serviceStartMin);
    const clippedEndMin = Math.min(s.endMin, serviceEndMin);
    if (clippedEndMin - clippedStartMin < 15) continue;

    const startsBeforeService = s.startMin <= serviceStartMin;
    const endsAfterService = s.endMin >= serviceEndMin;

    const startTs = startsBeforeService
      ? dayStartTs + serviceStartMin * 60
      : roundInwardWindowStart(dayStartTs + clippedStartMin * 60);
    const endTs = endsAfterService
      ? dayStartTs + serviceEndMin * 60
      : roundInwardWindowEnd(dayStartTs + clippedEndMin * 60);

    if (endTs - startTs < 10 * 60) continue;

    out.push({
      status: 'vieux-port',
      startLabel: formatParisTime(startTs),
      endLabel: formatParisTime(endTs),
      startsBeforeService,
      endsAfterService,
    });
  }
  return out;
}

export function evaluateDay(
  dateStr: string,
  direction: Direction,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
  liveSurge: LiveSurgeObservation | null = null,
): DaySummary {
  const { startTs, endTs } = getParisDayBounds(dateStr);
  const schedule = resolveDaySchedule(dateStr, direction, config);
  const paddedExtrema = getWindowExtrema(startTs - 8 * 3600, endTs + 8 * 3600, model);
  const paddedHws = paddedExtrema.filter((e) => e.type === 'PM');

  const extrema = paddedExtrema
    .filter((e) => e.ts >= startTs && e.ts < endTs)
    .map((e) => {
      const roundedTs = Math.round(e.ts / 60) * 60;
      const proj =
        config.rule.kind === 'height-probit'
          ? projectSurge(liveSurge, roundedTs, config.rule)
          : { appliedSurgeMeters: 0 };
      return {
        ...e,
        ts: roundedTs,
        astroHeight: e.height,
        height: e.height + proj.appliedSurgeMeters,
      };
    });

  const coeffs = extrema.filter((e) => e.type === 'PM' && e.coeff !== undefined).map((e) => e.coeff!);
  const maxCoeff = coeffs.length > 0 ? Math.max(...coeffs) : null;
  const hasSpringTideWarning = maxCoeff !== null && maxCoeff >= config.springTideWarningCoeff;

  const { segments: ribbonSegments, durationMin: dayDurationMin } = buildDayRibbon(
    dateStr,
    config,
    model,
    liveSurge,
  );
  const vieuxPortWindows = extractVieuxPortWindows(ribbonSegments, startTs, dayDurationMin, dateStr);
  const tideCurve = buildDayTideCurve(dateStr, config, model, paddedHws, liveSurge);

  // Precompute active Roscoff -> Batz departures for the turnaround pairing safety check on Batz -> Roscoff
  const returnSchedule =
    direction === 'batz-to-roscoff' && config.rule.kind === 'height-probit'
      ? resolveDaySchedule(dateStr, 'roscoff-to-batz', config)
      : null;
  const activeRoscoffDepartures = returnSchedule
    ? returnSchedule.departures
        .filter((d) => !d.cancelled)
        .map((d) => {
          const ts = parisDateTimeToUnix(dateStr, d.time);
          return {
            ts,
            timeLabel: formatParisTime(ts),
            evalRes: evaluateQuayAtTimestamp(ts, config, model, paddedHws, liveSurge),
          };
        })
    : [];

  let anyLiveSurgeApplied = false;

  const crossings: EvaluatedCrossing[] = schedule.departures.map((dep) => {
    const depTs = parisDateTimeToUnix(dateStr, dep.time);
    const arrTs = depTs + config.crossingMin * 60;
    const roscoffEvalTs = direction === 'roscoff-to-batz' ? depTs : arrTs;
    const q = evaluateQuayAtTimestamp(roscoffEvalTs, config, model, paddedHws, liveSurge);
    if (q.isLiveSurgeApplied) anyLiveSurgeApplied = true;

    let finalStatus: QuayStatus = q.status;
    let finalConfidence: ConfidenceLevel = q.confidence;
    let turnaroundCoupledNote: string | null = null;

    // Verified on 400 official Batz->Roscoff sailings (0 error): when a boat arrives from Batz and
    // departs Roscoff <= 50 min later on a conflicting quay status, treat arrival prudently as 'limite'.
    if (
      direction === 'batz-to-roscoff' &&
      !dep.cancelled &&
      config.rule.kind === 'height-probit' &&
      finalStatus !== 'limite'
    ) {
      const maxGapSec = config.rule.turnaroundPairMaxGapMin * 60;
      const pairedNext = activeRoscoffDepartures.find(
        (r) => r.ts >= arrTs && r.ts - arrTs <= maxGapSec,
      );
      if (pairedNext && pairedNext.evalRes.status !== finalStatus) {
        finalStatus = 'limite';
        finalConfidence = 'uncertain';
        turnaroundCoupledNote = `Bascule possible entre votre arrivée et le départ suivant de Roscoff (${pairedNext.timeLabel}).`;
      }
    }

    const extraWalkMin =
      finalStatus === 'vieux-port'
        ? config.quays.vieuxPort.extraWalkMin
        : config.quays.estacade.extraWalkMin;

    const leaveOldPortByTs =
      direction === 'roscoff-to-batz'
        ? depTs - (extraWalkMin + config.boardMarginMin) * 60
        : null;

    let vieuxPortArrivalMinLabel: string | null = null;
    let vieuxPortArrivalMaxLabel: string | null = null;
    if (direction === 'batz-to-roscoff') {
      if (finalStatus === 'vieux-port') {
        vieuxPortArrivalMinLabel = formatParisTime(arrTs);
        vieuxPortArrivalMaxLabel = formatParisTime(arrTs);
      } else if (finalStatus === 'estacade') {
        const walkedTs = arrTs + config.quays.estacade.extraWalkMin * 60;
        vieuxPortArrivalMinLabel = formatParisTime(walkedTs);
        vieuxPortArrivalMaxLabel = formatParisTime(walkedTs);
      } else {
        vieuxPortArrivalMinLabel = formatParisTime(arrTs);
        vieuxPortArrivalMaxLabel = formatParisTime(
          arrTs + config.quays.estacade.extraWalkMin * 60,
        );
      }
    }

    return {
      id: `${dateStr}_${direction}_${dep.time}`,
      date: dateStr,
      direction,
      departure: {
        portName: direction === 'roscoff-to-batz' ? 'Roscoff' : 'Île de Batz',
        ts: depTs,
        timeLabel: formatParisTime(depTs),
        isVariableQuay: direction === 'roscoff-to-batz',
        quayStatus: direction === 'roscoff-to-batz' ? finalStatus : undefined,
        extraWalkMin: direction === 'roscoff-to-batz' ? extraWalkMin : undefined,
      },
      arrival: {
        portName: direction === 'roscoff-to-batz' ? 'Île de Batz' : 'Roscoff',
        ts: arrTs,
        timeLabel: formatParisTime(arrTs),
        isVariableQuay: direction === 'batz-to-roscoff',
        quayStatus: direction === 'batz-to-roscoff' ? finalStatus : undefined,
        extraWalkMin: direction === 'batz-to-roscoff' ? extraWalkMin : undefined,
      },
      roscoffEvalTs,
      status: finalStatus,
      confidence: finalConfidence,
      probVieuxPort: q.probVieuxPort,
      deltaFromHwMin: q.deltaFromHwMin,
      nearestHwTs: q.nearestHwTs,
      nearestHwTimeLabel: formatParisTime(q.nearestHwTs),
      nearestHwHeight: q.nearestHwHeight,
      nearestHwCoeff: q.nearestHwCoeff,
      waterHeightMeters: q.waterHeightMeters,
      astroHeightMeters: q.astroHeightMeters,
      appliedSurgeMeters: q.appliedSurgeMeters,
      isLiveSurgeApplied: q.isLiveSurgeApplied,
      turnaroundCoupledNote,
      leaveOldPortByTs,
      leaveOldPortByLabel: leaveOldPortByTs !== null ? formatParisTime(leaveOldPortByTs) : null,
      vieuxPortArrivalMinLabel,
      vieuxPortArrivalMaxLabel,
      extraWalkMin,
      cancelled: dep.cancelled,
      cancelReason: dep.cancelReason,
    };
  });

  // Compute representative threshold band for the SVG chart (uses live sigma if surge applies to this day)
  const refTs =
    liveSurge && liveSurge.observedAtTs >= startTs - 3600 && liveSurge.observedAtTs <= endTs + 3600
      ? liveSurge.observedAtTs + 30 * 60
      : startTs + 12 * 3600;
  const refEval = evaluateQuayAtTimestamp(refTs, config, model, paddedHws, liveSurge);
  if (refEval.isLiveSurgeApplied) anyLiveSurgeApplied = true;
  const thresholdBandMeters = {
    low: refEval.bandLowMeters,
    mid: config.rule.kind === 'height-probit' ? config.rule.thresholdMeters : 5.2,
    high: refEval.bandHighMeters,
  };

  return {
    date: dateStr,
    inVerifiedPeriod: schedule.hasSchedule,
    isReferenceSchedule: schedule.isReferenceSchedule,
    referenceScheduleNote: schedule.referenceScheduleNote,
    periodLabel: schedule.periodLabel,
    periodShortLabel: schedule.periodShortLabel,
    verifiedRange: schedule.verifiedRange,
    isSunday: schedule.isSunday,
    holidayName: schedule.holidayName,
    dayDurationMin,
    extrema,
    maxCoeff,
    hasSpringTideWarning,
    liveSurgeApplied: anyLiveSurgeApplied,
    thresholdBandMeters,
    tideCurve,
    ribbonSegments,
    vieuxPortWindows,
    crossings,
    exceptionNote: schedule.exceptionNote,
  };
}

/** Find the next active (non-cancelled) crossing at or after nowTsSec, or null if day is finished. */
export function findNextCrossing(
  crossings: EvaluatedCrossing[],
  nowTsSec: number,
): EvaluatedCrossing | null {
  for (const c of crossings) {
    if (!c.cancelled && c.departure.ts >= nowTsSec) {
      return c;
    }
  }
  return null;
}

/**
 * Find the crossing most relevant to a traveler right now:
 * - On Batz -> Roscoff, if a boat has departed and has not finished docking (+3 min margin),
 *   keep it active as `inTransit` so a passenger on board sees their Roscoff arrival quay.
 * - Otherwise return the next upcoming departure.
 */
export function findActiveOrNextCrossing(
  crossings: EvaluatedCrossing[],
  nowTsSec: number,
  direction: Direction,
): { crossing: EvaluatedCrossing | null; inTransit: boolean } {
  if (direction === 'batz-to-roscoff') {
    for (const c of crossings) {
      if (!c.cancelled && c.departure.ts <= nowTsSec && nowTsSec <= c.arrival.ts + 3 * 60) {
        return { crossing: c, inTransit: true };
      }
    }
  }
  return { crossing: findNextCrossing(crossings, nowTsSec), inTransit: false };
}

/**
 * Answer the #1 planning question: "Can I take another boat today to avoid the long estacade?"
 */
export function getNoEstacadeAdvice(
  crossings: EvaluatedCrossing[],
  referenceCrossing: EvaluatedCrossing | null,
  fromTsSec: number,
): NoEstacadeAdvice {
  if (referenceCrossing && referenceCrossing.status === 'vieux-port') {
    return { kind: 'already-vieux-port', crossing: referenceCrossing };
  }
  const upcoming = crossings.filter((c) => !c.cancelled && c.departure.ts >= fromTsSec);
  const laterVp = upcoming.find(
    (c) => c.status === 'vieux-port' && c.id !== referenceCrossing?.id,
  );
  if (laterVp) {
    return { kind: 'later-vieux-port', crossing: laterVp };
  }
  const laterLimite = upcoming.find(
    (c) => c.status === 'limite' && c.id !== referenceCrossing?.id,
  );
  if (laterLimite) {
    return { kind: 'only-uncertain', crossing: laterLimite };
  }
  return { kind: 'none-today', crossing: null };
}

/** Preview tomorrow's first active crossing (used in the evening when today's last boat has left). */
export function getTomorrowFirstCrossing(
  todayDateStr: string,
  direction: Direction,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
  liveSurge: LiveSurgeObservation | null = null,
): { date: string; crossing: EvaluatedCrossing; isReferenceSchedule: boolean } | null {
  const tomorrow = addCalendarDays(todayDateStr, 1);
  const day = evaluateDay(tomorrow, direction, config, model, liveSurge);
  if (!day.inVerifiedPeriod) return null;
  const first = day.crossings.find((c) => !c.cancelled) ?? null;
  return first
    ? { date: tomorrow, crossing: first, isReferenceSchedule: day.isReferenceSchedule }
    : null;
}

/** Format signed minutes from High Water as e.g. "PM − 2h15" or "PM + 0h42". */
export function formatDeltaFromHw(deltaMin: number): string {
  const rounded = Math.round(deltaMin);
  const sign = rounded < 0 ? '−' : '+';
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `PM ${sign} ${h}h${String(m).padStart(2, '0')}`;
}

/** Format a signed surge in centimeters for human display (e.g. "+14 cm", "−8 cm", "0 cm"). */
export function formatSurgeCm(surgeMeters: number): string {
  const cm = Math.round(surgeMeters * 100);
  if (cm === 0) return '0 cm';
  return cm > 0 ? `+${cm} cm` : `−${Math.abs(cm)} cm`;
}

/** Build a zero-backend structured field-calibration report for native share / clipboard. */
export function buildFeedbackMessage(crossing: EvaluatedCrossing, observedQuay: QuayId): string {
  const dirLabel =
    crossing.direction === 'roscoff-to-batz' ? 'Roscoff → Île de Batz' : 'Île de Batz → Roscoff';
  const predictedLabel =
    crossing.status === 'vieux-port'
      ? 'Vieux Port'
      : crossing.status === 'estacade'
        ? 'Longue jetée (estacade)'
        : 'Quai à vérifier';
  const observedLabel = observedQuay === 'vieux-port' ? 'Vieux Port' : 'Estacade';
  const heightFr = crossing.waterHeightMeters.toFixed(2).replace('.', ',');
  const surgePart = crossing.isLiveSurgeApplied
    ? ` (dont ${formatSurgeCm(crossing.appliedSurgeMeters)} SHOM)`
    : '';
  const timingNote =
    crossing.direction === 'batz-to-roscoff'
      ? `départ ${crossing.departure.timeLabel} · arrivée ~${crossing.arrival.timeLabel}`
      : `départ ${crossing.departure.timeLabel}`;

  return [
    `Estacade · Retour terrain`,
    `${crossing.date} · ${dirLabel} (${timingNote})`,
    `Prévu : ${predictedLabel} · Réel : ${observedLabel}`,
    `Marée Roscoff : ${formatDeltaFromHw(crossing.deltaFromHwMin)} · h = ${heightFr} m${surgePart} · coef. ≈ ${crossing.nearestHwCoeff}`,
  ].join('\n');
}
