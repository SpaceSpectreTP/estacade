import { ROSCOFF_BATZ_CONFIG } from '../../config/roscoff-batz';
import { getCrossingExposureNote } from '../../engine/live/weather';
import { formatSurgeCm } from '../../engine/quay/evaluate';
import type { EvaluatedCrossing, LiveWeatherSnapshot } from '../../engine/types';
import { ExternalLinkIcon, StatusGlyph } from './Icons';

/** Minimum minutes before departure still physically realistic to walk 590 m along the estacade. */
const MIN_WALKABLE_ESTACADE_MIN = 8;

interface HeroCrossingProps {
  crossing: EvaluatedCrossing;
  isNextUpcoming: boolean;
  isInTransit: boolean;
  isToday: boolean;
  nowTsSec: number;
  cancelledMorningNotice: string | null;
  weather: LiveWeatherSnapshot | null;
  nextAfterCurrent: EvaluatedCrossing | null;
  onSelectNext?: (crossing: EvaluatedCrossing) => void;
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
  isInTransit: boolean,
): { label: string; urgent: boolean; tooLateForEstacade: boolean } {
  if (isInTransit) {
    const arrMin = Math.round((crossing.arrival.ts - nowTsSec) / 60);
    if (arrMin <= 1) {
      return { label: 'Accostage à Roscoff imminent', urgent: true, tooLateForEstacade: false };
    }
    return {
      label: `Arrivée à Roscoff dans ${formatDurationMinutes(arrMin)}`,
      urgent: false,
      tooLateForEstacade: false,
    };
  }

  const depMin = Math.round((crossing.departure.ts - nowTsSec) / 60);
  if (depMin < -1) return { label: 'Départ passé', urgent: false, tooLateForEstacade: false };
  if (depMin <= 1) return { label: 'Départ imminent', urgent: true, tooLateForEstacade: false };

  // On Roscoff -> Batz, surface the ACTUAL time left before leaving/reaching the Vieux Port
  if (crossing.direction === 'roscoff-to-batz' && crossing.leaveOldPortByTs !== null) {
    if (crossing.status === 'estacade' && depMin < MIN_WALKABLE_ESTACADE_MIN) {
      return {
        label: `Trop tard depuis le Vieux Port · départ dans ${formatDurationMinutes(depMin)}`,
        urgent: true,
        tooLateForEstacade: true,
      };
    }

    const actionMin = Math.round((crossing.leaveOldPortByTs - nowTsSec) / 60);
    if (actionMin <= 0) {
      return {
        label:
          crossing.status === 'limite' && depMin < MIN_WALKABLE_ESTACADE_MIN
            ? `Juste pour la jetée · départ dans ${formatDurationMinutes(depMin)}`
            : `Partez maintenant · bateau dans ${formatDurationMinutes(depMin)}`,
        urgent: true,
        tooLateForEstacade: false,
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
        tooLateForEstacade: false,
      };
    }
  }

  return {
    label: `Départ dans ${formatDurationMinutes(depMin)}`,
    urgent: false,
    tooLateForEstacade: false,
  };
}

