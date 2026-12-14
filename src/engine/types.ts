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

export type QuayRule = QuayRuleHwWindow;

export interface ScheduledDeparture {
  time: string; // "HH:mm" in Europe/Paris
  cancelledOnSundayOrHoliday?: boolean;
}

export interface DatedSchedulePeriod {
  id: string;
  label: string;
  /** Inclusive YYYY-MM-DD in Europe/Paris */
  startDate: string;
  /** Inclusive YYYY-MM-DD in Europe/Paris */
  endDate: string;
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
  /** Height in meters above Chart Datum (Zéro Hydrographique) */
  height: number;
  type: 'PM' | 'BM';
  /** Estimated Brest-scale tidal coefficient (only on PM) */
  coeff?: number;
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
  /** Signed whole minutes relative to the displayed nearest High Water minute (guaranteed consistent with nearestHwTimeLabel) */
  deltaFromHwMin: number;
  nearestHwTs: number;
  nearestHwTimeLabel: string;
  nearestHwHeight: number;
  nearestHwCoeff: number;
  waterHeightMeters: number;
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
  status: QuayStatus;
}

export interface DaySummary {
  date: string;
  inVerifiedPeriod: boolean;
  periodLabel: string | null;
  verifiedRange: { startDate: string; endDate: string };
  isSunday: boolean;
  holidayName: string | null;
  dayDurationMin: number;
  extrema: TideExtremum[];
  maxCoeff: number | null;
  hasSpringTideWarning: boolean;
  ribbonSegments: RibbonSegment[];
  vieuxPortWindows: QuayWindowSummary[];
  crossings: EvaluatedCrossing[];
  exceptionNote: string | null;
}

export interface NoEstacadeAdvice {
  kind: 'already-vieux-port' | 'later-vieux-port' | 'only-uncertain' | 'none-today';
  crossing: EvaluatedCrossing | null;
}
