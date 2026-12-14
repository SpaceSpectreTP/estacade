import { useState } from 'react';
import { buildFeedbackMessage, formatDeltaFromHw } from '../../engine/quay/evaluate';
import type { EvaluatedCrossing, NoEstacadeAdvice, QuayId } from '../../engine/types';
import { ChevronDownIcon, ShareIcon, StatusGlyph } from './Icons';

interface SailingListProps {
  crossings: EvaluatedCrossing[];
  selectedId: string | null;
  expandedId: string | null;
  isToday: boolean;
  isPastDate: boolean;
  nowTsSec: number;
  advice: NoEstacadeAdvice | null;
  onSelectAndToggle: (crossing: EvaluatedCrossing) => void;
  onJumpToCrossing: (crossing: EvaluatedCrossing) => void;
}

export function SailingList({
  crossings,
  selectedId,
  expandedId,
  isToday,
  isPastDate,
  nowTsSec,
  advice,
  onSelectAndToggle,
  onJumpToCrossing,
}: SailingListProps) {
  const [showPast, setShowPast] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<{ id: string; text: string } | null>(null);

  const active = crossings.filter((c) => !c.cancelled);
  const vpCount = active.filter((c) => c.status === 'vieux-port').length;
  const estCount = active.filter((c) => c.status === 'estacade').length;
  const limCount = active.filter((c) => c.status === 'limite').length;

  // Split past vs upcoming on Today so upcoming choices appear immediately above the fold
  const pastCrossings = isToday ? crossings.filter((c) => c.departure.ts < nowTsSec) : [];
  const upcomingCrossings = isToday ? crossings.filter((c) => c.departure.ts >= nowTsSec) : crossings;
  const hasCollapsedPast = isToday && pastCrossings.length > 0 && upcomingCrossings.length > 0;

  async function sendFeedback(crossing: EvaluatedCrossing, observed: QuayId) {
    const text = buildFeedbackMessage(crossing, observed);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Estacade · Retour terrain',
          text,
        });
        setFeedbackToast({
          id: crossing.id,
          text: 'Partage ouvert — envoyez-le dans notre conversation.',
        });
        return;
      }
    } catch {
      // Fall back to clipboard
    }

    try {
      await navigator.clipboard.writeText(text);
      setFeedbackToast({
        id: crossing.id,
        text: 'Constat copié — collez-le dans notre conversation.',
      });
    } catch {
      setFeedbackToast({ id: crossing.id, text });
    }
  }

  const summaryParts = [
    `${vpCount} Vieux Port`,
    `${estCount} longue jetée`,
    ...(limCount > 0 ? [`${limCount} incertain${limCount > 1 ? 's' : ''}`] : []),
  ];

  function renderRow(c: EvaluatedCrossing) {
    const isPast = isPastDate || (isToday && c.departure.ts < nowTsSec);
    // Only allow field reporting on crossings that have already departed (or within 5 min of departure)
    const canReportObservation = isPastDate || (isToday && nowTsSec >= c.departure.ts - 5 * 60);
    const isSelected = c.id === selectedId;
    const isExpanded = c.id === expandedId && !c.cancelled;
    const isFromRoscoff = c.direction === 'roscoff-to-batz';

    const statusLabel =
      c.status === 'vieux-port'
        ? 'Vieux Port'
        : c.status === 'estacade'
          ? 'Longue jetée'
          : 'Quai incertain';

    const badgeText =
      c.status === 'vieux-port'
        ? 'Sans marche'
        : c.status === 'estacade'
          ? '+10 min'
          : 'Incertain';

    const subLine = c.cancelled
      ? c.cancelReason ?? 'Annulé'
      : isFromRoscoff
        ? c.status === 'vieux-port'
          ? `Quai Neuf vers ${c.leaveOldPortByLabel}`
          : c.status === 'limite'
            ? `Au quai à ${c.leaveOldPortByLabel} (marge)`
            : `Partir avant ${c.leaveOldPortByLabel}`
        : c.status === 'vieux-port'
          ? `Vieux Port ~${c.vieuxPortArrivalMinLabel}`
          : c.status === 'estacade'
            ? `Vieux Port ~${c.vieuxPortArrivalMinLabel}`
            : `Vieux Port ${c.vieuxPortArrivalMinLabel}–${c.vieuxPortArrivalMaxLabel}`;

    return (
      <li key={c.id} className="sailing-item" id={`crossing-${c.id}`}>
        <button
          type="button"
          className="sailing-row-btn"
          data-selected={isSelected}
          data-past={isPast}
          data-cancelled={c.cancelled}
          aria-expanded={isExpanded}
          disabled={c.cancelled}
          onClick={() => onSelectAndToggle(c)}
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
                <span className="metric-label">Écart pleine mer</span>
                <span className="metric-value">{formatDeltaFromHw(c.deltaFromHwMin)}</span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Hauteur estimée</span>
                <span className="metric-value">
                  {c.waterHeightMeters.toFixed(1).replace('.', ',')} m
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Pleine mer (coef.)</span>
                <span className="metric-value">
                  {c.nearestHwTimeLabel} (≈ {c.nearestHwCoeff})
                </span>
              </div>
            </div>

            {canReportObservation && (
              <div className="feedback-block">
                <p className="feedback-prompt">
                  <strong>Vous avez pris ce bateau ?</strong> Où avez-vous{' '}
                  {isFromRoscoff ? 'embarqué' : 'débarqué'} à Roscoff ? (prépare un message à
                  envoyer pour affiner le seuil)
                </p>
                <div className="feedback-actions">
                  <button
                    type="button"
                    className="feedback-btn"
                    onClick={() => void sendFeedback(c, 'vieux-port')}
                  >
                    <ShareIcon />
                    Vieux Port
                  </button>
                  <button
                    type="button"
                    className="feedback-btn"
                    onClick={() => void sendFeedback(c, 'estacade')}
                  >
                    <ShareIcon />
                    Longue jetée
                  </button>
                </div>
                {feedbackToast?.id === c.id && (
                  <div className="feedback-toast" role="status">
                    {feedbackToast.text}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </li>
    );
  }

  const displayedUpcoming = upcomingCrossings.length > 0 ? upcomingCrossings : crossings;

  return (
    <section className="section-block" aria-label="Traversées du jour">
      <div className="section-header">
        <h2 className="section-title">
          {isToday && upcomingCrossings.length > 0 ? 'Prochains bateaux' : 'Traversées du jour'}
        </h2>
        <span className="section-summary">{summaryParts.join(' · ')}</span>
      </div>

      {advice && advice.kind === 'later-vieux-port' && advice.crossing && (
        <button
          type="button"
          className="advice-strip"
          data-kind="later-vieux-port"
          onClick={() => onJumpToCrossing(advice.crossing!)}
        >
          <span>
            Premier départ sans longue jetée :{' '}
            <strong className="mono">{advice.crossing.departure.timeLabel}</strong> (Vieux Port)
          </span>
          <span className="advice-cta">Voir →</span>
        </button>
      )}

      {advice && advice.kind === 'only-uncertain' && advice.crossing && (
        <div className="advice-strip" data-kind="only-uncertain">
          <span>
            Attendre <strong className="mono">{advice.crossing.departure.timeLabel}</strong> ne
            garantit pas d’éviter la longue jetée (quai incertain).
          </span>
        </div>
      )}

      {advice && advice.kind === 'none-today' && (
        <div className="advice-strip" data-kind="none-today">
          <span>Aucun départ garanti au Vieux Port sur le reste de la journée.</span>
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
              : `Voir les ${pastCrossings.length} traversée${pastCrossings.length > 1 ? 's' : ''} passée${pastCrossings.length > 1 ? 's' : ''} (signaler un quai)`}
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
