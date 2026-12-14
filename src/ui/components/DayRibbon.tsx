import { useId } from 'react';
import {
  formatParisTime,
  getParisDayBounds,
  parisDateTimeToUnix,
} from '../../engine/time/paris';
import type { DaySummary, Direction, EvaluatedCrossing, QuayWindowSummary } from '../../engine/types';

interface DayRibbonProps {
  day: DaySummary;
  direction: Direction;
  selectedId: string | null;
  nowTsSec: number;
  isToday: boolean;
  onSelectCrossing?: (crossing: EvaluatedCrossing) => void;
}

// Compact 360px viewBox so SVG labels remain crisp (~10-11px rendered) on 390px phones
const SVG_W = 360;
const SVG_H = 166;
const PAD_L = 38;
const PAD_R = 10;
const PAD_T = 22;
const PAD_B = 26;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;
const MIN_H_METERS = 0;
const MAX_H_METERS = 10;

function yForHeight(hMeters: number): number {
  const clamped = Math.max(MIN_H_METERS, Math.min(MAX_H_METERS, hMeters));
  const frac = (clamped - MIN_H_METERS) / (MAX_H_METERS - MIN_H_METERS);
  return PAD_T + PLOT_H * (1 - frac);
}

function formatWindowPhrase(w: QuayWindowSummary): string {
  if (w.startsBeforeService && w.endsAfterService) return 'toute la journée';
  if (w.startsBeforeService) return `jusqu’à ${w.endLabel}`;
  if (w.endsAfterService) return `dès ${w.startLabel}`;
  return `${w.startLabel}–${w.endLabel}`;
}

/**
 * Interactive Breton Nautical SVG Tide Curve (06h–21h, DST-exact Paris wall ticks)
 * showing the live-adjusted water level against the Quai Neuf / Estacade threshold band,
 * with pointer-nearest crossing selection and compact PM/BM readouts.
 */
