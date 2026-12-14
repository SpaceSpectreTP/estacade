export type Direction = 'roscoff-to-batz' | 'batz-to-roscoff';

export type QuayId = 'vieux-port' | 'estacade';

export type QuayStatus = 'vieux-port' | 'limite' | 'estacade';

export type ConfidenceLevel = 'confirmed' | 'estimated' | 'uncertain';

export interface QuayRuleHwWindow {
  kind: 'hw-window';
  /** Minutes before High Water when Vieux Port is nominally used. */
  beforeMin: number;
  /** Minutes after High Water when Vieux Port is nominally used. */
  afterMin: number;
  /** Half-width (minutes) of the uncertain transition band around each cutoff. */
  uncertaintyMin: number;
}

export interface QuayRuleHeightProbit {
  kind: 'height-probit';
  /** Nominal water-height threshold above Chart Datum (m) for Quai Neuf access. */
  thresholdMeters: number;
  /** Combined operational + epistemic dispersion (m) around thresholdMeters. */
  sigmaOperationalMeters: number;
  /** Unconditional astronomical height RMSE (m), calibrated on 5y SHOM REFMAR 54. */
  sigmaAstroMeters: number;
  /** Short-range gauge + 1.3 km spatial floor uncertainty (m). */
  sigmaSensorMeters: number;
  /** Exponential decay constant (hours) for live surge projection. */
  surgeDecayHours: number;
  /** Ornstein-Uhlenbeck growth constant (hours) for forecast height variance. */
  sigmaGrowthHours: number;
  /** Asymmetric Bayesian decision cutoff for announcing Vieux Port (high bar: avoid missed boat). */
  vieuxPortMinProb: number;
  /** Decision cutoff for announcing Estacade. */
  estacadeMaxProb: number;
  /** Max gap (minutes) between Batz->Roscoff arrival and next Roscoff->Batz departure for turnaround pairing check. */
  turnaroundPairMaxGapMin: number;
}

export type QuayRule = QuayRuleHwWindow | QuayRuleHeightProbit;

export interface LiveSurgeObservation {
  stationId: number;
  /** UTC Unix timestamp (seconds) of the latest validated gauge reading. */
  observedAtTs: number;
  /** Observed water height above Chart Datum (m). */
  observedHeightMeters: number;
  /** Astronomical harmonic prediction at observedAtTs (m). */
  astroHeightMeters: number;
  /** Robust median residual h_obs - h_astro (m). */
  surgeMeters: number;
  /** Number of 1-minute samples aggregated into the robust median. */
  sampleCount: number;
  /** True when restored from localStorage cache rather than freshly fetched. */
  fromCache?: boolean;
}

export type LiveFeedStatus = 'loading' | 'live' | 'stale' | 'offline';

export interface HourlyWindPoint {
  /** UTC Unix timestamp (seconds) */
  ts: number;
  windKmh: number;
  gustKmh: number;
  windDirDeg: number;
  weatherCode: number;
}

export interface LiveWeatherSnapshot {
  fetchedAtTs: number;
  currentWindKmh: number | null;
  currentGustKmh: number | null;
  currentWindDirDeg: number | null;
  currentWeatherCode: number | null;
  currentTempC: number | null;
  hourly: HourlyWindPoint[];
}

export interface ScheduledDeparture {
  time: string; // "HH:mm" in Europe/Paris
  cancelledOnSundayOrHoliday?: boolean;
}

export interface DatedSchedulePeriod {
  id: string;
  label: string;
  /** Compact mobile header label (no fragile string slicing). */
  shortLabel: string;
  /** Inclusive YYYY-MM-DD in Europe/Paris */
  startDate: string;
  /** Inclusive YYYY-MM-DD in Europe/Paris */
  endDate: string;
  /** True when future seasonal dates are carried over from the 2026 official timetable as an indicative reference. */
  isReferenceSchedule?: boolean;
  referenceNote?: string;
  departures: Record<Direction, ScheduledDeparture[]>;
  sundayHolidayNote: string;
}

export interface ScheduleException {
  /** YYYY-MM-DD in Europe/Paris */
  date: string;
  direction?: Direction;
  note: string;
  overrideTimes?: string[];
  cancelledTimes?: string[];
}

