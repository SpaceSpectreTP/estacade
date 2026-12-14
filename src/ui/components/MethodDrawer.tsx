import harmonics from '../../config/roscoff-harmonics.json';
import { ROSCOFF_BATZ_CONFIG } from '../../config/roscoff-batz';

export function MethodDrawer() {
  const v = harmonics.fit.validation;
  const c = harmonics.coefficientModel;

  return (
    <div className="method-panel" id="method-panel">
      <h3>Comment est calculé le quai ? (v1 bêta)</h3>
      <p>
        <strong>Règle actuelle :</strong> Vieux Port (Quai Neuf) dans la fenêtre{' '}
        <strong>PM ± 3 h</strong>, et bout de l’estacade (590 m, +10 min à pied) en dehors. Une{' '}
        <strong>zone limite de ± 20 min</strong> encadre chaque bascule pour absorber l’imprécision
        d’étale, la surcote atmosphérique d’hiver et la décision du patron. Dans le sens{' '}
        <strong>Île de Batz → Roscoff</strong>, la marée est évaluée à l’heure d’arrivée estimée
        (départ + 15 min).
      </p>
      <p>
        <strong>Calibration terrain en cours :</strong> chaque signalement embarque l’écart à la
        pleine mer et la hauteur d’eau prédite <em>h(t)</em> afin de vérifier si la vraie bascule
        au Quai Neuf est strictement horaire ou liée à une hauteur d’eau (qui varie légèrement
        entre flot et jusant : en moyenne +30 cm à PM + 3 h par rapport à PM − 3 h).
      </p>

      <div className="method-stats">
        <div className="metric-box">
          <span className="metric-label">Source marées</span>
          <span className="metric-value">SHOM REFMAR n°54</span>
        </div>
        <div className="metric-box">
          <span className="metric-label">Ajustement harmonique</span>
          <span className="metric-value">
            {harmonics.fit.constituentCount} ondes · 5 ans (2021–2025)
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
        <strong>Grille horaires :</strong> période d’hiver officielle du{' '}
        <strong>15 octobre 2026 au 31 mars 2027</strong> (source :{' '}
        {ROSCOFF_BATZ_CONFIG.operator.name}). Les départs de 07h45 (Batz) et 08h30 (Roscoff) sont
        annulés les dimanches et jours fériés français (dont Noël, Jour de l’An et Lundi de
        Pâques). Tous les horaires sont forcés en heure de Paris (CET/CEST).
      </p>
      <p>
        <strong>Données ouvertes :</strong> hauteurs d’eau calculées localement à partir des
        observations validées du marégraphe de Roscoff (SHOM / RONIM, Licence Ouverte Etalab 2.0).
        Aucune donnée personnelle ni aucun cookie de suivi.
      </p>
    </div>
  );
}
