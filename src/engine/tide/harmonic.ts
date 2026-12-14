import roscoffHarmonics from '../../config/roscoff-harmonics.json';
import type { TideExtremum } from '../types';

export interface HarmonicConstituent {
  name: string;
  doodson: readonly [number, number, number, number, number, number];
  shift: number;
  nodal: string;
  cos: number;
  sin: number;
}

export interface HarmonicModel {
  z0: number;
  coefficientModel: {
    intercept: number;
    hwAboveZ0Weight: number;
    rangeWeight: number;
  };
  constituents: readonly HarmonicConstituent[];
}

export const ROSCOFF_MODEL: HarmonicModel = {
  z0: roscoffHarmonics.z0,
  coefficientModel: roscoffHarmonics.coefficientModel,
  constituents: roscoffHarmonics.constituents as unknown as HarmonicConstituent[],
};

const J2000_UNIX = Date.UTC(2000, 0, 1, 12, 0, 0) / 1000;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function modPos(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/** Fundamental astronomical longitudes (degrees) at UTC Unix timestamp (seconds). */
export function astroDeg(tsSec: number): [number, number, number, number, number, number] {
  const d = (tsSec - J2000_UNIX) / 86400;
  const T = d / 36525;
  const T2 = T * T;
  const s = modPos(218.3164477 + 481267.88123421 * T - 0.0015786 * T2, 360);
  const h = modPos(280.4664567 + 36000.76982779 * T + 0.0003032 * T2, 360);
  const p = modPos(83.3532465 + 4069.0137287 * T - 0.01032 * T2, 360);
  const N = modPos(125.0445479 - 1934.1362891 * T + 0.0020754 * T2, 360);
  const p1 = modPos(282.93734098 + 1.7195269 * T + 0.00045962 * T2, 360);
  const utDeg = (modPos(tsSec, 86400) / 86400) * 360;
  const tau = modPos(utDeg + h - s, 360);
  return [tau, s, h, p, N, p1];
}

/** Schureman nodal factor f and phase correction u (degrees). */
export function nodalFu(group: string, Ndeg: number, pDeg: number): [number, number] {
  if (group === 'NONE') return [1, 0];
  const N = Ndeg * DEG2RAD;
  const p = pDeg * DEG2RAD;
  const cN = Math.cos(N);
  const sN = Math.sin(N);
  const c2N = Math.cos(2 * N);
  const s2N = Math.sin(2 * N);

  const fM2 = 1.0004 - 0.0373 * cN + 0.0002 * c2N;
  const uM2 = -2.14 * sN;
  const fK2 = 1.0241 + 0.2863 * cN + 0.0083 * c2N;
  const uK2 = -17.74 * sN + 0.68 * s2N;
  const fK1 = 1.006 + 0.115 * cN - 0.0088 * c2N;
  const uK1 = -8.86 * sN + 0.68 * s2N;
  const fO1 = 1.0089 + 0.1871 * cN - 0.0147 * c2N;
  const uO1 = 10.8 * sN - 1.34 * s2N;

  switch (group) {
    case 'M2':
      return [fM2, uM2];
    case 'K2':
      return [fK2, uK2];
    case 'MK':
      return [fM2 * fK2, uM2 + uK2];
    case 'L2': {
      const Ra =
        1 -
        0.2505 * Math.cos(2 * p) -
        0.1102 * Math.cos(2 * p - N) -
        0.0156 * Math.cos(2 * p - 2 * N) -
        0.037 * cN;
      const Rb =
        -0.2505 * Math.sin(2 * p) -
        0.1102 * Math.sin(2 * p - N) -
        0.0156 * Math.sin(2 * p - 2 * N) -
        0.037 * sN;
      return [fM2 * Math.hypot(Ra, Rb), uM2 - Math.atan2(Rb, Ra) * RAD2DEG];
    }
    case 'K1':
      return [fK1, uK1];
    case 'O1':
      return [fO1, uO1];
    case 'J1':
      return [1.0129 + 0.1676 * cN - 0.017 * c2N, -12.94 * sN + 1.34 * s2N];
    case 'OO1':
      return [1.1027 + 0.6504 * cN + 0.0317 * c2N, -36.68 * sN + 4.02 * s2N];
    case 'M3':
      return [fM2 ** 1.5, 1.5 * uM2];
    case 'MO3':
      return [fM2 * fO1, uM2 + uO1];
    case 'MK3':
      return [fM2 * fK1, uM2 + uK1];
    case 'M4':
      return [fM2 * fM2, 2 * uM2];
    case 'M6':
      return [fM2 * fM2 * fM2, 3 * uM2];
    case 'M8':
      return [fM2 ** 4, 4 * uM2];
    case 'MF':
      return [1.0429 + 0.4135 * cN - 0.004 * c2N, -23.74 * sN + 2.68 * s2N];
    case 'MM':
      return [1 - 0.13 * cN + 0.0013 * c2N, 0];
    default:
      throw new Error(`Unknown nodal group: ${group}`);
  }
}

/** Predict astronomical water height in meters above Zéro Hydrographique at UTC Unix tsSec. */
export function predictHeight(tsSec: number, model: HarmonicModel = ROSCOFF_MODEL): number {
  const [tau, s, h, p, N, p1] = astroDeg(tsSec);
  let height = model.z0;
  for (const c of model.constituents) {
    const [a, b, ch, d, e, fp1] = c.doodson;
    const V = a * tau + b * s + ch * h + d * p - e * N + fp1 * p1 + c.shift;
    const [nf, nu] = nodalFu(c.nodal, N, p);
    const ang = (V + nu) * DEG2RAD;
    height += nf * (c.cos * Math.cos(ang) + c.sin * Math.sin(ang));
  }
  return height;
}

/**
 * Find all local High Water (PM) and Low Water (BM) extrema within [startTs, endTs]
 * using 5-minute sampling followed by parabolic refinement (~1-second accuracy).
 */
export function findExtrema(
  startTs: number,
  endTs: number,
  model: HarmonicModel = ROSCOFF_MODEL,
  stepSec = 300,
): TideExtremum[] {
  const padStart = startTs - stepSec;
  const padEnd = endTs + stepSec;
  const count = Math.ceil((padEnd - padStart) / stepSec) + 1;
  const ts = new Float64Array(count);
  const hs = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const t = padStart + i * stepSec;
    ts[i] = t;
    hs[i] = predictHeight(t, model);
  }

  const out: TideExtremum[] = [];
  for (let i = 1; i < count - 1; i++) {
    const y0 = hs[i - 1]!;
    const y1 = hs[i]!;
    const y2 = hs[i + 1]!;
    const isHw = y1 > y0 && y1 >= y2;
    const isLw = y1 < y0 && y1 <= y2;
    if (!isHw && !isLw) continue;

    const denom = y0 - 2 * y1 + y2;
    const offset = Math.abs(denom) > 1e-12 ? (0.5 * (y0 - y2)) / denom : 0;
    const tRef = ts[i]! + offset * stepSec;
    if (tRef < startTs || tRef > endTs) continue;
    const hRef = predictHeight(tRef, model);
    out.push({
      ts: tRef,
      height: hRef,
      type: isHw ? 'PM' : 'BM',
    });
  }
  return out;
}
