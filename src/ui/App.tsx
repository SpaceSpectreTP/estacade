import { useEffect, useMemo, useState } from 'react';
import { ROSCOFF_BATZ_CONFIG } from '../config/roscoff-batz';
import {
  fetchLiveShomSurge,
  MAX_SHOM_OBS_AGE_SEC,
  readCachedShomSurge,
} from '../engine/live/shom';
import {
  fetchLiveWeather,
  readCachedWeather,
  WEATHER_CACHE_TTL_SEC,
} from '../engine/live/weather';
import {
  evaluateDay,
  findActiveOrNextCrossing,
  formatSurgeCm,
  getNoEstacadeAdvice,
  getTomorrowFirstCrossing,
} from '../engine/quay/evaluate';
import {
  addCalendarDays,
  formatParisDateISO,
  formatParisFrenchShortDate,
  formatParisTime,
  isValidCalendarDate,
} from '../engine/time/paris';
import type {
  Direction,
  EvaluatedCrossing,
  LiveFeedStatus,
  LiveSurgeObservation,
  LiveWeatherSnapshot,
} from '../engine/types';
import { DateBar } from './components/DateBar';
import { DayRibbon } from './components/DayRibbon';
import { HeroCrossing } from './components/HeroCrossing';
import { ExternalLinkIcon } from './components/Icons';
import { MethodDrawer } from './components/MethodDrawer';
import { SailingList } from './components/SailingList';

