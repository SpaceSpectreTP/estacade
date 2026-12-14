import { useEffect, useMemo, useState } from 'react';
import { ROSCOFF_BATZ_CONFIG } from '../config/roscoff-batz';
import { evaluateDay, findNextCrossing } from '../engine/quay/evaluate';
import { addCalendarDays, formatParisDateISO, isValidCalendarDate } from '../engine/time/paris';
import type { Direction, EvaluatedCrossing } from '../engine/types';
import { DateBar } from './components/DateBar';
import { DayRibbon } from './components/DayRibbon';
import { HeroCrossing } from './components/HeroCrossing';
import { ExternalLinkIcon } from './components/Icons';
import { MethodDrawer } from './components/MethodDrawer';
import { SailingList } from './components/SailingList';

const STORAGE_DIR_KEY = 'estacade:direction';

function readInitialParams(): {
  direction: Direction;
  date: string | null;
  overrideNowSec: number | null;
} {
  const params = new URLSearchParams(window.location.search);

  let direction: Direction = 'roscoff-to-batz';
  const dirParam = params.get('dir');
  if (dirParam === 'batz' || dirParam === 'batz-to-roscoff') {
    direction = 'batz-to-roscoff';
  } else if (dirParam === 'roscoff' || dirParam === 'roscoff-to-batz') {
    direction = 'roscoff-to-batz';
  } else {
    try {
      const saved = window.localStorage.getItem(STORAGE_DIR_KEY);
      if (saved === 'batz-to-roscoff' || saved === 'roscoff-to-batz') {
        direction = saved;
      }
    } catch {
      // ignore storage errors in private browsing
    }
  }

  const dateParam = params.get('date');
  const date = dateParam && isValidCalendarDate(dateParam) ? dateParam : null;

  // Require an explicit ISO timezone (Z or +/-HH:MM) and a sane year range to stay host-TZ independent
  const nowParam = params.get('now');
  let overrideNowSec: number | null = null;
  if (nowParam && /(?:Z|[+-]\d{2}:\d{2})$/.test(nowParam)) {
    const parsedMs = Date.parse(nowParam);
    const minMs = Date.UTC(2020, 0, 1);
    const maxMs = Date.UTC(2035, 11, 31);
    if (!Number.isNaN(parsedMs) && parsedMs >= minMs && parsedMs <= maxMs) {
      overrideNowSec = Math.floor(parsedMs / 1000);
    }
  }

  return { direction, date, overrideNowSec };
}

