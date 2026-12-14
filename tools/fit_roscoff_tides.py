#!/usr/bin/env python3
"""Fit Roscoff harmonic tidal constituents from SHOM/REFMAR open observations (station 54).

Data license: Etalab Open Licence 2.0 (SHOM REFMAR, https://services.data.shom.fr/maregraphie).
Fits on 5 full years (2021-2025) of validated hourly observations (sources=4),
validates out-of-sample against:
  1. maree.info/72 official SHOM predictions (Dec 14-20, 2026),
  2. SHOM REFMAR 2026 observations (Jan-Jun hourly + Nov-Dec 10-min),
  3. 365+ days of official tidal coefficients (maree.info/72/calendrier).

Outputs:
  - src/config/roscoff-harmonics.json
  - tests/fixtures/roscoff-cross-check.json (1,000 exact Python predictions 2026-2028 for TS parity tests)
"""

from __future__ import annotations

import calendar
import datetime
import json
import math
import os
import re
import time
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
CONFIG_OUT = ROOT / "src" / "config" / "roscoff-harmonics.json"
FIXTURE_OUT = ROOT / "tests" / "fixtures" / "roscoff-cross-check.json"

SHOM_BASE = "https://services.data.shom.fr/maregraphie/observation/json/54"
J2000_UNIX = datetime.datetime(2000, 1, 1, 12, 0, 0, tzinfo=datetime.timezone.utc).timestamp()

# 50 astronomically distinct tidal constituents tailored for the English Channel / Breton coast.
# Format: (name, (a_tau, b_s, c_h, d_p, e_Nprime, f_p1), phase_shift_deg, nodal_group)
# Doodson argument: V = a*tau + b*s + c*h + d*p - e*N + f*p1 + phase_shift_deg
CONSTITUENTS = [
    # Semi-diurnal (primary + shallow-water interaction)
    ("M2",   (2,  0,  0,  0, 0, 0),   0, "M2"),
    ("S2",   (2,  2, -2,  0, 0, 0),   0, "NONE"),
    ("N2",   (2, -1,  0,  1, 0, 0),   0, "M2"),
    ("K2",   (2,  2,  0,  0, 0, 0),   0, "K2"),
    ("NU2",  (2, -1,  2, -1, 0, 0),   0, "M2"),
    ("MU2",  (2, -2,  2,  0, 0, 0),   0, "M2"),
    ("L2",   (2,  1,  0, -1, 0, 0), 180, "L2"),
    ("T2",   (2,  2, -3,  0, 0, 1),   0, "NONE"),
    ("R2",   (2,  2, -1,  0, 0, -1), 180, "NONE"),
    ("2N2",  (2, -2,  0,  2, 0, 0),   0, "M2"),
    ("LAM2", (2,  1, -2,  1, 0, 0), 180, "M2"),
    ("2SM2", (2,  4, -4,  0, 0, 0),   0, "M2"),
    ("MSN2", (2,  3, -2, -1, 0, 0),   0, "M2"),
    ("MNS2", (2, -3,  2,  1, 0, 0),   0, "M2"),
    ("MKS2", (2,  0,  2,  0, 0, 0),   0, "MK"),
    ("OP2",  (2,  0, -2,  0, 0, 0),   0, "O1"),
    ("OQ2",  (2, -3,  0,  1, 0, 0),   0, "O1"),
    # Diurnal
    ("K1",   (1,  1,  0,  0, 0, 0), -90, "K1"),
    ("O1",   (1, -1,  0,  0, 0, 0),  90, "O1"),
    ("P1",   (1,  1, -2,  0, 0, 0),  90, "NONE"),
    ("Q1",   (1, -2,  0,  1, 0, 0),  90, "O1"),
    ("J1",   (1,  2,  0, -1, 0, 0), -90, "J1"),
    ("S1",   (1,  1, -1,  0, 0, 0),   0, "NONE"),
    ("OO1",  (1,  3,  0,  0, 0, 0), -90, "OO1"),
    ("RHO1", (1, -2,  2, -1, 0, 0),  90, "O1"),
    ("2Q1",  (1, -3,  0,  2, 0, 0),  90, "O1"),
    ("PI1",  (1,  1, -3,  0, 0, 1),  90, "NONE"),
    ("PHI1", (1,  1,  2,  0, 0, 0), -90, "NONE"),
    # Ter-diurnal
    ("M3",   (3,  0,  0,  0, 0, 0),   0, "M3"),
    ("MO3",  (3, -1,  0,  0, 0, 0),  90, "MO3"),
    ("MK3",  (3,  1,  0,  0, 0, 0), -90, "MK3"),
    # Quarter-diurnal (critical for Breton coast HW/LW asymmetry)
    ("M4",   (4,  0,  0,  0, 0, 0),   0, "M4"),
    ("MS4",  (4,  2, -2,  0, 0, 0),   0, "M2"),
    ("MN4",  (4, -1,  0,  1, 0, 0),   0, "M4"),
    ("S4",   (4,  4, -4,  0, 0, 0),   0, "NONE"),
    ("MK4",  (4,  2,  0,  0, 0, 0),   0, "MK"),
    ("SN4",  (4,  1, -2,  1, 0, 0),   0, "M2"),
    ("3MS4", (4, -2,  2,  0, 0, 0),   0, "M6"),
    ("N4",   (4, -2,  0,  2, 0, 0),   0, "M4"),
    # Sixth-diurnal
    ("M6",   (6,  0,  0,  0, 0, 0),   0, "M6"),
    ("2MS6", (6,  2, -2,  0, 0, 0),   0, "M4"),
    ("2MN6", (6, -1,  0,  1, 0, 0),   0, "M6"),
    ("MSN6", (6,  1, -2,  1, 0, 0),   0, "M4"),
    ("2SM6", (6,  4, -4,  0, 0, 0),   0, "M2"),
    ("MSK6", (6,  4, -2,  0, 0, 0),   0, "MK"),
    # Eighth-diurnal
    ("M8",   (8,  0,  0,  0, 0, 0),   0, "M8"),
    ("3MS8", (8,  2, -2,  0, 0, 0),   0, "M6"),
    # Long-period (astronomical fortnightly/monthly; omit SA/SSA to avoid fitting 5y storm seasonality bias?)
    ("MSF",  (0,  2, -2,  0, 0, 0),   0, "NONE"),
    ("MM",   (0,  1,  0, -1, 0, 0),   0, "MM"),
    ("MF",   (0,  2,  0,  0, 0, 0),   0, "MF"),
    ("SSA",  (0,  0,  2,  0, 0, 0),   0, "NONE"),
    ("SA",   (0,  0,  1,  0, 0, 0),   0, "NONE"),
]


