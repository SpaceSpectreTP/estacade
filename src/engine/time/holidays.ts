import { addCalendarDays } from './paris';

/**
 * Meeus/Jones/Butcher Gregorian Easter Sunday calculation.
 * Returns "YYYY-MM-DD".
 */
export function getEasterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getFrenchPublicHolidays(year: number): Map<string, string> {
  const easter = getEasterSunday(year);
  const map = new Map<string, string>([
    [`${year}-01-01`, "Jour de l'An"],
    [addCalendarDays(easter, 1), 'Lundi de Pâques'],
    [`${year}-05-01`, 'Fête du Travail'],
    [`${year}-05-08`, 'Victoire 1945'],
    [addCalendarDays(easter, 39), 'Ascension'],
    [addCalendarDays(easter, 50), 'Lundi de Pentecôte'],
    [`${year}-07-14`, 'Fête nationale'],
    [`${year}-08-15`, 'Assomption'],
    [`${year}-11-01`, 'Toussaint'],
    [`${year}-11-11`, 'Armistice 1918'],
    [`${year}-12-25`, 'Jour de Noël'],
  ]);
  return map;
}

export function getFrenchPublicHolidayName(dateStr: string): string | null {
  const year = Number(dateStr.slice(0, 4));
  return getFrenchPublicHolidays(year).get(dateStr) ?? null;
}