export function App() {
  const initial = useMemo(() => readInitialParams(), []);
  const [nowTsSec, setNowTsSec] = useState<number>(
    () => initial.overrideNowSec ?? Math.floor(Date.now() / 1000),
  );
  const todayStr = formatParisDateISO(nowTsSec);

  const [direction, setDirection] = useState<Direction>(initial.direction);
  // null = follow live Europe/Paris date automatically across midnight
  const [selectedDate, setSelectedDate] = useState<string | null>(() =>
    initial.date && initial.date !== todayStr ? initial.date : null,
  );
  const dateStr = selectedDate ?? todayStr;
  const [manualSelectedId, setManualSelectedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showMethod, setShowMethod] = useState<boolean>(false);
  const [shareCopied, setShareCopied] = useState<boolean>(false);

  // Tick real clock every 30s unless pinned via ?now=...
  useEffect(() => {
    if (initial.overrideNowSec !== null) return;
    const timer = window.setInterval(() => {
      setNowTsSec(Math.floor(Date.now() / 1000));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [initial.overrideNowSec]);

  // Persist direction & keep URL shareable cleanly
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_DIR_KEY, direction);
    } catch {
      // ignore
    }
    const url = new URL(window.location.href);
    url.searchParams.set('dir', direction === 'batz-to-roscoff' ? 'batz' : 'roscoff');
    if (selectedDate !== null && selectedDate !== todayStr) {
      url.searchParams.set('date', selectedDate);
    } else {
      url.searchParams.delete('date');
    }
    window.history.replaceState({}, '', url.toString());
  }, [direction, selectedDate, todayStr]);

  const day = useMemo(
    () => evaluateDay(dateStr, direction, ROSCOFF_BATZ_CONFIG),
    [dateStr, direction],
  );

  const isToday = dateStr === todayStr;
  const nextUpcoming = useMemo(
    () => (isToday ? findNextCrossing(day.crossings, nowTsSec) : null),
    [day.crossings, isToday, nowTsSec],
  );

  const firstActive = useMemo(
    () => day.crossings.find((c) => !c.cancelled) ?? null,
    [day.crossings],
  );

  const activeCrossing: EvaluatedCrossing | null = useMemo(() => {
    if (manualSelectedId) {
      const found = day.crossings.find((c) => c.id === manualSelectedId && !c.cancelled);
      if (found) return found;
    }
    if (isToday) return nextUpcoming;
    return firstActive;
  }, [day.crossings, firstActive, isToday, manualSelectedId, nextUpcoming]);

  function handleChangeDirection(nextDir: Direction) {
    setDirection(nextDir);
    setManualSelectedId(null);
    setExpandedId(null);
  }

  function handleChangeDate(nextDate: string) {
    if (!isValidCalendarDate(nextDate)) return;
    setSelectedDate(nextDate === todayStr ? null : nextDate);
    setManualSelectedId(null);
    setExpandedId(null);
  }

  function handleSelectAndToggleRow(c: EvaluatedCrossing) {
    if (c.cancelled) return;
    setManualSelectedId(c.id);
    setExpandedId((prev) => (prev === c.id ? null : c.id));
  }

  function handleOpenFeedback(crossingId: string) {
    setManualSelectedId(crossingId);
    setExpandedId(crossingId);
    window.setTimeout(() => {
      document.getElementById(`crossing-${crossingId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 30);
  }

  async function handleShareLink() {
    const url = window.location.href;
    const title = `Estacade · ${
      direction === 'roscoff-to-batz' ? 'Roscoff → Île de Batz' : 'Île de Batz → Roscoff'
    } (${dateStr})`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore cancelled share
    }
  }

  const tomorrowStr = addCalendarDays(todayStr, 1);

  return (
    <div className="app-shell" data-app-ready="true">
      <header className="masthead">
        <div className="brand-group">
          <h1 className="brand-title">Estacade</h1>
          <span className="brand-meta">
            Roscoff ↔ Île de Batz<span className="brand-coords"> · 48°43′N 3°58′W</span>
          </span>
        </div>
        <button
          type="button"
          className="beta-pill"
          aria-expanded={showMethod}
          aria-controls="method-panel"
          onClick={() => setShowMethod((v) => !v)}
        >
          Bêta · Hiver {showMethod ? '−' : '?'}
        </button>
      </header>

      <div className="direction-toggle" role="group" aria-label="Sens de la traversée">
        <button
          type="button"
          className="direction-btn"
          aria-pressed={direction === 'roscoff-to-batz'}
          onClick={() => handleChangeDirection('roscoff-to-batz')}
        >
          <span className="direction-main">Départ Roscoff</span>
          <span className="direction-sub">→ Île de Batz</span>
        </button>
        <button
          type="button"
          className="direction-btn"
          aria-pressed={direction === 'batz-to-roscoff'}
          onClick={() => handleChangeDirection('batz-to-roscoff')}
        >
          <span className="direction-main">Départ Batz</span>
          <span className="direction-sub">→ Roscoff (+15 min)</span>
        </button>
      </div>

      <DateBar
        dateStr={dateStr}
        todayStr={todayStr}
        minDate={day.verifiedRange.startDate}
        maxDate={day.verifiedRange.endDate}
        shareCopied={shareCopied}
        onChangeDate={handleChangeDate}
        onShareLink={() => void handleShareLink()}
      />

      {day.hasSpringTideWarning && (
        <div className="alert-strip" role="alert">
          <div className="alert-strip-body">
            <span className="alert-strip-title">
              Grande marée estimée (coef. ≈ {day.maxCoeff})
            </span>
            <span>
              À basse mer par fort coefficient, la compagnie peut avancer, retarder ou annuler
              certains départs.
            </span>
          </div>
          <a
            className="alert-link"
            href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Site officiel
            <ExternalLinkIcon />
          </a>
        </div>
      )}

      {day.exceptionNote && (
        <div className="alert-strip" role="alert">
          <div className="alert-strip-body">
            <span className="alert-strip-title">Modification signalée</span>
            <span>{day.exceptionNote}</span>
          </div>
        </div>
      )}

      {!day.inVerifiedPeriod ? (
        <section className="hero-empty">
          <h2 className="hero-empty-title">Hors période vérifiée</h2>
          <p className="hero-empty-text">
            Cette version bêta couvre uniquement la grille d’hiver vérifiée (du 15 octobre 2026 au
            31 mars 2027). Les horaires de printemps/été seront ajoutés dès publication confirmée.
          </p>
          <a
            className="primary-btn"
            href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Consulter vedettes-ile-de-batz.com
            <ExternalLinkIcon />
          </a>
        </section>
      ) : (
        <main>
          {activeCrossing ? (
            <HeroCrossing
              crossing={activeCrossing}
              isNextUpcoming={Boolean(nextUpcoming && activeCrossing.id === nextUpcoming.id)}
              isToday={isToday}
              nowTsSec={nowTsSec}
              onOpenFeedback={handleOpenFeedback}
            />
          ) : (
            <section className="hero-empty">
              <h2 className="hero-empty-title">Dernier bateau du jour parti</h2>
              <p className="hero-empty-text">
                Aucune autre traversée prévue aujourd’hui dans ce sens. Touchez une traversée
                ci-dessous ou consultez demain.
              </p>
              {tomorrowStr <= day.verifiedRange.endDate && (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => handleChangeDate(tomorrowStr)}
                >
                  Voir les départs de demain
                </button>
              )}
            </section>
          )}

          <DayRibbon
            day={day}
            direction={direction}
            selectedId={activeCrossing?.id ?? null}
            nowTsSec={nowTsSec}
            isToday={isToday}
          />

          <SailingList
            crossings={day.crossings}
            selectedId={activeCrossing?.id ?? null}
            expandedId={expandedId}
            isToday={isToday}
            nowTsSec={nowTsSec}
            onSelectAndToggle={handleSelectAndToggleRow}
          />
        </main>
      )}

      <footer className="app-footer">
        <p className="footer-disclaimer">
          Outil expérimental non officiel — les horaires et l’embarcadère réels restent décidés par
          les {ROSCOFF_BATZ_CONFIG.operator.name} (météo, grandes marées, travaux).
        </p>
        <div className="footer-links">
          <a
            className="official-link"
            href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Horaires &amp; alertes officiels
            <ExternalLinkIcon />
          </a>
          <button
            type="button"
            className="beta-pill"
            aria-expanded={showMethod}
            onClick={() => setShowMethod((v) => !v)}
          >
            {showMethod ? 'Masquer la méthode' : 'Méthode & précision SHOM'}
          </button>
        </div>

        {showMethod && <MethodDrawer />}
      </footer>
    </div>
  );
}
