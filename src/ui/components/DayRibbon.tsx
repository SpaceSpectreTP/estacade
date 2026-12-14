import {
  formatParisTime,
  getParisDayBounds,
  parisDateTimeToUnix,
} from '../../engine/time/paris';
import type { DaySummary, Direction } from '../../engine/types';

interface DayRibbonProps {
  day: DaySummary;
  direction: Direction;
  selectedId: string | null;
  nowTsSec: number;
  isToday: boolean;
}

/**
 * Plain-French Vieux Port changeover windows + operating-hours tidal ribbon (06h–21h,
 * DST-exact Paris wall ticks) + compact Roscoff high/low tide readout.
 * Works on ANY date (including April–December outside verified winter timetables).
 */
export function DayRibbon({
  day,
  direction,
  selectedId,
  nowTsSec,
  isToday,
}: DayRibbonProps) {
  const { startTs, durationMin } = getParisDayBounds(day.date);

  // Operating daylight window 06:00..21:00 Paris wall time (eliminates dead overnight space)
  const viewStartTs = parisDateTimeToUnix(day.date, '06:00');
  const viewEndTs = parisDateTimeToUnix(day.date, '21:00');
  const viewStartMin = Math.round((viewStartTs - startTs) / 60);
  const viewEndMin = Math.min(durationMin, Math.round((viewEndTs - startTs) / 60));
  const viewSpan = Math.max(60, viewEndMin - viewStartMin);

  const pct = (minuteFromStart: number) =>
    Math.max(0, Math.min(100, ((minuteFromStart - viewStartMin) / viewSpan) * 100));

  const visibleSegments = day.ribbonSegments
    .filter((seg) => seg.endMin > viewStartMin && seg.startMin < viewEndMin)
    .map((seg) => ({
      start: Math.max(seg.startMin, viewStartMin),
      end: Math.min(seg.endMin, viewEndMin),
      status: seg.status,
    }));

  const hwsInView = day.extrema.filter((e) => {
    if (e.type !== 'PM') return false;
    const minOfDay = (e.ts - startTs) / 60;
    return minOfDay >= viewStartMin && minOfDay <= viewEndMin;
  });

  const nowMin = (nowTsSec - startTs) / 60;
  const showNow = isToday && nowMin >= viewStartMin && nowMin <= viewEndMin;

  // Compute exact DST-safe tick positions for 06h, 09h, 12h, 15h, 18h, 21h
  const tickHours = [6, 9, 12, 15, 18, 21];
  const ticks = tickHours.map((h) => {
    const t = parisDateTimeToUnix(day.date, `${String(h).padStart(2, '0')}:00`);
    return {
      min: (t - startTs) / 60,
      label: `${String(h).padStart(2, '0')}h`,
    };
  });

  const activeCrossings = day.crossings.filter((c) => !c.cancelled);

  const windowsText =
    day.vieuxPortWindows.length > 0
      ? day.vieuxPortWindows.map((w) => `${w.startLabel}–${w.endLabel}`).join(' et ')
      : null;

  return (
    <section className="section-block" aria-label="Marées et fenêtres Vieux Port à Roscoff">
      <div className="section-header">
        <h2 className="section-title">Marées &amp; fenêtres Vieux Port</h2>
        {day.maxCoeff !== null && (
          <span className="section-summary">Coef. ≈ {day.maxCoeff}</span>
        )}
      </div>

      <div className="ribbon-inner">
        {windowsText && (
          <p className="windows-summary">
            Vieux Port (sans longue jetée) : <strong>{windowsText}</strong>
          </p>
        )}

        <div className="ribbon-legend">
          <span className="legend-item">
            <span className="legend-swatch" data-status="vieux-port" />
            Vieux Port
          </span>
          <span className="legend-item">
            <span className="legend-swatch" data-status="limite" />
            Incertain
          </span>
          <span className="legend-item">
            <span className="legend-swatch" data-status="estacade" />
            Longue jetée (590 m)
          </span>
        </div>

        <div
          className="ribbon-track-wrap"
          role="img"
          aria-label={`Fenêtres d'accostage à Roscoff de 6h à 21h le ${day.date}. ${
            windowsText ? `Vieux Port : ${windowsText}.` : ''
          }`}
        >
          {hwsInView.map((hw) => {
            const minOfDay = (hw.ts - startTs) / 60;
            const pos = pct(minOfDay);
            const edge = pos < 14 ? 'start' : pos > 86 ? 'end' : undefined;
            return (
              <span
                key={hw.ts}
                className="ribbon-hw-marker"
                data-edge={edge}
                style={{ left: `${pos}%` }}
              >
                PM {formatParisTime(hw.ts)}
              </span>
            );
          })}

          <div className="ribbon-bar" aria-hidden="true">
            {visibleSegments.map((seg, i) => (
              <div
                key={`${seg.start}-${i}`}
                className="ribbon-seg"
                data-status={seg.status}
                style={{
                  left: `${pct(seg.start)}%`,
                  width: `${Math.max(0.4, pct(seg.end) - pct(seg.start))}%`,
                }}
              />
            ))}
          </div>

          {showNow && (
            <div
              className="ribbon-now-line"
              style={{ left: `${pct(nowMin)}%` }}
              aria-hidden="true"
            />
          )}

          {activeCrossings.map((c) => {
            const evalMin = (c.roscoffEvalTs - startTs) / 60;
            if (evalMin < viewStartMin || evalMin > viewEndMin) return null;
            return (
              <span
                key={c.id}
                className="ribbon-sailing-pin"
                data-selected={c.id === selectedId}
                style={{ left: `${pct(evalMin)}%` }}
                aria-hidden="true"
              />
            );
          })}

          <div className="ribbon-ticks" aria-hidden="true">
            {ticks.map((t, i) => (
              <span
                key={t.label}
                className="ribbon-tick"
                data-edge={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : undefined}
                style={{ left: `${pct(t.min)}%` }}
              >
                {t.label}
              </span>
            ))}
          </div>
        </div>

        <p className="ribbon-rule-note">
          Règle locale : 3 h autour de la pleine mer (incertain entre 2h40 et 3h20).
          {activeCrossings.length > 0 && direction === 'batz-to-roscoff'
            ? ' Points noirs : arrivée estimée à Roscoff.'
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
