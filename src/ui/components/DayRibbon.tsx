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
 * Full 24h Europe/Paris tidal ribbon showing exact Vieux Port / Zone limite / Estacade bands.
 * All tick positions derive from Paris wall-clock -> UTC conversion so DST days (23h / 25h)
 * align accurately without shifting labels.
 */
export function DayRibbon({
  day,
  direction,
  selectedId,
  nowTsSec,
  isToday,
}: DayRibbonProps) {
  const { startTs, durationMin } = getParisDayBounds(day.date);

  const pct = (minuteFromStart: number) =>
    Math.max(0, Math.min(100, (minuteFromStart / durationMin) * 100));

  const hwsInDay = day.extrema.filter((e) => e.type === 'PM');
  const nowMin = (nowTsSec - startTs) / 60;
  const showNow = isToday && nowMin >= 0 && nowMin <= durationMin;

  // Compute tick positions in actual elapsed minutes from 00:00 Paris (DST-safe!)
  const tickHours = [0, 4, 8, 12, 16, 20];
  const ticks = [
    ...tickHours.map((h) => {
      const timeStr = `${String(h).padStart(2, '0')}:00`;
      const minPos = (parisDateTimeToUnix(day.date, timeStr) - startTs) / 60;
      return { min: minPos, label: `${String(h).padStart(2, '0')}h` };
    }),
    { min: durationMin, label: '24h' },
  ];

  const activeCrossings = day.crossings.filter((c) => !c.cancelled);

  return (
    <section className="section-block" aria-label="Frise 24 h des marées et quais à Roscoff">
      <div className="section-header">
        <h2 className="section-title">Frise 24 h · Accostage Roscoff</h2>
        {day.maxCoeff !== null && (
          <span className="section-summary">Coef. ≈ {day.maxCoeff}</span>
        )}
      </div>

      <div className="ribbon-inner">
        <div className="ribbon-legend">
          <span className="legend-item">
            <span className="legend-swatch" data-status="vieux-port" />
            Vieux Port (PM ± 2h40)
          </span>
          <span className="legend-item">
            <span className="legend-swatch" data-status="limite" />
            Limite (± 20 min)
          </span>
          <span className="legend-item">
            <span className="legend-swatch" data-status="estacade" />
            Estacade (590 m)
          </span>
        </div>

        <div
          className="ribbon-track-wrap"
          role="img"
          aria-label={`Frise 24 heures des fenêtres Vieux Port et Estacade à Roscoff le ${day.date}. ${
            direction === 'batz-to-roscoff'
              ? 'Les repères indiquent les heures d’arrivée estimées à Roscoff (+15 min).'
              : 'Les repères indiquent les départs de Roscoff.'
          }`}
        >
          {hwsInDay.map((hw) => {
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
            {day.ribbonSegments.map((seg, i) => (
              <div
                key={`${seg.startMin}-${i}`}
                className="ribbon-seg"
                data-status={seg.status}
                style={{
                  left: `${pct(seg.startMin)}%`,
                  width: `${Math.max(0.35, pct(seg.endMin) - pct(seg.startMin))}%`,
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
            if (evalMin < 0 || evalMin > durationMin) return null;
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

        <p className="ribbon-caption">
          {direction === 'batz-to-roscoff'
            ? 'Repères noirs : arrivée estimée à Roscoff (départ Batz + 15 min). Touchez une traversée ci-dessous pour la sélectionner.'
            : 'Repères noirs : départs prévus depuis Roscoff. Touchez une traversée ci-dessous pour la sélectionner.'}
        </p>

        <div className="tides-strip" aria-label="Marées prévues à Roscoff">
          {day.extrema.map((e) => (
            <div key={`${e.type}-${e.ts}`} className="tide-cell">
              <div className="tide-cell-top">
                <span>{e.type === 'PM' ? 'Pleine mer' : 'Basse mer'}</span>
                {e.type === 'PM' && e.coeff !== undefined && <span>≈ {e.coeff}</span>}
              </div>
              <span className="tide-cell-time">{formatParisTime(e.ts)}</span>
              <span className="tide-cell-sub">{e.height.toFixed(2).replace('.', ',')} m</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
