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
  NoEstacadeAdvice,
  QuayId,
  QuayRule,
  QuayStatus,
  QuayWindowSummary,
  RibbonSegment,
  RouteConfig,
} from '../types';

export function classifyDeltaFromHw(deltaMin: number, rule: QuayRule): QuayStatus {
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

export function evaluateQuayAtTimestamp(
  evalTs: number,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
  precomputedHws?: readonly { ts: number; height: number; coeff?: number }[],
): {
  status: QuayStatus;
  confidence: ConfidenceLevel;
  deltaFromHwMin: number;
  nearestHwTs: number;
  nearestHwHeight: number;
  nearestHwCoeff: number;
  waterHeightMeters: number;
} {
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
  const status = classifyDeltaFromHw(deltaFromHwMin, config.rule);
  const confidence: ConfidenceLevel = status === 'limite' ? 'uncertain' : 'estimated';
  const waterHeightMeters = predictHeight(evalTs, model);

  return {
    status,
    confidence,
    deltaFromHwMin,
    nearestHwTs: roundedHwTs,
    nearestHwHeight: hw.height,
    nearestHwCoeff: hw.coeff ?? 70,
    waterHeightMeters,
  };
}

/** Build contiguous 24h ribbon segments for the Roscoff quay state across an Europe/Paris calendar day. */
export function buildDayRibbon(
  dateStr: string,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
): { segments: RibbonSegment[]; durationMin: number; startTs: number } {
  const { startTs, endTs, durationMin } = getParisDayBounds(dateStr);
  const extrema = getWindowExtrema(startTs - 8 * 3600, endTs + 8 * 3600, model);
  const hws = extrema.filter((e) => e.type === 'PM');

  const statusAtMinute = (minuteOffset: number): QuayStatus => {
    const t = startTs + minuteOffset * 60;
    let nearest = hws[0]!;
    let bestDist = Math.abs(nearest.ts - t);
    for (let i = 1; i < hws.length; i++) {
      const dist = Math.abs(hws[i]!.ts - t);
      if (dist < bestDist) {
        nearest = hws[i]!;
        bestDist = dist;
      }
    }
    const roundedHwTs = Math.round(nearest.ts / 60) * 60;
    return classifyDeltaFromHw(Math.round((t - roundedHwTs) / 60), config.rule);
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

/** Round a UTC timestamp to the nearest 5-minute mark for human-friendly window labels (e.g. ~18h10). */
function formatApproxWindowTime(tsSec: number): string {
  const rounded = Math.round(tsSec / 300) * 300;
  return formatParisTime(rounded);
}

/** Extract plain-French Vieux Port windows across the day (nominal ±3h boundaries around HW). */
export function extractVieuxPortWindows(
  segments: RibbonSegment[],
  dayStartTs: number,
  durationMin: number,
): QuayWindowSummary[] {
  return segments
    .filter((s) => s.status === 'vieux-port' && s.endMin - s.startMin >= 15)
    .map((s) => ({
      status: 'vieux-port' as const,
      startLabel: s.startMin === 0 ? '00:00' : formatApproxWindowTime(dayStartTs + s.startMin * 60),
      endLabel:
        s.endMin >= durationMin
          ? '24:00'
          : formatApproxWindowTime(dayStartTs + s.endMin * 60),
    }));
}

export function evaluateDay(
  dateStr: string,
  direction: Direction,
  config: RouteConfig = ROSCOFF_BATZ_CONFIG,
  model: HarmonicModel = ROSCOFF_MODEL,
): DaySummary {
  const { startTs, endTs } = getParisDayBounds(dateStr);
  const schedule = resolveDaySchedule(dateStr, direction, config);
  const paddedExtrema = getWindowExtrema(startTs - 8 * 3600, endTs + 8 * 3600, model);
  const extrema = paddedExtrema
    .filter((e) => e.ts >= startTs && e.ts < endTs)
    .map((e) => ({ ...e, ts: Math.round(e.ts / 60) * 60 }));
  const paddedHws = paddedExtrema.filter((e) => e.type === 'PM');
  const coeffs = extrema.filter((e) => e.type === 'PM' && e.coeff !== undefined).map((e) => e.coeff!);
  const maxCoeff = coeffs.length > 0 ? Math.max(...coeffs) : null;
  const hasSpringTideWarning = maxCoeff !== null && maxCoeff >= config.springTideWarningCoeff;
  const { segments: ribbonSegments, durationMin: dayDurationMin } = buildDayRibbon(
    dateStr,
    config,
    model,
  );
  const vieuxPortWindows = extractVieuxPortWindows(ribbonSegments, startTs, dayDurationMin);

  const crossings: EvaluatedCrossing[] = schedule.departures.map((dep) => {
    const depTs = parisDateTimeToUnix(dateStr, dep.time);
    const arrTs = depTs + config.crossingMin * 60;
    const roscoffEvalTs = direction === 'roscoff-to-batz' ? depTs : arrTs;
    const q = evaluateQuayAtTimestamp(roscoffEvalTs, config, model, paddedHws);

    const extraWalkMin =
      q.status === 'vieux-port'
        ? config.quays.vieuxPort.extraWalkMin
        : config.quays.estacade.extraWalkMin;

    const leaveOldPortByTs =
      direction === 'roscoff-to-batz'
        ? depTs - (extraWalkMin + config.boardMarginMin) * 60
        : null;

    // For Batz -> Roscoff, compute real arrival time AT THE VIEUX PORT (including 10 min walk when estacade)
    let vieuxPortArrivalMinLabel: string | null = null;
    let vieuxPortArrivalMaxLabel: string | null = null;
    if (direction === 'batz-to-roscoff') {
      if (q.status === 'vieux-port') {
        vieuxPortArrivalMinLabel = formatParisTime(arrTs);
        vieuxPortArrivalMaxLabel = formatParisTime(arrTs);
      } else if (q.status === 'estacade') {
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
        quayStatus: direction === 'roscoff-to-batz' ? q.status : undefined,
        extraWalkMin: direction === 'roscoff-to-batz' ? extraWalkMin : undefined,
      },
      arrival: {
        portName: direction === 'roscoff-to-batz' ? 'Île de Batz' : 'Roscoff',
        ts: arrTs,
        timeLabel: formatParisTime(arrTs),
        isVariableQuay: direction === 'batz-to-roscoff',
        quayStatus: direction === 'batz-to-roscoff' ? q.status : undefined,
        extraWalkMin: direction === 'batz-to-roscoff' ? extraWalkMin : undefined,
      },
      roscoffEvalTs,
      status: q.status,
      confidence: q.confidence,
      deltaFromHwMin: q.deltaFromHwMin,
      nearestHwTs: q.nearestHwTs,
      nearestHwTimeLabel: formatParisTime(q.nearestHwTs),
      nearestHwHeight: q.nearestHwHeight,
      nearestHwCoeff: q.nearestHwCoeff,
      waterHeightMeters: q.waterHeightMeters,
      leaveOldPortByTs,
      leaveOldPortByLabel: leaveOldPortByTs !== null ? formatParisTime(leaveOldPortByTs) : null,
      vieuxPortArrivalMinLabel,
      vieuxPortArrivalMaxLabel,
      extraWalkMin,
      cancelled: dep.cancelled,
      cancelReason: dep.cancelReason,
    };
  });

  return {
    date: dateStr,
    inVerifiedPeriod: schedule.inVerifiedPeriod,
    periodLabel: schedule.periodLabel,
    verifiedRange: schedule.verifiedRange,
    isSunday: schedule.isSunday,
    holidayName: schedule.holidayName,
    dayDurationMin,
    extrema,
    maxCoeff,
    hasSpringTideWarning,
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
): { date: string; crossing: EvaluatedCrossing } | null {
  const tomorrow = addCalendarDays(todayDateStr, 1);
  const day = evaluateDay(tomorrow, direction, config, model);
  if (!day.inVerifiedPeriod) return null;
  const first = day.crossings.find((c) => !c.cancelled) ?? null;
  return first ? { date: tomorrow, crossing: first } : null;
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

/** Build a zero-backend structured field-calibration report for native share / clipboard. */
export function buildFeedbackMessage(crossing: EvaluatedCrossing, observedQuay: QuayId): string {
  const dirLabel =
    crossing.direction === 'roscoff-to-batz' ? 'Roscoff → Île de Batz' : 'Île de Batz → Roscoff';
  const predictedLabel =
    crossing.status === 'vieux-port'
      ? 'Vieux Port'
      : crossing.status === 'estacade'
        ? 'Longue jetée (estacade)'
        : 'Quai incertain';
  const observedLabel = observedQuay === 'vieux-port' ? 'Vieux Port' : 'Estacade';
  const heightFr = crossing.waterHeightMeters.toFixed(2).replace('.', ',');
  const timingNote =
    crossing.direction === 'batz-to-roscoff'
      ? `départ ${crossing.departure.timeLabel} · arrivée ~${crossing.arrival.timeLabel}`
      : `départ ${crossing.departure.timeLabel}`;

  return [
    `Estacade · Retour terrain`,
    `${crossing.date} · ${dirLabel} (${timingNote})`,
    `Prévu : ${predictedLabel} · Réel : ${observedLabel}`,
    `Marée Roscoff : ${formatDeltaFromHw(crossing.deltaFromHwMin)} · h = ${heightFr} m · coef. ≈ ${crossing.nearestHwCoeff}`,
  ].join('\n');
}
