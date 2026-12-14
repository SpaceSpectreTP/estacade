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
  /** Optional replacement departure times ("HH:mm") */
  overrideTimes?: string[];
  /** Optional times to mark cancelled */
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
  /** Only Roscoff side switches quay in v1; Batz side is fixed. */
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
  /** Which event drives the Roscoff quay decision */
  roscoffEvalTs: number;
  status: QuayStatus;
  confidence: ConfidenceLevel;
  /** Signed minutes relative to nearest High Water (negative = before PM, positive = after PM) */
  deltaFromHwMin: number;
  nearestHwTs: number;
  nearestHwTimeLabel: string;
  nearestHwHeight: number;
  nearestHwCoeff: number;
  /** Predicted water height (m above ZH) at Roscoff evaluation time */
  waterHeightMeters: number;
  /** Recommended time to leave the Vieux Port reference point (Roscoff -> Batz only) */
  leaveOldPortByTs: number | null;
  leaveOldPortByLabel: string | null;
  extraWalkMin: number;
  cancelled: boolean;
  cancelReason: string | null;
}

export interface RibbonSegment {
  /** Minute of day [0..1440] in Europe/Paris (or up to 1380/1500 on DST days) */
  startMin: number;
  endMin: number;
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
  crossings: EvaluatedCrossing[];
  exceptionNote: string | null;
}