export interface RouteConfig {
  id: string;
  name: string;
  operator: {
    name: string;
    officialScheduleUrl: string;
    bookingUrl: string;
    phone: string;
  };
  mapsUrl: {
    vieuxPort: string;
    estacade: string;
    /** Junction at the foot of Quai Neuf & start of the Estacade where both berths are visible. */
    junction: string;
  };
  liveSources: {
    shomStationId: number;
    latitude: number;
    longitude: number;
    aisVessels: { name: string; mmsi: string; url: string }[];
  };
  timezone: 'Europe/Paris';
  crossingMin: number;
  boardMarginMin: number;
  quays: {
    vieuxPort: {
      id: 'vieux-port';
      name: string;
      shortName: string;
      subtitle: string;
      extraWalkMin: number;
      distanceMeters: number;
    };
    estacade: {
      id: 'estacade';
      name: string;
      shortName: string;
      subtitle: string;
      extraWalkMin: number;
      distanceMeters: number;
    };
  };
  rule: QuayRule;
  springTideWarningCoeff: number;
  periods: DatedSchedulePeriod[];
  exceptions: ScheduleException[];
}

export interface TideExtremum {
  /** UTC Unix timestamp in seconds */
  ts: number;
  /** Effective height in meters above Chart Datum (astro + projected live surge when applicable) */
  height: number;
  /** Pure astronomical height in meters above Chart Datum */
  astroHeight?: number;
  type: 'PM' | 'BM';
  /** Estimated Brest-scale tidal coefficient (only on PM) */
  coeff?: number;
}

export interface TideCurvePoint {
  ts: number;
  minuteOfDay: number;
  astroHeight: number;
  effectiveHeight: number;
  status: QuayStatus;
  probVieuxPort: number;
}

export interface EvaluatedEvent {
  portName: string;
  ts: number;
  timeLabel: string;
  isVariableQuay: boolean;
  quayStatus?: QuayStatus;
  extraWalkMin?: number;
}

export interface EvaluatedCrossing {
  id: string;
  date: string; // YYYY-MM-DD (Europe/Paris)
  direction: Direction;
  departure: EvaluatedEvent;
  arrival: EvaluatedEvent;
  roscoffEvalTs: number;
  status: QuayStatus;
  confidence: ConfidenceLevel;
  /** Probit probability of Vieux Port access (0..1) */
  probVieuxPort: number;
  /** Signed whole minutes relative to the displayed nearest High Water minute (guaranteed consistent with nearestHwTimeLabel) */
  deltaFromHwMin: number;
  nearestHwTs: number;
  nearestHwTimeLabel: string;
  nearestHwHeight: number;
  nearestHwCoeff: number;
  /** Effective water height above Chart Datum (astro + applied live surge) */
  waterHeightMeters: number;
  /** Pure astronomical water height above Chart Datum */
  astroHeightMeters: number;
  /** Projected live SHOM surge applied to this crossing (0 when offline or outside live horizon) */
  appliedSurgeMeters: number;
  /** True when live SHOM REFMAR 54 observation narrowed the prediction for this crossing */
  isLiveSurgeApplied: boolean;
  /** Plain-French explanation if Batz->Roscoff was prudently lowered to 'limite' due to paired return departure */
  turnaroundCoupledNote: string | null;
  /** Recommended time to be at / leave the Vieux Port reference point (Roscoff -> Batz only) */
  leaveOldPortByTs: number | null;
  leaveOldPortByLabel: string | null;
  /** Real walking-adjusted arrival time at Roscoff Vieux Port (Batz -> Roscoff only) */
  vieuxPortArrivalMinLabel: string | null;
  vieuxPortArrivalMaxLabel: string | null;
  extraWalkMin: number;
  cancelled: boolean;
  cancelReason: string | null;
}

export interface RibbonSegment {
  startMin: number;
  endMin: number;
  status: QuayStatus;
}

export interface QuayWindowSummary {
  startLabel: string;
  endLabel: string;
  startsBeforeService?: boolean;
  endsAfterService?: boolean;
  status: QuayStatus;
}

export interface DaySummary {
  date: string;
  inVerifiedPeriod: boolean;
  isReferenceSchedule: boolean;
  referenceScheduleNote: string | null;
  periodLabel: string | null;
  periodShortLabel: string | null;
  verifiedRange: { startDate: string; endDate: string };
  isSunday: boolean;
  holidayName: string | null;
  dayDurationMin: number;
  extrema: TideExtremum[];
  maxCoeff: number | null;
  hasSpringTideWarning: boolean;
  liveSurgeApplied: boolean;
  thresholdBandMeters: { low: number; mid: number; high: number };
  tideCurve: TideCurvePoint[];
  ribbonSegments: RibbonSegment[];
  vieuxPortWindows: QuayWindowSummary[];
  crossings: EvaluatedCrossing[];
  exceptionNote: string | null;
}

export interface NoEstacadeAdvice {
  kind: 'already-vieux-port' | 'later-vieux-port' | 'only-uncertain' | 'none-today';
  crossing: EvaluatedCrossing | null;
}
