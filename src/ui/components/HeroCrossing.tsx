import { formatDeltaFromHw } from '../../engine/quay/evaluate';
import type { EvaluatedCrossing } from '../../engine/types';
import { StatusGlyph } from './Icons';
import { PierDiagram } from './PierDiagram';

interface HeroCrossingProps {
  crossing: EvaluatedCrossing;
  isNextUpcoming: boolean;
  isToday: boolean;
  nowTsSec: number;
  onOpenFeedback: (crossingId: string) => void;
}

function formatCountdown(depTs: number, nowTs: number): string {
  const diffMin = Math.round((depTs - nowTs) / 60);
  if (diffMin < -1) return 'Départ passé';
  if (diffMin <= 1) return 'Départ imminent';
  if (diffMin < 60) return `Dans ${diffMin} min`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m === 0 ? `Dans ${h} h` : `Dans ${h} h ${String(m).padStart(2, '0')}`;
}

export function HeroCrossing({
  crossing,
  isNextUpcoming,
  isToday,
  nowTsSec,
  onOpenFeedback,
}: HeroCrossingProps) {
  const isFromRoscoff = crossing.direction === 'roscoff-to-batz';

  const kicker = isNextUpcoming
    ? 'Prochain départ'
    : isToday
      ? 'Traversée sélectionnée'
      : 'Traversée sélectionnée';

  const rightMeta = isToday
    ? formatCountdown(crossing.departure.ts, nowTsSec)
    : isFromRoscoff
      ? 'Roscoff → Île de Batz'
      : 'Île de Batz → Roscoff';

  const verdictTitle =
    crossing.status === 'vieux-port'
      ? 'VIEUX PORT'
      : crossing.status === 'estacade'
        ? "BOUT DE L'ESTACADE"
        : 'ZONE LIMITE';

  const walkTag =
    crossing.status === 'vieux-port'
      ? 'Quai Neuf · 0 min'
      : crossing.status === 'estacade'
        ? '590 m · +10 min'
        : 'Bascule proche · ±20 min';

  return (
    <section
      className="hero-sheet"
      data-status={crossing.status}
      aria-label="Décision quai pour la traversée sélectionnée"
    >
      <div className="hero-top">
        <span className="hero-kicker">{kicker}</span>
        <span className="hero-countdown">{rightMeta}</span>
      </div>

      <div className="hero-body">
        <div className="hero-time-row">
          <span className="hero-time-primary tnum">{crossing.departure.timeLabel}</span>
          <span className="hero-time-secondary tnum">
            {isFromRoscoff
              ? `Arrivée Batz ~${crossing.arrival.timeLabel}`
              : `Arrivée Roscoff ~${crossing.arrival.timeLabel}`}
          </span>
        </div>

        <div className="hero-verdict">
          <StatusGlyph status={crossing.status} />
          <h2 className="hero-verdict-title">{verdictTitle}</h2>
          <span className="hero-walk-tag">{walkTag}</span>
        </div>

        <div className="hero-action-box">
          {isFromRoscoff ? (
            crossing.status === 'vieux-port' ? (
              <>
                Embarquement direct au Quai Neuf. Présentez-vous vers{' '}
                <strong>{crossing.leaveOldPortByLabel}</strong>.
              </>
            ) : crossing.status === 'estacade' ? (
              <>
                Quittez le Vieux Port avant <strong>{crossing.leaveOldPortByLabel}</strong> pour
                marcher les 590 m de l’estacade.
              </>
            ) : (
              <>
                Proche de la bascule. Soyez au Vieux Port à{' '}
                <strong>{crossing.leaveOldPortByLabel}</strong> pour avoir le temps de gagner
                l’estacade si besoin.
              </>
            )
          ) : crossing.status === 'vieux-port' ? (
            <>
              Débarquement prévu au Vieux Port (Quai Neuf) vers{' '}
              <strong>{crossing.arrival.timeLabel}</strong>.
            </>
          ) : crossing.status === 'estacade' ? (
            <>
              Débarquement prévu au bout de l’estacade vers{' '}
              <strong>{crossing.arrival.timeLabel}</strong> (+10 min à pied vers le Vieux Port).
            </>
          ) : (
            <>
              Débarquement incertain vers <strong>{crossing.arrival.timeLabel}</strong> — prévoyez
              potentiellement 10 min de marche sur l’estacade.
            </>
          )}
        </div>

        <PierDiagram status={crossing.status} direction={crossing.direction} />
      </div>

      <div className="hero-telemetry">
        <span>
          PM {crossing.nearestHwTimeLabel} · {formatDeltaFromHw(crossing.deltaFromHwMin)} · h ={' '}
          {crossing.waterHeightMeters.toFixed(2).replace('.', ',')} m
        </span>
        <button
          type="button"
          className="hero-telemetry-btn"
          onClick={() => onOpenFeedback(crossing.id)}
        >
          Signaler le quai réel
        </button>
      </div>
    </section>
  );
}
