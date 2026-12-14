import { ROSCOFF_BATZ_CONFIG } from '../../config/roscoff-batz';
import type { EvaluatedCrossing } from '../../engine/types';
import { ExternalLinkIcon, StatusGlyph } from './Icons';

interface HeroCrossingProps {
  crossing: EvaluatedCrossing;
  isNextUpcoming: boolean;
  isToday: boolean;
  nowTsSec: number;
  cancelledMorningNotice: string | null;
}

function formatDurationMinutes(totalMin: number): string {
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`;
}

function buildActionCountdown(
  crossing: EvaluatedCrossing,
  nowTsSec: number,
): { label: string; urgent: boolean } {
  const depMin = Math.round((crossing.departure.ts - nowTsSec) / 60);
  if (depMin < -1) return { label: 'Départ passé', urgent: false };
  if (depMin <= 1) return { label: 'Départ imminent', urgent: true };

  // On Roscoff -> Batz, surface the ACTUAL time left before leaving/reaching the Vieux Port
  if (crossing.direction === 'roscoff-to-batz' && crossing.leaveOldPortByTs !== null) {
    const actionMin = Math.round((crossing.leaveOldPortByTs - nowTsSec) / 60);
    if (actionMin <= 0) {
      return {
        label: `Partez maintenant · bateau dans ${formatDurationMinutes(depMin)}`,
        urgent: true,
      };
    }
    if (actionMin <= 45) {
      const verb =
        crossing.status === 'estacade'
          ? 'Quitter le Vieux Port dans'
          : crossing.status === 'limite'
            ? 'Être au Vieux Port dans'
            : 'Départ dans';
      const val = crossing.status === 'vieux-port' ? depMin : actionMin;
      return {
        label: `${verb} ${formatDurationMinutes(val)}`,
        urgent: crossing.status !== 'vieux-port' && actionMin <= 15,
      };
    }
  }

  return { label: `Départ dans ${formatDurationMinutes(depMin)}`, urgent: false };
}

export function HeroCrossing({
  crossing,
  isNextUpcoming,
  isToday,
  nowTsSec,
  cancelledMorningNotice,
}: HeroCrossingProps) {
  const isFromRoscoff = crossing.direction === 'roscoff-to-batz';

  const kicker = isNextUpcoming ? 'Prochain bateau' : 'Traversée sélectionnée';
  const countdown = isToday ? buildActionCountdown(crossing, nowTsSec) : null;

  const verdictTitle =
    crossing.status === 'vieux-port'
      ? 'Vieux Port'
      : crossing.status === 'estacade'
        ? 'Longue jetée (estacade)'
        : 'Quai incertain';

  const walkTag =
    crossing.status === 'vieux-port'
      ? 'Sans longue jetée'
      : crossing.status === 'estacade'
        ? '590 m · ~10 min à pied'
        : '0 ou 10 min de marche';

  const vieuxPortArrivalLabel =
    crossing.vieuxPortArrivalMinLabel && crossing.vieuxPortArrivalMaxLabel
      ? crossing.vieuxPortArrivalMinLabel === crossing.vieuxPortArrivalMaxLabel
        ? `~${crossing.vieuxPortArrivalMinLabel}`
        : `${crossing.vieuxPortArrivalMinLabel}–${crossing.vieuxPortArrivalMaxLabel}`
      : null;

  const mapUrl =
    crossing.status === 'vieux-port'
      ? ROSCOFF_BATZ_CONFIG.mapsUrl.vieuxPort
      : ROSCOFF_BATZ_CONFIG.mapsUrl.estacade;

  return (
    <section
      className="hero-sheet"
      data-status={crossing.status}
      aria-label="Quai prévu pour la traversée sélectionnée"
    >
      {cancelledMorningNotice && (
        <div className="hero-notice-bar">
          <strong>{cancelledMorningNotice}</strong>
        </div>
      )}

      <div className="hero-top">
        <span className="hero-kicker">{kicker}</span>
        <span className="hero-countdown" data-urgent={countdown?.urgent ? 'true' : undefined}>
          {countdown
            ? countdown.label
            : isFromRoscoff
              ? 'Roscoff → Île de Batz'
              : 'Île de Batz → Roscoff'}
        </span>
      </div>

      <div className="hero-body">
        <div className="hero-time-row">
          <span className="hero-time-primary tnum">{crossing.departure.timeLabel}</span>
          <span className="hero-time-secondary">
            {isFromRoscoff ? (
              <>
                Arrivée Batz <strong>~{crossing.arrival.timeLabel}</strong>
              </>
            ) : (
              <>
                Au Vieux Port <strong>{vieuxPortArrivalLabel}</strong>
              </>
            )}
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
                <span className="hero-action-lead">
                  Présentez-vous au Vieux Port vers <strong>{crossing.leaveOldPortByLabel}</strong>
                </span>
                Embarquement direct au Quai Neuf, pas de longue jetée à marcher.
              </>
            ) : crossing.status === 'estacade' ? (
              <>
                <span className="hero-action-lead">
                  Quittez le Vieux Port avant <strong>{crossing.leaveOldPortByLabel}</strong>
                </span>
                590 m de passerelle jusqu’au bout de la jetée (~10 min, comptez 15 min chargé ou en
                poussette).
              </>
            ) : (
              <>
                <span className="hero-action-lead">
                  Soyez au Vieux Port à <strong>{crossing.leaveOldPortByLabel}</strong>
                </span>
                Marée proche de la bascule : prévoyez la marge pour rejoindre la longue jetée si
                besoin (vérifiez sur place).
              </>
            )
          ) : crossing.status === 'vieux-port' ? (
            <>
              <span className="hero-action-lead">
                Débarquement direct au Vieux Port vers <strong>{crossing.arrival.timeLabel}</strong>
              </span>
              Pas de longue jetée à marcher à l’arrivée à Roscoff.
            </>
          ) : crossing.status === 'estacade' ? (
            <>
              <span className="hero-action-lead">
                Débarquement au bout de la jetée vers <strong>{crossing.arrival.timeLabel}</strong>
              </span>
              Comptez ~10 min de marche : vous serez au Vieux Port vers{' '}
              <strong className="mono">{crossing.vieuxPortArrivalMinLabel}</strong>.
            </>
          ) : (
            <>
              <span className="hero-action-lead">
                Débarquement incertain vers <strong>{crossing.arrival.timeLabel}</strong>
              </span>
              Arrivée au Vieux Port entre{' '}
              <strong className="mono">
                {crossing.vieuxPortArrivalMinLabel} et {crossing.vieuxPortArrivalMaxLabel}
              </strong>{' '}
              selon le quai utilisé.
            </>
          )}
        </div>
      </div>

      <div className="hero-practical">
        <div className="hero-practical-links">
          <a className="inline-link" href={mapUrl} target="_blank" rel="noopener noreferrer">
            Plan du quai
            <ExternalLinkIcon />
          </a>
          <a
            className="inline-link"
            href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Quai estimé · Compagnie
            <ExternalLinkIcon />
          </a>
        </div>
        {isFromRoscoff && crossing.status !== 'vieux-port' && (
          <span className="ticket-tip">Billet avant de marcher · pas de CB à bord</span>
        )}
      </div>
    </section>
  );
}