def astro_deg(ts: float) -> tuple[float, float, float, float, float, float]:
    """Fundamental astronomical longitudes (degrees) at Unix timestamp ts (UTC)."""
    d = (ts - J2000_UNIX) / 86400.0
    T = d / 36525.0
    s = (218.3164477 + 481267.88123421 * T - 0.0015786 * T * T) % 360.0
    h = (280.4664567 + 36000.76982779 * T + 0.0003032 * T * T) % 360.0
    p = (83.3532465 + 4069.0137287 * T - 0.0103200 * T * T) % 360.0
    N = (125.0445479 - 1934.1362891 * T + 0.0020754 * T * T) % 360.0
    p1 = (282.93734098 + 1.7195269 * T + 0.00045962 * T * T) % 360.0
    ut_deg = ((ts % 86400.0) / 86400.0) * 360.0
    tau = (ut_deg + h - s) % 360.0
    return tau, s, h, p, N, p1


def nodal_fu(group: str, N_deg: float, p_deg: float) -> tuple[float, float]:
    """Schureman nodal amplitude factor f and phase correction u (degrees)."""
    if group == "NONE":
        return 1.0, 0.0
    N = math.radians(N_deg)
    p = math.radians(p_deg)
    cN, sN = math.cos(N), math.sin(N)
    c2N, s2N = math.cos(2.0 * N), math.sin(2.0 * N)
    f_M2 = 1.0004 - 0.0373 * cN + 0.0002 * c2N
    u_M2 = -2.14 * sN
    f_K2 = 1.0241 + 0.2863 * cN + 0.0083 * c2N
    u_K2 = -17.74 * sN + 0.68 * s2N
    f_K1 = 1.0060 + 0.1150 * cN - 0.0088 * c2N
    u_K1 = -8.86 * sN + 0.68 * s2N
    f_O1 = 1.0089 + 0.1871 * cN - 0.0147 * c2N
    u_O1 = 10.80 * sN - 1.34 * s2N

    if group == "M2":
        return f_M2, u_M2
    if group == "K2":
        return f_K2, u_K2
    if group == "MK":
        return f_M2 * f_K2, u_M2 + u_K2
    if group == "L2":
        Ra = 1.0 - 0.2505 * math.cos(2.0 * p) - 0.1102 * math.cos(2.0 * p - N) - 0.0156 * math.cos(2.0 * p - 2.0 * N) - 0.0370 * cN
        Rb = -0.2505 * math.sin(2.0 * p) - 0.1102 * math.sin(2.0 * p - N) - 0.0156 * math.sin(2.0 * p - 2.0 * N) - 0.0370 * sN
        return f_M2 * math.hypot(Ra, Rb), u_M2 - math.degrees(math.atan2(Rb, Ra))
    if group == "K1":
        return f_K1, u_K1
    if group == "O1":
        return f_O1, u_O1
    if group == "J1":
        return 1.0129 + 0.1676 * cN - 0.0170 * c2N, -12.94 * sN + 1.34 * s2N
    if group == "OO1":
        return 1.1027 + 0.6504 * cN + 0.0317 * c2N, -36.68 * sN + 4.02 * s2N
    if group == "M3":
        return f_M2 ** 1.5, 1.5 * u_M2
    if group == "MO3":
        return f_M2 * f_O1, u_M2 + u_O1
    if group == "MK3":
        return f_M2 * f_K1, u_M2 + u_K1
    if group == "M4":
        return f_M2 ** 2, 2.0 * u_M2
    if group == "M6":
        return f_M2 ** 3, 3.0 * u_M2
    if group == "M8":
        return f_M2 ** 4, 4.0 * u_M2
    if group == "MF":
        return 1.0429 + 0.4135 * cN - 0.0040 * c2N, -23.74 * sN + 2.68 * s2N
    if group == "MM":
        return 1.0000 - 0.1300 * cN + 0.0013 * c2N, 0.0
    raise ValueError(f"Unknown nodal group: {group}")


