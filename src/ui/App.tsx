import { useEffect, useMemo, useState } from 'react';
import { ROSCOFF_BATZ_CONFIG } from '../config/roscoff-batz';
import {
  evaluateDay,
  findNextCrossing,
  getNoEstacadeAdvice,
  getTomorrowFirstCrossing,
} from '../engine/quay/evaluate';
import {
  addCalendarDays,
  formatParisDateISO,
  formatParisFrenchShortDate,
  isValidCalendarDate,
} from '../engine/time/paris';
import type { Direction, EvaluatedCrossing } from '../engine/types';
import { DateBar } from './components/DateBar';
import { DayRibbon } from './components/DayRibbon';
import { HeroCrossing } from './components/HeroCrossing';
import { ExternalLinkIcon } from './components/Icons';
import { MethodDrawer } from './components/MethodDrawer';
import { SailingList } from './components/SailingList';

const STORAGE_DIR_KEY = 'estacade:direction';
const PICKER_MIN_DATE = '2026-10-15';
const PICKER_MAX_DATE = '2027-12-31';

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
      // ignore storage errors
    }
  }

  const dateParam = params.get('date');
  const date = dateParam && isValidCalendarDate(dateParam) ? dateParam : null;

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

function formatOfMonthYearFrench(dateStr: string): string {
  const [y, m] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2027, (m ?? 1) - 1, 15));
  const label = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
  return /^[aeiouyâàéèêëîïôùû]/i.test(label) ? `d’${label}` : `de ${label}`;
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

  useEffect(() => {
    if (initial.overrideNowSec !== null) return;
    const timer = window.setInterval(() => {
      setNowTsSec(Math.floor(Date.now() / 1000));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [initial.overrideNowSec]);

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
  const isPastDate = dateStr < todayStr;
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

  // Explain suppressed Sunday / holiday first boat right inside the hero card!
  const cancelledMorningNotice = useMemo(() => {
    const firstCancelled = day.crossings.find((c) => c.cancelled);
    if (!firstCancelled || !firstActive) return null;
    // Show whenever viewing the first active boat of the day (or before it departs on Today)
    const relevantNow =
      !isToday || nowTsSec < firstActive.departure.ts;
    if (!relevantNow) return null;
    const reasonWord = day.holidayName
      ? day.isSunday
        ? `dimanche · ${day.holidayName}`
        : day.holidayName
      : 'dimanche';
    return `Pas de bateau à ${firstCancelled.departure.timeLabel} (${reasonWord}) · premier départ à ${firstActive.departure.timeLabel}`;
  }, [day.crossings, day.holidayName, day.isSunday, firstActive, isToday, nowTsSec]);

  // Comparative advice: can the user avoid the estacade by taking a later boat?
  const advice = useMemo(() => {
    if (!day.inVerifiedPeriod || !activeCrossing) return null;
    const fromTs = isToday ? nowTsSec : activeCrossing.departure.ts;
    return getNoEstacadeAdvice(day.crossings, activeCrossing, fromTs);
  }, [activeCrossing, day.crossings, day.inVerifiedPeriod, isToday, nowTsSec]);

  // Tomorrow preview when today's last boat has departed
  const tomorrowPreview = useMemo(() => {
    if (!isToday || !day.inVerifiedPeriod || nextUpcoming !== null) return null;
    return getTomorrowFirstCrossing(dateStr, direction, ROSCOFF_BATZ_CONFIG);
  }, [dateStr, day.inVerifiedPeriod, direction, isToday, nextUpcoming]);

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

  function handleJumpToCrossing(c: EvaluatedCrossing) {
    setManualSelectedId(c.id);
    setExpandedId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
  const isEveningFinished = isToday && day.inVerifiedPeriod && nextUpcoming === null && !manualSelectedId;

  return (
    <div className="app-shell" data-app-ready="true">
      <header className="masthead">
        <div className="brand-group">
          <h1 className="brand-title">Estacade</h1>
          <span className="brand-meta">Roscoff ↔ Île de Batz</span>
        </div>
        <button
          type="button"
          className="season-pill"
          aria-expanded={showMethod}
          aria-controls="method-panel"
          onClick={() => setShowMethod((v) => !v)}
        >
          Horaires d’hiver
        </button>
      </header>

      <div className="controls-stack">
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
            <span className="direction-sub">→ Roscoff</span>
          </button>
        </div>

        <DateBar
          dateStr={dateStr}
          todayStr={todayStr}
          minDate={PICKER_MIN_DATE}
          maxDate={PICKER_MAX_DATE}
          shareCopied={shareCopied}
          onChangeDate={handleChangeDate}
          onShareLink={() => void handleShareLink()}
        />
      </div>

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
            Compagnie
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
        <main className="workspace-grid" data-layout="out-of-period">
          <div className="slot-hero">
            <section className="hero-empty">
              <h2 className="hero-empty-title">
                Horaires {formatOfMonthYearFrench(dateStr)} non encore disponibles
              </h2>
              <p className="hero-empty-text">
                Estacade intègre actuellement les horaires d’hiver confirmés jusqu’au 31 mars 2027.
                Les fenêtres Vieux Port / longue jetée restent néanmoins calculées pour cette date.
              </p>
              <a
                className="primary-btn"
                href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Consulter les horaires officiels
                <ExternalLinkIcon />
              </a>
            </section>
          </div>
          <div className="slot-list">
            <DayRibbon
              day={day}
              direction={direction}
              selectedId={null}
              nowTsSec={nowTsSec}
              isToday={isToday}
            />
          </div>
        </main>
      ) : (
        <main className="workspace-grid">
          <div className="slot-hero">
            {activeCrossing ? (
              <HeroCrossing
                crossing={activeCrossing}
                isNextUpcoming={Boolean(nextUpcoming && activeCrossing.id === nextUpcoming.id)}
                isToday={isToday}
                nowTsSec={nowTsSec}
                cancelledMorningNotice={cancelledMorningNotice}
              />
            ) : (
              <section className="hero-empty">
                <h2 className="hero-empty-title">Dernier bateau du jour parti</h2>
                {tomorrowPreview ? (
                  <div
                    className="tomorrow-preview"
                    data-status={tomorrowPreview.crossing.status}
                  >
                    <span className="tomorrow-preview-kicker">
                      Demain ({formatParisFrenchShortDate(tomorrowPreview.date)}) · premier départ
                    </span>
                    <div className="tomorrow-preview-line">
                      <span className="tomorrow-preview-time">
                        {tomorrowPreview.crossing.departure.timeLabel}
                      </span>
                      <span>
                        {tomorrowPreview.crossing.status === 'vieux-port'
                          ? 'Vieux Port prévu · sans longue jetée'
                          : tomorrowPreview.crossing.status === 'estacade'
                            ? 'Longue jetée prévue (590 m · +10 min)'
                            : 'Quai incertain'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="hero-empty-text">
                    Aucune autre traversée prévue aujourd’hui dans ce sens.
                  </p>
                )}
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => handleChangeDate(tomorrowStr)}
                >
                  Voir toute la journée de demain
                </button>
              </section>
            )}
          </div>

          <div className="slot-list">
            <SailingList
              crossings={day.crossings}
              selectedId={activeCrossing?.id ?? null}
              expandedId={expandedId}
              isToday={isToday}
              isPastDate={isPastDate}
              nowTsSec={nowTsSec}
              advice={advice}
              onSelectAndToggle={handleSelectAndToggleRow}
              onJumpToCrossing={handleJumpToCrossing}
            />
          </div>

          {!isEveningFinished && (
            <div className="slot-ribbon">
              <DayRibbon
                day={day}
                direction={direction}
                selectedId={activeCrossing?.id ?? null}
                nowTsSec={nowTsSec}
                isToday={isToday}
              />
            </div>
          )}
        </main>
      )}

      <footer className="app-footer">
        <p className="footer-disclaimer">
          Outil indépendant non officiel — les horaires et le quai réels restent décidés par les{' '}
          {ROSCOFF_BATZ_CONFIG.operator.name} (météo, grandes marées, travaux).
        </p>
        <div className="footer-links">
          {day.inVerifiedPeriod && (
            <a
              className="official-link"
              href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Horaires &amp; alertes officiels
              <ExternalLinkIcon />
            </a>
          )}
          <button
            type="button"
            className="season-pill"
            aria-expanded={showMethod}
            onClick={() => setShowMethod((v) => !v)}
          >
            {showMethod ? 'Masquer l’explication' : 'Comment est estimé le quai ?'}
          </button>
        </div>

        {showMethod && <MethodDrawer />}
      </footer>
    </div>
  );
}