export function HeroCrossing({
  crossing,
  isNextUpcoming,
  isInTransit,
  isToday,
  nowTsSec,
  cancelledMorningNotice,
  weather,
  nextAfterCurrent,
  onSelectNext,
}: HeroCrossingProps) {
  const isFromRoscoff = crossing.direction === 'roscoff-to-batz';

  const kicker = isInTransit
    ? 'Traversée en cours'
    : isNextUpcoming
      ? 'Prochain bateau'
      : 'Traversée sélectionnée';
  const countdown = isToday ? buildActionCountdown(crossing, nowTsSec, isInTransit) : null;

  const verdictTitle =
    crossing.status === 'vieux-port'
      ? 'Vieux Port'
      : crossing.status === 'estacade'
        ? 'Longue jetée (estacade)'
        : 'Quai à vérifier';

  const walkTag =
    crossing.status === 'vieux-port'
      ? 'Sans longue jetée'
      : crossing.status === 'estacade'
        ? '590 m · ~10 min à pied'
        : 'Prévoyez +10 min';

  const vieuxPortArrivalLabel =
    crossing.vieuxPortArrivalMinLabel && crossing.vieuxPortArrivalMaxLabel
      ? crossing.vieuxPortArrivalMinLabel === crossing.vieuxPortArrivalMaxLabel
        ? `~${crossing.vieuxPortArrivalMinLabel}`
        : `${crossing.vieuxPortArrivalMinLabel}–${crossing.vieuxPortArrivalMaxLabel}`
      : null;

  const mapUrl =
    crossing.status === 'vieux-port'
      ? ROSCOFF_BATZ_CONFIG.mapsUrl.vieuxPort
      : crossing.status === 'estacade'
        ? ROSCOFF_BATZ_CONFIG.mapsUrl.estacade
        : ROSCOFF_BATZ_CONFIG.mapsUrl.junction;

  const mapLabel = crossing.status === 'limite' ? 'Plan (pied des quais)' : 'Plan du quai';

  const exposureNote = getCrossingExposureNote(weather, crossing.roscoffEvalTs, crossing.status);
  const showSurgeTip =
    crossing.isLiveSurgeApplied && Math.abs(crossing.appliedSurgeMeters) >= 0.05;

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
            countdown?.tooLateForEstacade ? (
              <>
                <span className="hero-action-lead">
                  Trop court pour marcher les 590 m depuis le Vieux Port
                </span>
                Il faut environ 10 min à pied jusqu’au bout de la jetée (sauf si vous êtes déjà sur
                la passerelle).
                {nextAfterCurrent && onSelectNext && (
                  <button
                    type="button"
                    className="hero-next-link"
                    onClick={() => onSelectNext(nextAfterCurrent)}
                  >
                    Voir le bateau suivant ({nextAfterCurrent.departure.timeLabel})
                  </button>
                )}
              </>
            ) : crossing.status === 'vieux-port' ? (
              <>
                <span className="hero-action-lead">
                  Présentez-vous au Vieux Port vers <strong>{crossing.leaveOldPortByLabel}</strong>
                </span>
                Embarquement direct au Vieux Port (Quai Neuf), sans longue jetée à marcher.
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
                Marée proche du changement de quai : prévoyez la marge, on voit depuis le pied du
                Vieux Port où la vedette accoste.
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
                Quai proche du changement vers <strong>{crossing.arrival.timeLabel}</strong>
              </span>
              Arrivée au Vieux Port entre{' '}
              <strong className="mono">
                {crossing.vieuxPortArrivalMinLabel} et {crossing.vieuxPortArrivalMaxLabel}
              </strong>
              .{' '}
              {crossing.turnaroundCoupledNote ?? 'Le quai se confirme en approche de Roscoff.'}
            </>
          )}

          {exposureNote && (
            <span className="hero-exposure-line" data-severity={exposureNote.severity}>
              {exposureNote.text}
            </span>
          )}
        </div>
      </div>

      <div className="hero-practical">
        <div className="hero-practical-links">
          <a className="inline-link" href={mapUrl} target="_blank" rel="noopener noreferrer">
            {mapLabel}
            <ExternalLinkIcon />
          </a>
          <a
            className="inline-link"
            href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Compagnie
            <ExternalLinkIcon />
          </a>
        </div>
        {isFromRoscoff && crossing.status !== 'vieux-port' ? (
          <span className="ticket-tip">Billet avant de marcher · pas de CB à bord</span>
        ) : showSurgeTip ? (
          <span className="ticket-tip tnum">
            Hauteur ajustée en direct ({formatSurgeCm(crossing.appliedSurgeMeters)})
          </span>
        ) : null}
      </div>
    </section>
  );
}
