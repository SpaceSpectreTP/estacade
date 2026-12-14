import type { LiveSurgeObservation, QuayRuleHeightProbit, QuayStatus } from '../types';

/** Max forward horizon (seconds) for applying a live gauge surge observation. */
export const MAX_SURGE_FORWARD_HORIZON_SEC = 12 * 3600;
/** Max backward window (seconds) before the latest gauge observation (for recently departed boats). */
export const MAX_SURGE_BACKWARD_HORIZON_SEC = 45 * 60;
/** Hard physical clamp on applied surge magnitude (m) to guard against malformed inputs. */
export const MAX_APPLIED_SURGE_METERS = 1.2;

/**
 * Standard normal CDF Φ(x), Abramowitz & Stegun 7.1.26 (max absolute error < 1.5e-7).
 */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = 1 - poly * Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
}

/**
 * Standard normal inverse CDF Φ⁻¹(p) via Beasley-Springer-Moro rational approximation
 * (sufficient to < 1e-6 for p in [0.001, 0.999]).
 */
export function normalInvCdf(p: number): number {
  const clamped = Math.max(1e-6, Math.min(1 - 1e-6, p));
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
      (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
    ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
  );
}

export interface ProjectedSurge {
  appliedSurgeMeters: number;
  sigmaPrevMeters: number;
  isLiveApplied: boolean;
}

/**
 * Project a live SHOM REFMAR 54 residual to a target timestamp using the Ornstein-Uhlenbeck
 * decay calibrated on 5 years (43,426 hourly obs) of Roscoff REFMAR data.
 */
export function projectSurge(
  liveSurge: LiveSurgeObservation | null | undefined,
  targetTs: number,
  rule: QuayRuleHeightProbit,
): ProjectedSurge {
  if (!liveSurge || !Number.isFinite(liveSurge.surgeMeters)) {
    return {
      appliedSurgeMeters: 0,
      sigmaPrevMeters: rule.sigmaAstroMeters,
      isLiveApplied: false,
    };
  }

  const dtSec = targetTs - liveSurge.observedAtTs;
  if (dtSec < -MAX_SURGE_BACKWARD_HORIZON_SEC || dtSec > MAX_SURGE_FORWARD_HORIZON_SEC) {
    return {
      appliedSurgeMeters: 0,
      sigmaPrevMeters: rule.sigmaAstroMeters,
      isLiveApplied: false,
    };
  }

  // Smooth C0 taper near horizon boundaries so h_real(t) and sigmaPrev(t) never jump discontinuously
  let horizonWeight = 1;
  const forwardTaperStart = MAX_SURGE_FORWARD_HORIZON_SEC - 3 * 3600; // 9h -> 12h
  const backwardTaperStart = -(MAX_SURGE_BACKWARD_HORIZON_SEC - 20 * 60); // -25m -> -45m
  if (dtSec > forwardTaperStart) {
    horizonWeight = (MAX_SURGE_FORWARD_HORIZON_SEC - dtSec) / (3 * 3600);
  } else if (dtSec < backwardTaperStart) {
    horizonWeight = (dtSec + MAX_SURGE_BACKWARD_HORIZON_SEC) / (20 * 60);
  }
  horizonWeight = Math.max(0, Math.min(1, horizonWeight));

  const absDtHours = Math.abs(dtSec) / 3600;
  const clampedRaw = Math.max(
    -MAX_APPLIED_SURGE_METERS,
    Math.min(MAX_APPLIED_SURGE_METERS, liveSurge.surgeMeters),
  );
  const decay = Math.exp(-absDtHours / rule.surgeDecayHours) * horizonWeight;
  const appliedSurgeMeters = clampedRaw * decay;

  const varGrow = 1 - Math.exp(-absDtHours / rule.sigmaGrowthHours);
  const ouSigma = Math.hypot(
    rule.sigmaSensorMeters,
    rule.sigmaAstroMeters * Math.sqrt(varGrow),
  );
  const blendedSigma = ouSigma * horizonWeight + rule.sigmaAstroMeters * (1 - horizonWeight);

  return {
    appliedSurgeMeters,
    sigmaPrevMeters: Math.min(rule.sigmaAstroMeters, blendedSigma),
    isLiveApplied: horizonWeight > 0,
  };
}

export interface HeightProbitResult {
  status: QuayStatus;
  probVieuxPort: number;
  bandLowMeters: number;
  bandHighMeters: number;
}

/**
 * Classify Roscoff quay access from effective water height above Chart Datum using
 * an asymmetric Bayesian probit rule calibrated on 799 official Vedettes sailings.
 */
export function classifyHeightProbit(
  effectiveHeightMeters: number,
  sigmaPrevMeters: number,
  rule: QuayRuleHeightProbit,
): HeightProbitResult {
  const sigmaTot = Math.hypot(rule.sigmaOperationalMeters, sigmaPrevMeters);
  const z = (effectiveHeightMeters - rule.thresholdMeters) / sigmaTot;
  const probVieuxPort = normalCdf(z);

  const zHigh = normalInvCdf(rule.vieuxPortMinProb);
  const zLow = normalInvCdf(rule.estacadeMaxProb);
  const bandHighMeters = rule.thresholdMeters + zHigh * sigmaTot;
  const bandLowMeters = rule.thresholdMeters + zLow * sigmaTot;

  let status: QuayStatus;
  if (probVieuxPort >= rule.vieuxPortMinProb) {
    status = 'vieux-port';
  } else if (probVieuxPort <= rule.estacadeMaxProb) {
    status = 'estacade';
  } else {
    status = 'limite';
  }

  return {
    status,
    probVieuxPort,
    bandLowMeters,
    bandHighMeters,
  };
}