export function DayRibbon({
  day,
  direction,
  selectedId,
  nowTsSec,
  isToday,
  onSelectCrossing,
}: DayRibbonProps) {
  const clipBaseId = useId().replace(/:/g, '');
  const clipAboveId = `${clipBaseId}-above`;
  const clipBelowId = `${clipBaseId}-below`;

  const { startTs, durationMin } = getParisDayBounds(day.date);

  const viewStartTs = parisDateTimeToUnix(day.date, '06:00');
  const viewEndTs = parisDateTimeToUnix(day.date, '21:00');
  const viewStartMin = Math.round((viewStartTs - startTs) / 60);
  const viewEndMin = Math.min(durationMin, Math.round((viewEndTs - startTs) / 60));
  const viewSpan = Math.max(60, viewEndMin - viewStartMin);

  const xForMinute = (minuteOfDay: number): number => {
    const frac = Math.max(0, Math.min(1, (minuteOfDay - viewStartMin) / viewSpan));
    return PAD_L + frac * PLOT_W;
  };

  const curvePoints = day.tideCurve;
  const effectiveLineD =
    curvePoints.length > 0
      ? curvePoints
          .map(
            (pt, idx) =>
              `${idx === 0 ? 'M' : 'L'}${xForMinute(pt.minuteOfDay).toFixed(1)},${yForHeight(pt.effectiveHeight).toFixed(1)}`,
          )
          .join(' ')
      : '';

  const areaD =
    curvePoints.length > 0
      ? `${effectiveLineD} L${xForMinute(curvePoints[curvePoints.length - 1]!.minuteOfDay).toFixed(1)},${(PAD_T + PLOT_H).toFixed(1)} L${xForMinute(curvePoints[0]!.minuteOfDay).toFixed(1)},${(PAD_T + PLOT_H).toFixed(1)} Z`
      : '';

  // Only show the dashed astronomical reference line when live surge visibly shifts the curve (>= 8 cm)
  const maxSurgeDelta = curvePoints.reduce(
    (mx, pt) => Math.max(mx, Math.abs(pt.effectiveHeight - pt.astroHeight)),
    0,
  );
  const showAstroRef = day.liveSurgeApplied && maxSurgeDelta >= 0.08;
  const astroLineD = showAstroRef
    ? curvePoints
        .map(
          (pt, idx) =>
            `${idx === 0 ? 'M' : 'L'}${xForMinute(pt.minuteOfDay).toFixed(1)},${yForHeight(pt.astroHeight).toFixed(1)}`,
        )
        .join(' ')
    : '';

  const bandHighY = yForHeight(day.thresholdBandMeters.high);
  const bandLowY = yForHeight(day.thresholdBandMeters.low);
  const thresholdMidY = yForHeight(day.thresholdBandMeters.mid);

  const hwsInView = day.extrema.filter((e) => {
    if (e.type !== 'PM') return false;
    const minOfDay = (e.ts - startTs) / 60;
    return minOfDay >= viewStartMin && minOfDay <= viewEndMin;
  });

  const nowMin = (nowTsSec - startTs) / 60;
  const showNow = isToday && nowMin >= viewStartMin && nowMin <= viewEndMin;
  const nowX = showNow ? xForMinute(nowMin) : 0;

  let nowHeightY: number | null = null;
  if (showNow && curvePoints.length >= 2) {
    let best = curvePoints[0]!;
    let bestDist = Math.abs(best.minuteOfDay - nowMin);
    for (const pt of curvePoints) {
      const d = Math.abs(pt.minuteOfDay - nowMin);
      if (d < bestDist) {
        best = pt;
        bestDist = d;
      }
    }
    nowHeightY = yForHeight(best.effectiveHeight);
  }

  const tickHours = [6, 9, 12, 15, 18, 21];
  const ticks = tickHours.map((h) => {
    const t = parisDateTimeToUnix(day.date, `${String(h).padStart(2, '0')}:00`);
    const min = (t - startTs) / 60;
    return {
      x: xForMinute(min),
      label: `${String(h).padStart(2, '0')}h`,
    };
  });

  const activeCrossings = day.crossings.filter((c) => !c.cancelled);
  const plottedCrossings = activeCrossings
    .map((c) => {
      const evalMin = (c.roscoffEvalTs - startTs) / 60;
      if (evalMin < viewStartMin || evalMin > viewEndMin) return null;
      return {
        crossing: c,
        cx: xForMinute(evalMin),
        cy: yForHeight(c.waterHeightMeters),
      };
    })
    .filter((item): item is { crossing: EvaluatedCrossing; cx: number; cy: number } => item !== null);

  // Single pointer handler on the SVG plot picks the closest sailing dot in x without overlapping touch targets
  function handleSvgClick(e: React.MouseEvent<SVGSVGElement>) {
    if (!onSelectCrossing || plottedCrossings.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_W;
    if (svgX < PAD_L - 8 || svgX > PAD_L + PLOT_W + 8) return;

    let best = plottedCrossings[0]!;
    let bestDist = Math.abs(best.cx - svgX);
    for (let i = 1; i < plottedCrossings.length; i++) {
      const item = plottedCrossings[i]!;
      const d = Math.abs(item.cx - svgX);
      if (d < bestDist) {
        best = item;
        bestDist = d;
      }
    }
    if (bestDist <= 28) {
      onSelectCrossing(best.crossing);
    }
  }

  const windowsSummaryParts = day.vieuxPortWindows.map((w) => formatWindowPhrase(w));
  const ariaWindows = windowsSummaryParts.join(', puis ');
  const isDenseSummer = plottedCrossings.length > 14;

  return (
    <section className="section-block" aria-label="Courbe de marée et fenêtres Vieux Port à Roscoff">
      <div className="section-header">
        <h2 className="section-title">Courbe de marée · Roscoff</h2>
        {day.maxCoeff !== null && (
          <span className="section-summary">
            Coef. ≈ {day.maxCoeff}
            {day.liveSurgeApplied ? ' · ajustée en direct' : ''}
          </span>
        )}
      </div>

      <div className="ribbon-inner">
        {windowsSummaryParts.length > 0 && (
          <p className="windows-summary">
            Vieux Port (sans longue jetée) :{' '}
            {windowsSummaryParts.map((part, idx) => (
              <span key={part}>
                {idx > 0 ? ', puis ' : ''}
                <strong className="nowrap">{part}</strong>
              </span>
            ))}
          </p>
        )}

        <div className="ribbon-legend">
          <span className="legend-item">
            <span className="legend-swatch" data-status="vieux-port" />
            Vieux Port
          </span>
          <span className="legend-item">
            <span className="legend-swatch" data-status="limite" />
            Changement (~5,2 m)
          </span>
          <span className="legend-item">
            <span className="legend-swatch" data-status="estacade" />
            Longue jetée (590 m)
          </span>
        </div>

        <div className="tide-chart-wrap">
          <svg
            className="tide-chart-svg"
            data-interactive={onSelectCrossing && plottedCrossings.length > 0 ? 'true' : undefined}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-label={`Courbe de hauteur d’eau à Roscoff de 6h à 21h le ${day.date}. ${
              ariaWindows ? `Vieux Port : ${ariaWindows}.` : ''
            }`}
            onClick={handleSvgClick}
          >
            <defs>
              <clipPath id={clipAboveId}>
                <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={Math.max(0, thresholdMidY - PAD_T)} />
              </clipPath>
              <clipPath id={clipBelowId}>
                <rect
                  x={PAD_L}
                  y={thresholdMidY}
                  width={PLOT_W}
                  height={Math.max(0, PAD_T + PLOT_H - thresholdMidY)}
                />
              </clipPath>
            </defs>

            {/* Horizontal depth gridlines (2m & 8m; 5,2m threshold sits cleanly in the left gutter) */}
            {[2, 8].map((m) => {
              const y = yForHeight(m);
              return (
                <g key={m}>
                  <line
                    x1={PAD_L}
                    x2={PAD_L + PLOT_W}
                    y1={y}
                    y2={y}
                    className="chart-grid-line"
                  />
                  <text x={PAD_L - 6} y={y + 3.5} textAnchor="end" className="chart-axis-label">
                    {m} m
                  </text>
                </g>
              );
            })}

            {/* Vertical time gridlines */}
            {ticks.map((tk) => (
              <line
                key={tk.label}
                x1={tk.x}
                x2={tk.x}
                y1={PAD_T}
                y2={PAD_T + PLOT_H}
                className="chart-grid-line-v"
              />
            ))}

            {/* Clipped water fills: harbour teal above threshold, calm sand-terracotta below */}
            {areaD && (
              <>
                <path d={areaD} clipPath={`url(#${clipAboveId})`} className="chart-fill-vp" />
                <path d={areaD} clipPath={`url(#${clipBelowId})`} className="chart-fill-est" />
              </>
            )}

            {/* Dynamic threshold uncertainty band [hEst .. hVP] */}
            <rect
              x={PAD_L}
              y={bandHighY}
              width={PLOT_W}
              height={Math.max(2, bandLowY - bandHighY)}
              className="chart-band-lim"
            />

            {/* Nominal 5,2 m changeover line + gutter label (zero collision with curve) */}
            <line
              x1={PAD_L}
              x2={PAD_L + PLOT_W}
              y1={thresholdMidY}
              y2={thresholdMidY}
              className="chart-threshold-line"
            />
            <text
              x={PAD_L - 6}
              y={thresholdMidY + 3.5}
              textAnchor="end"
              className="chart-threshold-label"
            >
              {day.thresholdBandMeters.mid.toFixed(1).replace('.', ',')} m
            </text>

            {/* Optional dashed astro reference curve when live surge visibly shifts water level */}
            {showAstroRef && astroLineD && <path d={astroLineD} className="chart-astro-path" />}

            {/* Main effective water height curve */}
            {effectiveLineD && <path d={effectiveLineD} className="chart-curve-path" />}

            {/* High water labels above peaks (plain French "Pleine mer", never ambiguous "PM") */}
            {hwsInView.map((hw) => {
              const x = xForMinute((hw.ts - startTs) / 60);
              const clampedX = Math.max(PAD_L + 44, Math.min(PAD_L + PLOT_W - 44, x));
              return (
                <text
                  key={hw.ts}
                  x={clampedX}
                  y={PAD_T - 7}
                  textAnchor="middle"
                  className="chart-hw-label"
                >
                  Pleine mer {formatParisTime(hw.ts)}
                </text>
              );
            })}

            {/* Current time vertical marker */}
            {showNow && (
              <g>
                <line
                  x1={nowX}
                  x2={nowX}
                  y1={PAD_T}
                  y2={PAD_T + PLOT_H}
                  className="chart-now-line"
                />
                {nowHeightY !== null && (
                  <circle cx={nowX} cy={nowHeightY} r={3.5} className="chart-now-dot" />
                )}
              </g>
            )}

            {/* Sailing dots plotted on their exact canonical water height */}
            {plottedCrossings.map(({ crossing: c, cx, cy }) => {
              const isSelected = c.id === selectedId;
              const baseR = isDenseSummer ? 2.6 : 3.5;
              return (
                <g
                  key={c.id}
                  className="chart-crossing-node"
                  data-status={c.status}
                  data-selected={isSelected ? 'true' : undefined}
                >
                  {isSelected && <circle cx={cx} cy={cy} r={baseR + 3.4} className="chart-node-halo" />}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSelected ? baseR + 1.2 : baseR}
                    className="chart-node-dot"
                  />
                </g>
              );
            })}

            {/* Plot frame baseline & X-axis labels */}
            <line
              x1={PAD_L}
              x2={PAD_L + PLOT_W}
              y1={PAD_T + PLOT_H}
              y2={PAD_T + PLOT_H}
              className="chart-baseline"
            />
            {ticks.map((tk, idx) => (
              <text
                key={tk.label}
                x={tk.x}
                y={SVG_H - 7}
                textAnchor={idx === 0 ? 'start' : idx === ticks.length - 1 ? 'end' : 'middle'}
                className="chart-axis-label"
              >
                {tk.label}
              </text>
            ))}
          </svg>
        </div>

        <p className="ribbon-rule-note">
          Bande ocre : zone de changement de quai autour de 5,2 m (quai à vérifier).
          {plottedCrossings.length > 0
            ? direction === 'batz-to-roscoff'
              ? ' Points : heure d’arrivée estimée à Roscoff.'
              : ' Touchez la courbe pour sélectionner un bateau.'
            : ''}
        </p>

        <div className="tides-compact-strip" aria-label="Horaires des marées à Roscoff">
          {day.extrema.map((e) => (
            <div key={`${e.type}-${e.ts}`} className="tide-cell">
              <div className="tide-cell-top">
                <span className="tide-cell-label">
                  {e.type === 'PM' ? 'Pleine mer' : 'Basse mer'}
                </span>
                {e.type === 'PM' && e.coeff !== undefined && (
                  <span className="tide-cell-coef">≈ {e.coeff}</span>
                )}
              </div>
              <div className="tide-cell-bottom">
                <span className="tide-cell-val">{formatParisTime(e.ts)}</span>
                <span className="tide-cell-height">
                  {e.height.toFixed(1).replace('.', ',')}&nbsp;m
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
