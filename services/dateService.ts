export type DatePrecision = 'YEAR' | 'MONTH' | 'DAY';

export interface ParsedCVDate {
  year: number;
  month: number | null;
  day: number | null;
  precision: DatePrecision;
  value: string;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] ?? 0;
}

export function parseCVDate(input?: string | null): ParsedCVDate | null {
  const value = input?.trim() ?? '';
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : null;
  const day = match[3] ? Number(match[3]) : null;

  if (year < 1000 || year > 9999) return null;
  if (month !== null && (month < 1 || month > 12)) return null;
  if (day !== null && (month === null || day < 1 || day > daysInMonth(year, month))) return null;

  return {
    year,
    month,
    day,
    precision: day !== null ? 'DAY' : month !== null ? 'MONTH' : 'YEAR',
    value,
  };
}

/**
 * Compara fechas parciales sin completar componentes ausentes. A igual prefijo,
 * la fecha más precisa precede a la menos precisa de forma determinística.
 * Los valores ausentes o inválidos siempre quedan al final.
 */
export function compareCVDates(
  leftValue: string | undefined,
  rightValue: string | undefined,
  direction: 'asc' | 'desc' = 'asc',
): number {
  const left = parseCVDate(leftValue);
  const right = parseCVDate(rightValue);

  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;

  const factor = direction === 'asc' ? 1 : -1;
  if (left.year !== right.year) return (left.year - right.year) * factor;

  if (left.month !== null && right.month !== null && left.month !== right.month) {
    return (left.month - right.month) * factor;
  }
  if (left.month === null || right.month === null) {
    if (left.month === right.month) return 0;
    return left.month === null ? 1 : -1;
  }

  if (left.day !== null && right.day !== null && left.day !== right.day) {
    return (left.day - right.day) * factor;
  }
  if (left.day === right.day) return 0;
  return left.day === null ? 1 : -1;
}
