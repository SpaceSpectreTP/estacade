/**
 * Pure UTC <-> Europe/Paris time helpers using Intl.DateTimeFormat.
 * Never depends on the host/browser local timezone (safe for UK/US/NZ devices).
 */

const TZ = 'Europe/Paris';

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  weekday: 'short',
});

const frenchDateFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TZ,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const frenchShortDateFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TZ,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

export interface ParisParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict Gregorian calendar date validation (rejects e.g. 2027-02-99 or 2027-02-29). */
export function isValidCalendarDate(dateStr: string): boolean {
  const m = ISO_DATE_RE.exec(dateStr);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function getParisParts(tsSec: number): ParisParts {
  const parts = partsFormatter.formatToParts(new Date(tsSec * 1000));
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
  }
  return { year, month, day, hour, minute, second };
}

export function formatParisDateISO(tsSec: number): string {
  const p = getParisParts(tsSec);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function formatParisTime(tsSec: number): string {
  const p = getParisParts(tsSec);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function formatParisFrenchDate(dateStr: string): string {
  const noon = parisDateTimeToUnix(dateStr, '12:00');
  const raw = frenchDateFormatter.format(new Date(noon * 1000));
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function formatParisFrenchShortDate(dateStr: string): string {
  const noon = parisDateTimeToUnix(dateStr, '12:00');
  const raw = frenchShortDateFormatter.format(new Date(noon * 1000));
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** 0 = Sunday, 1 = Monday, ..., 6 = Saturday in Europe/Paris. */
export function getParisWeekday(dateStr: string): number {
  const noon = parisDateTimeToUnix(dateStr, '12:00');
  const wd = weekdayFormatter.format(new Date(noon * 1000));
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[wd] ?? 0;
}

/**
 * Convert an Europe/Paris wall-clock date ("YYYY-MM-DD") and time ("HH:mm")
 * into exact UTC Unix seconds, accounting for CET (UTC+1) and CEST (UTC+2).
 */
export function parisDateTimeToUnix(dateStr: string, timeStr: string): number {
  const [yStr, mStr, dStr] = dateStr.split('-');
  const [hStr, minStr] = timeStr.split(':');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const hour = Number(hStr);
  const minute = Number(minStr);

  // Target wall-clock expressed as if it were UTC
  const wallAsUtcSec = Math.floor(Date.UTC(year, month - 1, day, hour, minute, 0) / 1000);

  // Start assuming UTC+1 (3600s), refine using exact Intl Paris offset
  let guess = wallAsUtcSec - 3600;
  for (let i = 0; i < 3; i++) {
    const p = getParisParts(guess);
    const actualWallAsUtcSec = Math.floor(
      Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000,
    );
    const diff = wallAsUtcSec - actualWallAsUtcSec;
    if (diff === 0) break;
    guess += diff;
  }
  const verify = getParisParts(guess);
  if (
    verify.year !== year ||
    verify.month !== month ||
    verify.day !== day ||
    verify.hour !== hour ||
    verify.minute !== minute
  ) {
    throw new RangeError(`Nonexistent Europe/Paris wall time (DST gap): ${dateStr} ${timeStr}`);
  }
  return guess;
}

/** Add signed calendar days to a "YYYY-MM-DD" date string (pure Gregorian arithmetic). */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/** Exact UTC start [00:00 Paris] and end [next day 00:00 Paris] in seconds (handles 23h/25h DST days). */
export function getParisDayBounds(dateStr: string): { startTs: number; endTs: number; durationMin: number } {
  const startTs = parisDateTimeToUnix(dateStr, '00:00');
  const nextDate = addCalendarDays(dateStr, 1);
  const endTs = parisDateTimeToUnix(nextDate, '00:00');
  return {
    startTs,
    endTs,
    durationMin: Math.round((endTs - startTs) / 60),
  };
}
