import { useState } from 'react';
import { buildFeedbackMessage, formatDeltaFromHw } from '../../engine/quay/evaluate';
import type { EvaluatedCrossing, QuayId } from '../../engine/types';
import { ChevronDownIcon, ShareIcon, StatusGlyph } from './Icons';

interface SailingListProps {
  crossings: EvaluatedCrossing[];
  selectedId: string | null;
  expandedId: string | null;
  isToday: boolean;
  nowTsSec: number;
  onSelectAndToggle: (crossing: EvaluatedCrossing) => void;
}

export function SailingList({
  crossings,
  selectedId,
  expandedId,
  isToday,
  nowTsSec,
  onSelectAndToggle,
}: SailingListProps) {
  const [feedbackToast, setFeedbackToast] = useState<{ id: string; text: string } | null>(null);

  const active = crossings.filter((c) => !c.cancelled);
  const vpCount = active.filter((c) => c.status === 'vieux-port').length;
  const estCount = active.filter((c) => c.status === 'estacade').length;
  const limCount = active.filter((c) => c.status === 'limite').length;

  async function sendFeedback(crossing: EvaluatedCrossing, observed: QuayId) {
    const text = buildFeedbackMessage(crossing, observed);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Estacade · Retour terrain',
          text,
        });
        setFeedbackToast({ id: crossing.id, text: 'Retour partagé — merci pour la calibration.' });
        return;
      }
    } catch {
      // Fall through to clipboard if share dialog was cancelled or unsupported
    }

    try {
      await navigator.clipboard.writeText(text);
      setFeedbackToast({
        id: crossing.id,
        text: 'Message copié — collez-le dans notre conversation.',
      });
    } catch {
      setFeedbackToast({ id: crossing.id, text });
    }
  }

  const summaryParts = [
    `${vpCount} Vieux Port`,
    `${estCount} Estacade`,
    ...(limCount > 0 ? [`${limCount} limite`] : []),
  ];

  return (
    <section className="section-block" aria-label="Liste des traversées du jour">
      <div className="section-header">
        <h2 className="section-title">Traversées du jour</h2>
        <span className="section-summary">{summaryParts.join(' · ')}</span>
      </div>

      <ul className="sailing-list">
        {crossings.map((c) => {
          const isPast = isToday && c.departure.ts < nowTsSec;
          const isSelected = c.id === selectedId;
          const isExpanded = c.id === expandedId && !c.cancelled;
          const isFromRoscoff = c.direction === 'roscoff-to-batz';

          const statusLabel =
            c.status === 'vieux-port'
              ? 'Vieux Port'
              : c.status === 'estacade'
                ? 'Estacade'
                : 'Zone limite';

          const badgeText =
            c.status === 'vieux-port'
              ? 'Quai Neuf'
              : c.status === 'estacade'
                ? '+10 min'
                : 'Limite';

          const subLine = c.cancelled
            ? c.cancelReason ?? 'Annulé'
            : isFromRoscoff
              ? c.status === 'vieux-port'
                ? `Présence quai ${c.leaveOldPortByLabel}`
                : c.status === 'limite'
                  ? `Vieux Port ${c.leaveOldPortByLabel} (marge)`
                  : `Quitter Vieux Port ${c.leaveOldPortByLabel}`
              : `Débarquement ~${c.arrival.timeLabel}`;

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
                        {c.waterHeightMeters.toFixed(2).replace('.', ',')} m
                      </span>
                    </div>
                    <div className="metric-box">
                      <span className="metric-label">Pleine mer (coef.)</span>
                      <span className="metric-value">
                        {c.nearestHwTimeLabel} (≈ {c.nearestHwCoeff})
                      </span>
                    </div>
                  </div>

                  <div className="feedback-block">
                    <p className="feedback-prompt">
                      {c.status === 'limite' ? (
                        <>
                          <strong>Traversée en zone limite :</strong> dites-nous où le bateau a
                          finalement accosté pour calibrer le vrai seuil de Roscoff.
                        </>
                      ) : (
                        <>
                          <strong>Retour terrain (bêta) :</strong> un écart constaté sur le quai ?
                          Envoyez-le en un geste.
                        </>
                      )}
                    </p>
                    <div className="feedback-actions">
                      <button
                        type="button"
                        className="feedback-btn"
                        onClick={() => void sendFeedback(c, 'vieux-port')}
                      >
                        <ShareIcon />
                        Était au Vieux Port
                      </button>
                      <button
                        type="button"
                        className="feedback-btn"
                        onClick={() => void sendFeedback(c, 'estacade')}
                      >
                        <ShareIcon />
                        Était à l’Estacade
                      </button>
                    </div>
                    {feedbackToast?.id === c.id && (
                      <div className="feedback-toast" role="status">
                        {feedbackToast.text}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
