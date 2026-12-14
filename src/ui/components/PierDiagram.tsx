import type { Direction, QuayStatus } from '../../engine/types';

interface PierDiagramProps {
  status: QuayStatus;
  direction: Direction;
}

/**
 * Architectural plan schematic of Roscoff boarding/disembarkation:
 * Vieux Port (Quai Neuf) --- 590 m estacade --- Bout de l'estacade.
 * All colors strictly bound to CSS classes -> tokens.css (zero raw hex).
 */
export function PierDiagram({ status, direction }: PierDiagramProps) {
  const isVp = status === 'vieux-port';
  const isEst = status === 'estacade';
  const isLim = status === 'limite';

  const roleWord = direction === 'roscoff-to-batz' ? 'Embarquement' : 'Débarquement';

  return (
    <div className="pier-diagram-wrap">
      <svg
        className="pier-svg"
        viewBox="0 0 520 72"
        role="img"
        aria-label={`${roleWord} à Roscoff : ${
          isVp ? 'Vieux Port (Quai Neuf)' : isEst ? "Bout de l'estacade (590 m)" : 'Zone limite entre Vieux Port et Estacade'
        }`}
      >
        {/* Shoreline / Quai Neuf mass on left */}
        <path d="M0 14 H88 L100 28 V52 H0 Z" className="pier-land" />

        {/* Subtle water horizon line extending to open channel */}
        <line x1="100" y1="45" x2="520" y2="45" className="pier-water-line" />

        {/* Estacade pilings */}
        <line x1="158" y1="29" x2="158" y2="45" className="pier-piling" />
        <line x1="226" y1="29" x2="226" y2="45" className="pier-piling" />
        <line x1="294" y1="29" x2="294" y2="45" className="pier-piling" />
        <line x1="362" y1="29" x2="362" y2="45" className="pier-piling" />
        <line x1="430" y1="29" x2="430" y2="45" className="pier-piling" />

        {/* 590 m Estacade walkway deck */}
        <line
          x1="96"
          y1="28"
          x2="492"
          y2="28"
          className={isEst ? 'pier-deck-walk' : isLim ? 'pier-deck-limit' : 'pier-deck-idle'}
        />

        {/* Distance annotation centered cleanly above estacade */}
        <text x="294" y="17" textAnchor="middle" className="pier-text-muted">
          {isEst
            ? '590 m · +10 min à pied'
            : isLim
              ? '590 m · prévoir +10 min si estacade'
              : 'Estacade 590 m (non empruntée)'}
        </text>

        {/* Vieux Port (Quai Neuf) node */}
        <circle
          cx="88"
          cy="28"
          r={isVp ? 7 : isLim ? 6 : 5}
          className={isVp ? 'pier-node-vp' : isLim ? 'pier-node-lim' : 'pier-node-idle'}
        />

        {/* Bout de l'estacade node */}
        <rect
          x={isEst ? 486 : 488}
          y={isEst ? 22 : 24}
          width={isEst ? 12 : 8}
          height={isEst ? 12 : 8}
          className={isEst ? 'pier-node-est' : isLim ? 'pier-node-lim' : 'pier-node-idle'}
        />

        {/* Labels cleanly below the pier line on both ends (zero overlap) */}
        <text
          x="6"
          y="65"
          className={isVp ? 'pier-text-active-vp' : isLim ? 'pier-text-active-lim' : 'pier-text-main'}
        >
          Vieux Port · Quai Neuf (0 m)
        </text>

        <text
          x="514"
          y="65"
          textAnchor="end"
          className={isEst ? 'pier-text-active-est' : isLim ? 'pier-text-active-lim' : 'pier-text-main'}
        >
          Bout de l’estacade (590 m)
        </text>
      </svg>
    </div>
  );
}
