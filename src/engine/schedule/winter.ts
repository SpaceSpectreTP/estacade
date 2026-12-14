import { getFrenchPublicHolidayName } from '../time/holidays';
import { getParisWeekday, isValidCalendarDate } from '../time/paris';
import type { Direction, RouteConfig } from '../types';

export interface ResolvedDeparture {
  time: string;
  cancelled: boolean;
  cancelReason: string | null;
}

export interface DayScheduleResolution {
  /** True when any period (verified or reference) supplies scheduled departures for dateStr. */
  hasSchedule: boolean;
  /** True only when dateStr falls inside an officially verified period (not a carried-over reference). */
  inVerifiedPeriod: boolean;
  /** True when dateStr uses a seasonal timetable carried over from the 2026 reference brochure. */
  isReferenceSchedule: boolean;
  referenceScheduleNote: string | null;
  periodLabel: string | null;
  periodShortLabel: string | null;
  verifiedRange: { startDate: string; endDate: string };
  isSunday: boolean;
  holidayName: string | null;
  departures: ResolvedDeparture[];
  exceptionNote: string | null;
}

export function resolveDaySchedule(
  dateStr: string,
  direction: Direction,
  config: RouteConfig,
): DayScheduleResolution {
  const verifiedPeriods = config.periods.filter((p) => !p.isReferenceSchedule);
  const rangeSource = verifiedPeriods.length > 0 ? verifiedPeriods : config.periods;
  const verifiedRange = {
    startDate: rangeSource[0]!.startDate,
    endDate: rangeSource[rangeSource.length - 1]!.endDate,
  };

  if (!isValidCalendarDate(dateStr)) {
    return {
      hasSchedule: false,
      inVerifiedPeriod: false,
      isReferenceSchedule: false,
      referenceScheduleNote: null,
      periodLabel: null,
      periodShortLabel: null,
      verifiedRange,
      isSunday: false,
      holidayName: null,
      departures: [],
      exceptionNote: null,
    };
  }

  const isSunday = getParisWeekday(dateStr) === 0;
  const holidayName = getFrenchPublicHolidayName(dateStr);

  const period = config.periods.find((p) => dateStr >= p.startDate && dateStr <= p.endDate);
  if (!period) {
    return {
      hasSchedule: false,
      inVerifiedPeriod: false,
      isReferenceSchedule: false,
      referenceScheduleNote: null,
      periodLabel: null,
      periodShortLabel: null,
      verifiedRange,
      isSunday,
      holidayName,
      departures: [],
      exceptionNote: null,
    };
  }

  const isReferenceSchedule = Boolean(period.isReferenceSchedule);
  const inVerifiedPeriod = !isReferenceSchedule;
  const referenceScheduleNote = period.referenceNote ?? null;

  const exception = config.exceptions.find(
    (ex) => ex.date === dateStr && (!ex.direction || ex.direction === direction),
  );

  if (exception?.overrideTimes) {
    return {
      hasSchedule: true,
      inVerifiedPeriod,
      isReferenceSchedule,
      referenceScheduleNote,
      periodLabel: period.label,
      periodShortLabel: period.shortLabel,
      verifiedRange,
      isSunday,
      holidayName,
      departures: exception.overrideTimes.map((time) => ({
        time,
        cancelled: exception.cancelledTimes?.includes(time) ?? false,
        cancelReason: exception.cancelledTimes?.includes(time) ? exception.note : null,
      })),
      exceptionNote: exception.note,
    };
  }

  const baseList = period.departures[direction];
  const departures: ResolvedDeparture[] = baseList.map((item) => {
    if (exception?.cancelledTimes?.includes(item.time)) {
      return {
        time: item.time,
        cancelled: true,
        cancelReason: exception.note,
      };
    }
    if (item.cancelledOnSundayOrHoliday && (isSunday || holidayName !== null)) {
      const reason = holidayName
        ? isSunday
          ? `Dimanche · ${holidayName}`
          : holidayName
        : 'Dimanche';
      return {
        time: item.time,
        cancelled: true,
        cancelReason: `Annulé (${reason})`,
      };
    }
    return {
      time: item.time,
      cancelled: false,
      cancelReason: null,
    };
  });

  return {
    hasSchedule: true,
    inVerifiedPeriod,
    isReferenceSchedule,
    referenceScheduleNote,
    periodLabel: period.label,
    periodShortLabel: period.shortLabel,
    verifiedRange,
    isSunday,
    holidayName,
    departures,
    exceptionNote: exception?.note ?? null,
  };
}
