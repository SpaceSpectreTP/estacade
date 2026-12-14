import harmonics from '../../config/roscoff-harmonics.json';
import { ROSCOFF_BATZ_CONFIG } from '../../config/roscoff-batz';
import { formatSurgeCm } from '../../engine/quay/evaluate';
import { formatParisTime } from '../../engine/time/paris';
import type { LiveFeedStatus, LiveSurgeObservation } from '../../engine/types';
import { ExternalLinkIcon } from './Icons';

interface MethodDrawerProps {
  liveSurge: LiveSurgeObservation | null;
  liveStatus: LiveFeedStatus;
}

export function MethodDrawer({ liveSurge, liveStatus }: MethodDrawerProps) {
  const v = harmonics.fit.validation;
  const c = harmonics.coefficientModel;

  return (
    <div className="method-panel" id="method-panel">
      <h3>Comment Estacade estime le quai (v2)</h3>
      <p>
        <strong>Seuil en hauteur d’eau réelle (~5,2 m) :</strong> l’accès au Vieux Port (Quai Neuf)
        dépend avant tout de la hauteur d’eau disponible et non seulement de l’horloge. Le
        changement de quai autour de 5 m à 5,2 m au-dessus du zéro hydrographique (documenté par la
        Région Bretagne et testé sur 799 traversées officielles des Vedettes : 681 décisions sans
        erreur et 118 cas prudemment classés « à vérifier ») intègre automatiquement le coefficient
        (morte-eau vs vive-eau) et l’asymétrie flot/jusant à Roscoff.
      </p>
      <p>
        <strong>Prudence asymétrique :</strong> rater un bateau coûte bien plus cher que prévoir
        10 min de marge. Estacade n’annonce <strong>Vieux Port</strong> que lorsque la probabilité
        dépasse 95 % ; autour du changement de quai, l’application signale <strong>À vérifier</strong>{' '}
        et conseille la marge de sécurité. Pour un retour <strong>Île de Batz → Roscoff</strong>,
        elle vérifie aussi si le départ retour suivant change de quai dans les 50 minutes.
      </p>
      <p>
        <strong>Marégraphe SHOM en direct :</strong> quand vous avez du réseau, Estacade lit la
        hauteur réelle mesurée au marégraphe de Roscoff (station REFMAR n°54, médiane sur au moins
        3 mesures récentes) pour corriger la surcote ou décote liée au vent et à la pression. Hors
        réseau, le calcul astronomique local reste 100 % autonome.
      </p>

      <div className="method-stats">
        <div className="metric-box">
          <span className="metric-label">Marégraphe Roscoff (n°54)</span>
          <span className="metric-value">
            {liveSurge && (liveStatus === 'live' || liveStatus === 'stale')
              ? `${liveSurge.observedHeightMeters.toFixed(2).replace('.', ',')} m (${formatSurgeCm(liveSurge.surgeMeters)}) · ${formatParisTime(liveSurge.observedAtTs)}`
              : 'Mode astronomique local'}
          </span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Modèle harmonique</span>
          <span className="metric-value">
            {harmonics.fit.constituentCount} ondes · 5 ans SHOM (2021–2025)
          </span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Précision heure PM (test)</span>
          <span className="metric-value">
            médiane {v.mareeInfoDec2026HwMedianMin.toFixed(1).replace('.', ',')} min (max{' '}
            {v.mareeInfoDec2026HwMaxMin.toFixed(1).replace('.', ',')} min)
          </span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Coefficient estimé</span>
          <span className="metric-value">± {c.maePoints.toFixed(1).replace('.', ',')} pts moy.</span>
        </div>
      </div>

      <p>
        <strong>Horaires :</strong> grille d’hiver officielle confirmée du{' '}
        <strong>15 octobre 2026 au 31 mars 2027</strong> (les départs de 07h45 de Batz et 08h30 de
        Roscoff sont annulés les dimanches et jours fériés). D’avril à décembre 2027, les horaires
        affichés reprennent à titre indicatif le dépliant officiel 2026. Tous les horaires sont
        affichés en heure de Paris (CET/CEST).
      </p>

      <p>
        <strong>Voir la position AIS en direct (liens externes) :</strong> deux vedettes de la
        flotte d’hiver émettent leur position AIS publique :{' '}
        {ROSCOFF_BATZ_CONFIG.liveSources.aisVessels.map((vessel, i) => (
          <span key={vessel.mmsi}>
            {i > 0 ? ' · ' : ''}
            <a
              className="inline-link"
              href={vessel.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {vessel.name}
              <ExternalLinkIcon />
            </a>
          </span>
        ))}
        . En cas de grande marée (coef. ≥ 100) ou de coup de vent, vérifiez auprès des{' '}
        {ROSCOFF_BATZ_CONFIG.operator.name} ({ROSCOFF_BATZ_CONFIG.operator.phone}).
      </p>

      <p>
        <strong>Astuce téléphone :</strong> ajoutez Estacade à votre écran d’accueil (Partager →
        Sur l’écran d’accueil) : polices, horaires et marées sont stockés localement et s’ouvrent
        instantanément même sans réseau sur la jetée ou sur le bateau. Données ouvertes SHOM / RONIM
        (Licence Ouverte Etalab 2.0) et vent Météo-France AROME HD via Open-Meteo. Aucun cookie,
        aucun pistage ni police tierce externe.
      </p>
    </div>
  );
}
