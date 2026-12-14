import { useRef, useState } from 'react';
import { formatCompassFr, getWindAtTimestamp } from '../../engine/live/weather';
import { formatDeltaFromHw, formatSurgeCm } from '../../engine/quay/evaluate';
import type {
  Direction,
  EvaluatedCrossing,
  LiveWeatherSnapshot,
  NoEstacadeAdvice,
} from '../../engine/types';
import { ChevronDownIcon, StatusGlyph } from './Icons';

interface SailingListProps {
  crossings: EvaluatedCrossing[];
  direction: Direction;
  selectedId: string | null;
  inTransitId: string | null;
  expandedId: string | null;
  isToday: boolean;
  isPastDate: boolean;
  nowTsSec: number;
  advice: NoEstacadeAdvice | null;
  weather: LiveWeatherSnapshot | null;
  onSelectAndToggle: (crossing: EvaluatedCrossing) => void;
  onJumpToCrossing: (crossing: EvaluatedCrossing) => void;
}

export function SailingList({
  crossings,
  direction,
  selectedId,
  inTransitId,
  expandedId,
  isToday,
  isPastDate,
  nowTsSec,
  advice,
  weather,
  onSelectAndToggle,
  onJumpToCrossing,
}: SailingListProps) {
  const [showPast, setShowPast] = useState(false);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const isFromRoscoff = direction === 'roscoff-to-batz';

  // Keep an in-transit Batz->Roscoff crossing inside the active section (never buried in collapsed past)
  const pastCrossings = isToday
    ? crossings.filter((c) => c.departure.ts < nowTsSec && c.id !== inTransitId)
    : [];
  const upcomingCrossings = isToday
    ? crossings.filter((c) => c.departure.ts >= nowTsSec || c.id === inTransitId)
    : crossings;
  const hasCollapsedPast = isToday && pastCrossings.length > 0 && upcomingCrossings.length > 0;

  const displayedUpcoming = upcomingCrossings.length > 0 ? upcomingCrossings : crossings;

  // Count only remaining active boats when heading says "Prochains bateaux" so counts never contradict the visible rows
  const countSource = (isToday && upcomingCrossings.length > 0 ? upcomingCrossings : crossings).filter(
    (c) => !c.cancelled,
  );
  const vpCount = countSource.filter((c) => c.status === 'vieux-port').length;
  const estCount = countSource.filter((c) => c.status === 'estacade').length;
  const limCount = countSource.filter((c) => c.status === 'limite').length;

  const visibleOrdered = [
    ...(hasCollapsedPast && showPast ? pastCrossings : []),
    ...displayedUpcoming,
  ];
  const focusableIds = visibleOrdered.filter((c) => !c.cancelled).map((c) => c.id);

  function handleRowKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, crossingId: string) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return;
    const idx = focusableIds.indexOf(crossingId);
    if (idx === -1) return;
    const delta = e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1;
    const nextId = focusableIds[idx + delta];
    if (!nextId) return;
    e.preventDefault();
    rowRefs.current.get(nextId)?.focus();
  }

  const summaryParts = [
    ...(vpCount > 0 ? [`${vpCount} Vieux Port`] : []),
    ...(estCount > 0 ? [`${estCount} longue jetée`] : []),
    ...(limCount > 0 ? [`${limCount} à vérifier`] : []),
  ];

  function renderRow(c: EvaluatedCrossing) {
    const isRowInTransit = c.id === inTransitId;
    const isPast = !isRowInTransit && (isPastDate || (isToday && c.departure.ts < nowTsSec));
    const isSelected = c.id === selectedId;
    const isExpanded = c.id === expandedId && !c.cancelled;

    const statusLabel =
      c.status === 'vieux-port'
        ? 'Vieux Port'
        : c.status === 'estacade'
          ? 'Longue jetée'
          : 'À vérifier';

    const badgeText =
      c.status === 'vieux-port'
        ? 'Sans marche'
        : c.status === 'estacade'
          ? '10 min à pied'
          : 'À confirmer';

    const subLine = c.cancelled
      ? c.cancelReason ?? 'Annulé'
      : isRowInTransit
        ? `En cours · arrivée ~${c.arrival.timeLabel}`
        : isFromRoscoff
          ? c.status === 'vieux-port'
            ? `Arriver vers ${c.leaveOldPortByLabel}`
            : c.status === 'limite'
              ? `Au quai à ${c.leaveOldPortByLabel} (marge)`
              : `Partir avant ${c.leaveOldPortByLabel}`
          : c.status === 'vieux-port'
            ? 'Arrivée directe (sans marche)'
            : c.status === 'estacade'
              ? `Vieux Port ~${c.vieuxPortArrivalMinLabel}`
              : `Vieux Port ${c.vieuxPortArrivalMinLabel}–${c.vieuxPortArrivalMaxLabel}`;

    const windAtCrossing = isExpanded ? getWindAtTimestamp(weather, c.roscoffEvalTs) : null;
    const surgeLabel =
      c.isLiveSurgeApplied && Math.abs(c.appliedSurgeMeters) >= 0.03
        ? ` (${formatSurgeCm(c.appliedSurgeMeters)})`
        : '';

    return (
      <li key={c.id} className="sailing-item" id={`crossing-${c.id}`}>
        <button
          ref={(el) => {
            if (el) rowRefs.current.set(c.id, el);
            else rowRefs.current.delete(c.id);
          }}
          type="button"
          className="sailing-row-btn"
          data-selected={isSelected}
          data-past={isPast}
          data-cancelled={c.cancelled}
          aria-expanded={isExpanded}
          disabled={c.cancelled}
          onClick={() => onSelectAndToggle(c)}
          onKeyDown={(e) => handleRowKeyDown(e, c.id)}
        >
          <span className="sailing-time-col">
            <span className="sailing-dep-time">{c.departure.timeLabel}</span>
            <span className="sailing-arr-time">~{c.arrival.timeLabel}</span>
          </span>

          <span className="sailing-mid-col">
            <span className="sailing-quay-name">
              {c.cancelled ? 'Départ supprimé' : statusLabel}
            </span>
            <span className="sailing-sub-info">{subLine}</span>
          </span>

          {c.cancelled ? (
            <span className="status-badge" data-status="cancelled">
              Annulé
            </span>
          ) : (
            <span className="status-badge" data-status={c.status}>
              <StatusGlyph status={c.status} />
              {badgeText}
            </span>
          )}

          <span className="chevron-cell">
            {!c.cancelled && <ChevronDownIcon rotated={isExpanded} />}
          </span>
        </button>

        {isExpanded && (
          <div className="sailing-detail">
            <div className="detail-metrics">
              <div className="metric-box">
                <span className="metric-label">Hauteur d’eau</span>
                <span className="metric-value">
                  {c.waterHeightMeters.toFixed(2).replace('.', ',')} m{surgeLabel}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Écart pleine mer</span>
                <span className="metric-value">{formatDeltaFromHw(c.deltaFromHwMin)}</span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Pleine mer (coef.)</span>
                <span className="metric-value">
                  {c.nearestHwTimeLabel} (≈ {c.nearestHwCoeff})
                </span>
              </div>
            </div>

            {windAtCrossing && (
              <p className="detail-note">
                Vent prévu :{' '}
                <strong>
                  {formatCompassFr(windAtCrossing.windDirDeg)} {Math.round(windAtCrossing.windKmh)}{' '}
                  km/h
                </strong>
                {Math.round(windAtCrossing.gustKmh) >= Math.round(windAtCrossing.windKmh) + 8
                  ? ` (rafales ${Math.round(windAtCrossing.gustKmh)} km/h)`
                  : ''}
                .
              </p>
            )}

            {c.status === 'limite' && (
              <p className="detail-note">
                {c.turnaroundCoupledNote ??
                  'Hauteur proche du changement de quai (~5,2 m) : depuis le pied du Vieux Port, on voit tout de suite où la vedette accoste.'}
              </p>
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    <section className="section-block" aria-label="Traversées du jour">
      <div className="section-header">
        <h2 className="section-title">
          {isToday && upcomingCrossings.length > 0 ? 'Prochains bateaux' : 'Traversées du jour'}
        </h2>
        {summaryParts.length > 0 && (
          <span className="section-summary">{summaryParts.join(' · ')}</span>
        )}
      </div>

      {advice && advice.kind === 'later-vieux-port' && advice.crossing && (
        <button
          type="button"
          className="advice-strip"
          data-kind="later-vieux-port"
          onClick={() => onJumpToCrossing(advice.crossing!)}
        >
          <span>
            {isFromRoscoff
              ? 'Premier départ sans longue jetée : '
              : 'Premier bateau arrivant au Vieux Port : '}
            <strong className="mono">{advice.crossing.departure.timeLabel}</strong>
            {isFromRoscoff ? ' (Vieux Port)' : ''}
          </span>
          <span className="advice-cta">Voir</span>
        </button>
      )}

      {advice && advice.kind === 'only-uncertain' && advice.crossing && (
        <div className="advice-strip" data-kind="only-uncertain">
          <span>
            Attendre <strong className="mono">{advice.crossing.departure.timeLabel}</strong> ne
            garantit pas {isFromRoscoff ? 'd’éviter la longue jetée' : 'une arrivée directe au Vieux Port'}{' '}
            (quai à vérifier).
          </span>
        </div>
      )}

      {advice && advice.kind === 'none-today' && (
        <div className="advice-strip" data-kind="none-today">
          <span>
            {isFromRoscoff
              ? 'Aucun départ garanti au Vieux Port sur le reste de la journée.'
              : 'Aucune arrivée garantie au Vieux Port sur le reste de la journée.'}
          </span>
        </div>
      )}

      {hasCollapsedPast && (
        <button
          type="button"
          className="past-toggle-btn"
          aria-expanded={showPast}
          onClick={() => setShowPast((v) => !v)}
        >
          <span>
            {showPast
              ? `Masquer les ${pastCrossings.length} traversée${pastCrossings.length > 1 ? 's' : ''} passée${pastCrossings.length > 1 ? 's' : ''}`
              : `Afficher les ${pastCrossings.length} traversée${pastCrossings.length > 1 ? 's' : ''} passée${pastCrossings.length > 1 ? 's' : ''}`}
          </span>
          <ChevronDownIcon rotated={showPast} />
        </button>
      )}

      <ul className="sailing-list">
        {hasCollapsedPast && showPast && pastCrossings.map(renderRow)}
        {displayedUpcoming.map(renderRow)}
      </ul>
    </section>
  );
}