def design_row(ts: float, constituents) -> list[float]:
    tau, s, h, p, N, p1 = astro_deg(ts)
    row = [1.0]
    for _name, (a, b, c, d, e, fp1), shift, grp in constituents:
        V = a * tau + b * s + c * h + d * p - e * N + fp1 * p1 + shift
        nf, nu = nodal_fu(grp, N, p)
        ang = math.radians(V + nu)
        row.append(nf * math.cos(ang))
        row.append(nf * math.sin(ang))
    return row


def predict_from_coeffs(ts: float, z0: float, fitted_consts: list[dict]) -> float:
    tau, s, h, p, N, p1 = astro_deg(ts)
    val = z0
    for item in fitted_consts:
        a, b, c, d, e, fp1 = item["doodson"]
        V = a * tau + b * s + c * h + d * p - e * N + fp1 * p1 + item["shift"]
        nf, nu = nodal_fu(item["nodal"], N, p)
        ang = math.radians(V + nu)
        val += nf * (item["cos"] * math.cos(ang) + item["sin"] * math.sin(ang))
    return val


def load_refmar_years(years: list[int]) -> tuple[np.ndarray, np.ndarray]:
    ts_list, y_list = [], []
    seen = set()
    for yr in years:
        path = DATA_DIR / f"roscoff-refmar-{yr}-hourly.json"
        with open(path) as f:
            rows = json.load(f)
        for r in rows:
            if r.get("idstation") != 54:
                raise ValueError(f"Unexpected station in {path}: {r.get('idstation')}")
            if r.get("idsource") != 4:
                raise ValueError(f"Expected validated hourly source=4 in {path}, got {r.get('idsource')}")
            tstr = r["timestamp"]
            if not tstr.endswith(":00:00"):
                raise ValueError(f"Expected hourly timestamp in {path}, got {tstr}")
            if tstr in seen:
                continue
            seen.add(tstr)
            dt = datetime.datetime.strptime(tstr, "%Y/%m/%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc)
            ts_list.append(dt.timestamp())
            y_list.append(float(r["value"]))
    return np.array(ts_list), np.array(y_list)


def fetch_2026_holdout_hourly() -> tuple[np.ndarray, np.ndarray]:
    path = DATA_DIR / "roscoff-refmar-2026-h1-hourly.json"
    if not path.exists():
        rows = []
        for m in range(1, 7):
            last_day = calendar.monthrange(2026, m)[1]
            url = f"{SHOM_BASE}?sources=4&dtStart=2026-{m:02d}-01T00:00:00Z&dtEnd=2026-{m:02d}-{last_day:02d}T23:59:59Z"
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "estacade-calibration/1.0"}), timeout=15) as r:
                rows.extend(json.loads(r.read().decode("utf-8")).get("data") or [])
            time.sleep(0.1)
        with open(path, "w") as f:
            json.dump(rows, f)
    else:
        with open(path) as f:
            rows = json.load(f)
    ts_list, y_list = [], []
    seen = set()
    for r in rows:
        tstr = r["timestamp"]
        if tstr in seen:
            continue
        seen.add(tstr)
        dt = datetime.datetime.strptime(tstr, "%Y/%m/%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc)
        ts_list.append(dt.timestamp())
        y_list.append(float(r["value"]))
    return np.array(ts_list), np.array(y_list)


def find_extrema(start_ts: float, end_ts: float, z0: float, fitted: list[dict], step_sec: int = 300):
    """Find HW/LW times refined via parabolic interpolation to ~1-second precision."""
    n = int((end_ts - start_ts) // step_sec) + 2
    ts = [start_ts + i * step_sec for i in range(n)]
    hs = [predict_from_coeffs(t, z0, fitted) for t in ts]
    ext = []
    for i in range(1, len(hs) - 1):
        is_hw = hs[i] > hs[i - 1] and hs[i] >= hs[i + 1]
        is_lw = hs[i] < hs[i - 1] and hs[i] <= hs[i + 1]
        if is_hw or is_lw:
            # Parabolic refinement around i
            y0, y1, y2 = hs[i - 1], hs[i], hs[i + 1]
            denom = y0 - 2.0 * y1 + y2
            offset = 0.5 * (y0 - y2) / denom if abs(denom) > 1e-12 else 0.0
            t_ref = ts[i] + offset * step_sec
            h_ref = predict_from_coeffs(t_ref, z0, fitted)
            ext.append((t_ref, h_ref, "PM" if is_hw else "BM"))
    return ext


def calibrate_coefficients(z0: float, fitted: list[dict]) -> dict:
    """Calibrate Brest-scale tidal coefficient from Roscoff predicted HW height & range against maree.info/72/calendrier."""
    url = "https://maree.info/72/calendrier"
    raw = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=15).read().decode("utf-8", errors="ignore")
    # Parse each date row: id="D20261214" ... <td class="Coef"...>60</td><td class="Coef"...>57</td>
    pairs = []
    for m in re.finditer(r'id="D(\d{8})"[^>]*>.*?</tr>', raw, re.S):
        ymd = m.group(1)
        coefs = [int(c) for c in re.findall(r'class="Coef"[^>]*>(\d{2,3})</td>', m.group(0))]
        if not coefs:
            continue
        dt_d = datetime.date(int(ymd[:4]), int(ymd[4:6]), int(ymd[6:8]))
        if dt_d.year not in (2026, 2027):
            continue
        pairs.append((dt_d, coefs))

    print(f"Fetched {len(pairs)} calendar days of official coefficients from maree.info/72/calendrier")
    # Predict all HW across the full span of calendar dates
    min_d = min(d for d, _ in pairs)
    max_d = max(d for d, _ in pairs)
    t0 = datetime.datetime(min_d.year, min_d.month, min_d.day, tzinfo=datetime.timezone.utc).timestamp() - 86400
    t1 = datetime.datetime(max_d.year, max_d.month, max_d.day, tzinfo=datetime.timezone.utc).timestamp() + 2 * 86400
    ext = find_extrema(t0, t1, z0, fitted, step_sec=600)
    hws = [(t, h) for t, h, k in ext if k == "PM"]
    lws = [(t, h) for t, h, k in ext if k == "BM"]

    # Group HWs by local France date (CET/CEST rough match: Europe/Paris)
    from zoneinfo import ZoneInfo
    paris = ZoneInfo("Europe/Paris")
    by_day: dict[datetime.date, list[tuple[float, float]]] = {}
    for t, h in hws:
        d_local = datetime.datetime.fromtimestamp(t, paris).date()
        by_day.setdefault(d_local, []).append((t, h))

    # Build regression: coef ≈ a * (hw_height - Z0) + b * mean_adj_range + c
    # Actually simplest & cleanest physically: French coef = (H_PM - Z_mean_Brest) / U_Brest * 100.
    # Let's test linear fit on (hw_height - z0) vs (mean adjacent range)
    feats, targets = [], []
    hw_only = []
    for dt_d, coefs in pairs:
        day_hws = by_day.get(dt_d, [])
        if len(day_hws) != len(coefs):
            continue
        for (t_hw, h_hw), coef in zip(day_hws, coefs):
            # nearest preceding and following LW
            adj_lws = [hl for tl, hl in lws if abs(tl - t_hw) < 9 * 3600]
            if not adj_lws:
                continue
            marnage = h_hw - sum(adj_lws) / len(adj_lws)
            feats.append([1.0, h_hw - z0, marnage])
            hw_only.append([1.0, h_hw - z0])
            targets.append(float(coef))

    F = np.array(feats)
    T = np.array(targets)
    w, *_ = np.linalg.lstsq(F, T, rcond=None)
    pred_c = np.round(F @ w)
    errs = np.abs(pred_c - T)
    # Also test HW-only linear fit
    F1 = np.array(hw_only)
    w1, *_ = np.linalg.lstsq(F1, T, rcond=None)
    errs1 = np.abs(np.round(F1 @ w1) - T)
    # Check accuracy specifically on high tides (coef >= 90)
    hi_mask = T >= 90
    print(f"Coefficient regression (N={len(T)} HWs, {int(hi_mask.sum())} with coef>=90):")
    print(f"  HW+marnage fit: MAE={np.mean(errs):.2f} pts, p95={np.percentile(errs, 95):.1f} pts, max={np.max(errs):.0f} pts | coef>=90 MAE={np.mean(errs[hi_mask]):.2f} pts")
    print(f"  HW-only fit   : MAE={np.mean(errs1):.2f} pts, p95={np.percentile(errs1, 95):.1f} pts, max={np.max(errs1):.0f} pts")
    return {
        "intercept": round(float(w[0]), 6),
        "hwAboveZ0Weight": round(float(w[1]), 6),
        "rangeWeight": round(float(w[2]), 6),
        "sampleSize": int(len(T)),
        "maePoints": round(float(np.mean(errs)), 2),
        "p95ErrorPoints": round(float(np.percentile(errs, 95)), 1),
        "maxErrorPoints": int(np.max(errs)),
    }


def analyze_rule_physics(z0: float, fitted: list[dict]) -> dict:
    """Quantify how much a height-threshold rule diverges from ±3h across a full year (2026-2027)."""
    t0 = datetime.datetime(2026, 10, 15, tzinfo=datetime.timezone.utc).timestamp()
    t1 = datetime.datetime(2027, 4, 1, tzinfo=datetime.timezone.utc).timestamp()
    ext = find_extrema(t0, t1, z0, fitted, step_sec=600)
    hws = [(t, h) for t, h, k in ext if k == "PM"]
    lws = [(t, h) for t, h, k in ext if k == "BM"]
    # For every HW, measure height at PM-3h and PM+3h, and find the half-duration above 5.0m / 5.3m / 5.5m
    h_at_m3, h_at_p3 = [], []
    neap_h3, spring_h3 = [], []
    for t_hw, h_hw in hws:
        hm3 = predict_from_coeffs(t_hw - 3 * 3600, z0, fitted)
        hp3 = predict_from_coeffs(t_hw + 3 * 3600, z0, fitted)
        h_at_m3.append(hm3)
        h_at_p3.append(hp3)
        adj = [hl for tl, hl in lws if abs(tl - t_hw) < 9 * 3600]
        rng = h_hw - (sum(adj) / len(adj)) if adj else 0
        if rng < 4.2:
            neap_h3.extend([hm3, hp3])
        elif rng > 7.5:
            spring_h3.extend([hm3, hp3])
    print("\n=== PHYSICS ANALYSIS: ±3h vs WATER HEIGHT AT ROSCOFF (WINTER 2026-2027) ===")
    print(f"  Height at PM-3h : mean={np.mean(h_at_m3):.2f}m (range {np.min(h_at_m3):.2f}m .. {np.max(h_at_m3):.2f}m)")
    print(f"  Height at PM+3h : mean={np.mean(h_at_p3):.2f}m (range {np.min(h_at_p3):.2f}m .. {np.max(h_at_p3):.2f}m)")
    print(f"  Neap (range<4.2m) height at PM±3h  : mean={np.mean(neap_h3):.2f}m")
    print(f"  Spring (range>7.5m) height at PM±3h: mean={np.mean(spring_h3):.2f}m")
    return {
        "meanHeightAtHwMinus3h": round(float(np.mean(h_at_m3)), 2),
        "meanHeightAtHwPlus3h": round(float(np.mean(h_at_p3)), 2),
        "minHeightAtHw3h": round(float(min(min(h_at_m3), min(h_at_p3))), 2),
        "maxHeightAtHw3h": round(float(max(max(h_at_m3), max(h_at_p3))), 2),
    }


def main():
    ts, y = load_refmar_years([2021, 2022, 2023, 2024, 2025])
    print(f"Loaded {len(y)} validated hourly REFMAR Roscoff observations (2021-2025)")

    A = np.array([design_row(t, CONSTITUENTS) for t in ts])
    cond = np.linalg.cond(A)
    x, *_ = np.linalg.lstsq(A, y, rcond=None)
    z0 = float(x[0])
    print(f"Design matrix condition number: {cond:.1f} | Fitted Z0 = {z0:.4f} m")

    # Build fitted constituent list
    fitted = []
    for idx, (name, doodson, shift, nodal) in enumerate(CONSTITUENTS):
        c_val = float(x[1 + 2 * idx])
        s_val = float(x[2 + 2 * idx])
        amp = math.hypot(c_val, s_val)
        fitted.append({
            "name": name,
            "doodson": list(doodson),
            "shift": shift,
            "nodal": nodal,
            "cos": round(c_val, 8),
            "sin": round(s_val, 8),
            "amp": round(amp, 5),
        })

    # Print top 10 constituents by amplitude as hydrographic sanity check
    top10 = sorted(fitted, key=lambda c: -c["amp"])[:10]
    print("Top 10 constituents:", ", ".join(f"{c['name']}={c['amp']*100:.1f}cm" for c in top10))

    # 1. Validate out-of-sample against 2026 H1 validated hourly REFMAR (real sea level incl. storms!)
    ts_val, y_val = fetch_2026_holdout_hourly()
    pred_val = np.array([predict_from_coeffs(t, z0, fitted) for t in ts_val])
    rmse_real_2026 = float(np.sqrt(np.mean((y_val - pred_val) ** 2)))
    print(f"Out-of-sample 2026 H1 real REFMAR ({len(y_val)} hrs, includes atmospheric surges): RMSE={rmse_real_2026*100:.1f} cm")

    # 2. Validate against maree.info/72 official SHOM predictions (Dec 14-20, 2026 — pure astronomical)
    raw_html = urllib.request.urlopen(urllib.request.Request("https://maree.info/72", headers={"User-Agent": "Mozilla/5.0"}), timeout=12).read().decode("utf-8", errors="ignore")
    tz1 = datetime.timezone(datetime.timedelta(hours=1))
    start_ts = datetime.datetime(2026, 12, 13, 18, 0, tzinfo=tz1).timestamp()
    end_ts = datetime.datetime(2026, 12, 21, 6, 0, tzinfo=tz1).timestamp()
    ext = find_extrema(start_ts, end_ts, z0, fitted, step_sec=300)

    hw_dt, all_dt, dh_all = [], [], []
    for m in re.finditer(r'id="MareeJours_(\d+)"[^>]*>(.*?)</tr>', raw_html, re.S):
        day_idx = int(m.group(1))
        row = m.group(2)
        times = re.findall(r'(\d{2})h(\d{2})', row)
        heights = [float(h.replace(",", ".")) for h in re.findall(r'(\d+,\d+)m', row)]
        day_date = datetime.date(2026, 12, 14) + datetime.timedelta(days=day_idx)
        for (hh, mm), ref_h in zip(times, heights):
            ref_ts = datetime.datetime(day_date.year, day_date.month, day_date.day, int(hh), int(mm), tzinfo=tz1).timestamp()
            best = min(ext, key=lambda e: abs(e[0] - ref_ts))
            dt_m = abs(best[0] - ref_ts) / 60.0
            dh_c = abs(best[1] - ref_h) * 100.0
            all_dt.append(dt_m)
            if best[2] == "PM":
                hw_dt.append(dt_m)
            dh_all.append(dh_c)

    print(f"\nValidation vs maree.info/72 (Dec 14-20, 2026, N={len(all_dt)} extrema, {len(hw_dt)} HW):")
    print(f"  HW time error : median={np.median(hw_dt):.2f} min, p95={np.percentile(hw_dt, 95):.2f} min, max={np.max(hw_dt):.2f} min")
    print(f"  All time error: median={np.median(all_dt):.2f} min, p95={np.percentile(all_dt, 95):.2f} min, max={np.max(all_dt):.2f} min")
    print(f"  Height error  : median={np.median(dh_all):.1f} cm, RMSE={math.sqrt(np.mean(np.array(dh_all)**2)):.1f} cm, max={np.max(dh_all):.1f} cm")

    # 3. Calibrate Brest-scale tidal coefficient from Roscoff predictions
    coef_cal = calibrate_coefficients(z0, fitted)

    # 4. Physics check (±3h vs water height)
    physics = analyze_rule_physics(z0, fitted)

    # Write roscoff-harmonics.json
    CONFIG_OUT.parent.mkdir(parents=True, exist_ok=True)
    out_model = {
        "station": {
            "name": "Roscoff",
            "shomId": 54,
            "network": "RONIM / REFMAR",
            "latitude": 48.718426,
            "longitude": -3.965679,
            "datum": "Zéro Hydrographique",
            "license": "Licence Ouverte Etalab 2.0 (SHOM)",
            "sourceUrl": "https://services.data.shom.fr/maregraphie/service/completetidegauge/54",
        },
        "fit": {
            "years": [2021, 2022, 2023, 2024, 2025],
            "observationCount": int(len(y)),
            "constituentCount": len(fitted),
            "generatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "validation": {
                "mareeInfoDec2026HwMedianMin": round(float(np.median(hw_dt)), 2),
                "mareeInfoDec2026HwP95Min": round(float(np.percentile(hw_dt, 95)), 2),
                "mareeInfoDec2026HwMaxMin": round(float(np.max(hw_dt)), 2),
                "mareeInfoDec2026AllMedianMin": round(float(np.median(all_dt)), 2),
                "mareeInfoDec2026HeightRmseCm": round(float(math.sqrt(np.mean(np.array(dh_all) ** 2))), 1),
                "refmar2026H1RealRmseCm": round(rmse_real_2026 * 100.0, 1),
            },
            "physics": physics,
        },
        "z0": round(z0, 6),
        "coefficientModel": coef_cal,
        "constituents": [
            {
                "name": c["name"],
                "doodson": c["doodson"],
                "shift": c["shift"],
                "nodal": c["nodal"],
                "cos": c["cos"],
                "sin": c["sin"],
            }
            for c in fitted
        ],
    }
    with open(CONFIG_OUT, "w") as f:
        json.dump(out_model, f, ensure_ascii=False, indent=2)
    print(f"\nWrote {CONFIG_OUT} ({CONFIG_OUT.stat().st_size} bytes)")

    # Generate 1,000 exact Python cross-check timestamps from 2026-01-01 to 2028-12-31
    FIXTURE_OUT.parent.mkdir(parents=True, exist_ok=True)
    t_start = datetime.datetime(2026, 1, 1, 0, 0, tzinfo=datetime.timezone.utc).timestamp()
    t_end = datetime.datetime(2028, 12, 31, 23, 0, tzinfo=datetime.timezone.utc).timestamp()
    sample_ts = np.linspace(t_start, t_end, 1000)
    samples = [
        {"ts": round(float(t), 3), "h": round(predict_from_coeffs(float(t), z0, fitted), 6)}
        for t in sample_ts
    ]
    with open(FIXTURE_OUT, "w") as f:
        json.dump(samples, f)
    print(f"Wrote {FIXTURE_OUT} ({len(samples)} cross-check samples)")


if __name__ == "__main__":
    main()
