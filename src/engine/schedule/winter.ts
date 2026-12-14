import { getFrenchPublicHolidayName } from '../time/holidays';
import { getParisWeekday, isValidCalendarDate } from '../time/paris';
import type { Direction, RouteConfig } from '../types';

export interface ResolvedDeparture {
  time: string;
  cancelled: boolean;
  cancelReason: string | null;
}

export interface DayScheduleResolution {
  inVerifiedPeriod: boolean;
  periodLabel: string | null;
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
  const firstPeriod = config.periods[0]!;
  const lastPeriod = config.periods[config.periods.length - 1]!;
  const verifiedRange = {
    startDate: firstPeriod.startDate,
    endDate: lastPeriod.endDate,
  };

  if (!isValidCalendarDate(dateStr)) {
    return {
      inVerifiedPeriod: false,
      periodLabel: null,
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
      inVerifiedPeriod: false,
      periodLabel: null,
      verifiedRange,
      isSunday,
      holidayName,
      departures: [],
      exceptionNote: null,
    };
  }

  const exception = config.exceptions.find(
    (ex) => ex.date === dateStr && (!ex.direction || ex.direction === direction),
  );

  if (exception?.overrideTimes) {
    return {
      inVerifiedPeriod: true,
      periodLabel: period.label,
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
    inVerifiedPeriod: true,
    periodLabel: period.label,
    verifiedRange,
    isSunday,
    holidayName,
    departures,
    exceptionNote: exception?.note ?? null,
  };
}