const STORAGE_DIR_KEY = 'estacade:direction';
const PICKER_MIN_DATE = '2026-10-15';
const PICKER_MAX_DATE = '2027-12-31';
const LIVE_POLL_INTERVAL_MS = 5 * 60 * 1000;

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

  // Live SHOM REFMAR 54 surge + Open-Meteo AROME HD wind (progressive enhancement; 100% offline-capable)
  const [liveSurge, setLiveSurge] = useState<LiveSurgeObservation | null>(() =>
    initial.overrideNowSec === null ? readCachedShomSurge(Math.floor(Date.now() / 1000)) : null,
  );
  const [liveStatus, setLiveStatus] = useState<LiveFeedStatus>(() => {
    if (initial.overrideNowSec !== null) return 'offline';
    const cached = readCachedShomSurge(Math.floor(Date.now() / 1000));
    return cached ? 'stale' : 'loading';
  });
  const [weather, setWeather] = useState<LiveWeatherSnapshot | null>(() =>
    initial.overrideNowSec === null ? readCachedWeather(Math.floor(Date.now() / 1000)) : null,
  );

  useEffect(() => {
    if (initial.overrideNowSec !== null) return;
    const timer = window.setInterval(() => {
      setNowTsSec(Math.floor(Date.now() / 1000));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [initial.overrideNowSec]);

  useEffect(() => {
    // Deterministic replay mode (?now=...) stays strictly astronomical without hitting live feeds
    if (initial.overrideNowSec !== null) return;

    let cancelled = false;

    async function refreshLive() {
      const ts = Math.floor(Date.now() / 1000);
      const [shomObs, weatherSnap] = await Promise.all([
        fetchLiveShomSurge(ts),
        fetchLiveWeather(
          ROSCOFF_BATZ_CONFIG.liveSources.latitude,
          ROSCOFF_BATZ_CONFIG.liveSources.longitude,
          ts,
        ),
      ]);
      if (cancelled) return;

      if (shomObs) {
        setLiveSurge(shomObs);
        const ageSec = ts - shomObs.observedAtTs;
        setLiveStatus(ageSec <= 20 * 60 ? 'live' : 'stale');
      } else {
        const cached = readCachedShomSurge(ts);
        if (cached && ts - cached.observedAtTs <= MAX_SHOM_OBS_AGE_SEC) {
          setLiveSurge(cached);
          setLiveStatus('stale');
        } else {
          setLiveSurge(null);
          setLiveStatus('offline');
        }
      }

      if (weatherSnap) {
        setWeather(weatherSnap);
      }
    }

    void refreshLive();

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshLive();
      }
    }, LIVE_POLL_INTERVAL_MS);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshLive();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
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

  const activeLiveSurge = useMemo(() => {
    if (!liveSurge) return null;
    if (nowTsSec - liveSurge.observedAtTs > MAX_SHOM_OBS_AGE_SEC) return null;
    return liveSurge;
  }, [liveSurge, nowTsSec]);

  // Also expire in-memory weather snapshot after TTL so an open tab never shows stale wind
  const activeWeather = useMemo(() => {
    if (!weather) return null;
    if (nowTsSec - weather.fetchedAtTs > WEATHER_CACHE_TTL_SEC) return null;
    return weather;
  }, [nowTsSec, weather]);

  const effectiveLiveStatus: LiveFeedStatus = useMemo(() => {
    if (liveStatus === 'loading') return 'loading';
    if (!activeLiveSurge) return 'offline';
    if (activeLiveSurge.fromCache || nowTsSec - activeLiveSurge.observedAtTs > 20 * 60) {
      return 'stale';
    }
    return 'live';
  }, [activeLiveSurge, liveStatus, nowTsSec]);

  const day = useMemo(
    () => evaluateDay(dateStr, direction, ROSCOFF_BATZ_CONFIG, undefined, activeLiveSurge),
    [activeLiveSurge, dateStr, direction],
  );

  const isToday = dateStr === todayStr;
  const isPastDate = dateStr < todayStr;
  const currentOrNext = useMemo(
    () =>
      isToday
        ? findActiveOrNextCrossing(day.crossings, nowTsSec, direction)
        : { crossing: null, inTransit: false },
    [day.crossings, direction, isToday, nowTsSec],
  );
  const nextUpcoming = currentOrNext.crossing;
  const inTransitId = currentOrNext.inTransit && currentOrNext.crossing ? currentOrNext.crossing.id : null;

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

  const isSelectedInTransit = Boolean(activeCrossing && inTransitId && activeCrossing.id === inTransitId);

  // Next active crossing right after the currently focused one (used when estacade is too late to walk)
  const nextAfterCurrent = useMemo(() => {
    if (!activeCrossing) return null;
    const idx = day.crossings.findIndex((c) => c.id === activeCrossing.id);
    if (idx === -1) return null;
    return day.crossings.slice(idx + 1).find((c) => !c.cancelled) ?? null;
  }, [activeCrossing, day.crossings]);

  const cancelledMorningNotice = useMemo(() => {
    const firstCancelled = day.crossings.find((c) => c.cancelled);
    if (!firstCancelled || !firstActive) return null;
    const relevantNow = !isToday || nowTsSec < firstActive.departure.ts;
    if (!relevantNow) return null;
    const reasonWord = day.holidayName
      ? day.isSunday
        ? `dimanche · ${day.holidayName}`
        : day.holidayName
      : 'dimanche';
    return `Pas de bateau à ${firstCancelled.departure.timeLabel} (${reasonWord}) · premier départ à ${firstActive.departure.timeLabel}`;
  }, [day.crossings, day.holidayName, day.isSunday, firstActive, isToday, nowTsSec]);

  const advice = useMemo(() => {
    if (!day.inVerifiedPeriod || !activeCrossing) return null;
    const fromTs = isToday ? nowTsSec : activeCrossing.departure.ts;
    return getNoEstacadeAdvice(day.crossings, activeCrossing, fromTs);
  }, [activeCrossing, day.crossings, day.inVerifiedPeriod, isToday, nowTsSec]);

  const tomorrowPreview = useMemo(() => {
    if (!isToday || !day.inVerifiedPeriod || nextUpcoming !== null) return null;
    return getTomorrowFirstCrossing(
      dateStr,
      direction,
      ROSCOFF_BATZ_CONFIG,
      undefined,
      activeLiveSurge,
    );
  }, [activeLiveSurge, dateStr, day.inVerifiedPeriod, direction, isToday, nextUpcoming]);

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

  function handleToggleMethodAndScroll(fromHeader: boolean) {
    setShowMethod((prev) => {
      const next = !prev;
      if (next && fromHeader) {
        window.requestAnimationFrame(() => {
          document.getElementById('method-panel')?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        });
      }
      return next;
    });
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
  const isEveningFinished =
    isToday && day.inVerifiedPeriod && nextUpcoming === null && !manualSelectedId;

  // Honest masthead telemetry pill: never claims "Live" on cached/stale/offline data
  const mastheadPill = useMemo(() => {
    if (isToday && initial.overrideNowSec === null) {
      if (effectiveLiveStatus === 'live' && activeLiveSurge) {
        const hFull = activeLiveSurge.observedHeightMeters.toFixed(2).replace('.', ',');
        const hShort = activeLiveSurge.observedHeightMeters.toFixed(1).replace('.', ',');
        const surgeStr = formatSurgeCm(activeLiveSurge.surgeMeters);
        return {
          state: 'live' as const,
          full: `Marégraphe live · ${hFull} m (${surgeStr})`,
          compact: `Eau ${hShort} m`,
        };
      }
      if (effectiveLiveStatus === 'stale' && activeLiveSurge) {
        const tLabel = formatParisTime(activeLiveSurge.observedAtTs);
        return {
          state: 'stale' as const,
          full: `Mesuré à ${tLabel}`,
          compact: `Màj ${tLabel}`,
        };
      }
      if (effectiveLiveStatus === 'loading') {
        return {
          state: 'loading' as const,
          full: 'Marégraphe…',
          compact: 'Marée…',
        };
      }
      return {
        state: 'offline' as const,
        full: 'Hors ligne · marée calculée',
        compact: 'Hors ligne',
      };
    }

    return {
      state: 'offline' as const,
      full: day.periodLabel ?? 'Calcul local',
      compact: day.periodShortLabel ?? 'Local',
    };
  }, [
    activeLiveSurge,
    day.periodLabel,
    day.periodShortLabel,
    effectiveLiveStatus,
    initial.overrideNowSec,
    isToday,
  ]);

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
          data-live={mastheadPill.state}
          aria-expanded={showMethod}
          aria-controls="method-panel"
          onClick={() => handleToggleMethodAndScroll(true)}
        >
          {(mastheadPill.state === 'live' || mastheadPill.state === 'stale') && (
            <span className="live-dot" aria-hidden="true" />
          )}
          <span className="pill-label-full tnum">{mastheadPill.full}</span>
          <span className="pill-label-compact tnum">{mastheadPill.compact}</span>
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
              Au-dessus du coefficient 100, certains départs de basse mer peuvent être avancés,
              retardés ou annulés.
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

      {day.isReferenceSchedule && day.referenceScheduleNote && (
        <div className="reference-strip" role="status">
          <span>{day.referenceScheduleNote}</span>
          <a
            className="inline-link"
            href={ROSCOFF_BATZ_CONFIG.operator.officialScheduleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Grille officielle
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
                Horaires {formatOfMonthYearFrench(dateStr)} non disponibles
              </h2>
              <p className="hero-empty-text">
                La courbe de marée et les fenêtres Vieux Port / longue jetée restent calculées pour
                cette date. Consultez la compagnie pour les horaires de traversée.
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
                isInTransit={isSelectedInTransit}
                isToday={isToday}
                nowTsSec={nowTsSec}
                cancelledMorningNotice={cancelledMorningNotice}
                weather={isToday || dateStr === tomorrowStr ? activeWeather : null}
                nextAfterCurrent={nextAfterCurrent}
                onSelectNext={handleJumpToCrossing}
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
                      {tomorrowPreview.isReferenceSchedule ? ' · horaire indicatif' : ''}
                    </span>
                    <div className="tomorrow-preview-line">
                      <span className="tomorrow-preview-time">
                        {tomorrowPreview.crossing.departure.timeLabel}
                      </span>
                      <span>
                        {tomorrowPreview.crossing.status === 'vieux-port'
                          ? 'Vieux Port prévu · sans longue jetée'
                          : tomorrowPreview.crossing.status === 'estacade'
                            ? 'Longue jetée prévue (590 m · ~10 min)'
                            : 'Quai à vérifier'}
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
              direction={direction}
              selectedId={activeCrossing?.id ?? null}
              inTransitId={inTransitId}
              expandedId={expandedId}
              isToday={isToday}
              isPastDate={isPastDate}
              nowTsSec={nowTsSec}
              advice={advice}
              weather={isToday || dateStr === tomorrowStr ? activeWeather : null}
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
                onSelectCrossing={handleJumpToCrossing}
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
            onClick={() => handleToggleMethodAndScroll(false)}
          >
            {showMethod ? 'Masquer l’explication' : 'Comment est estimé le quai ?'}
          </button>
        </div>

        {showMethod && <MethodDrawer liveSurge={activeLiveSurge} liveStatus={effectiveLiveStatus} />}
      </footer>
    </div>
  );
}
