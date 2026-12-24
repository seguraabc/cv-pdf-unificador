import { describe, expect, it } from 'vitest';
import { compareCVDates, parseCVDate } from '../services/dateService';

describe('modelo de fechas parciales', () => {
  it.each([
    ['2025', 'YEAR', null, null],
    ['2025-04', 'MONTH', 4, null],
    ['2025-04-17', 'DAY', 4, 17],
  ] as const)('acepta %s sin inventar componentes', (value, precision, month, day) => {
    expect(parseCVDate(value)).toMatchObject({ value, precision, month, day });
  });

  it.each(['', 'abc', '25', '2025-1', '2025-13', '2025-02-29', '2025-04-31'])('rechaza %s', value => {
    expect(parseCVDate(value)).toBeNull();
  });

  it('acepta años bisiestos reales', () => {
    expect(parseCVDate('2024-02-29')).not.toBeNull();
    expect(parseCVDate('2100-02-29')).toBeNull();
  });

  it('compara cronológicamente en ambas direcciones', () => {
    expect(compareCVDates('2024-12', '2025', 'asc')).toBeLessThan(0);
    expect(compareCVDates('2024-12', '2025', 'desc')).toBeGreaterThan(0);
    expect(compareCVDates('2025-04-18', '2025-04-17', 'desc')).toBeLessThan(0);
  });

  it('deja fechas ausentes o inválidas al final', () => {
    expect(compareCVDates('', '2025', 'asc')).toBeGreaterThan(0);
    expect(compareCVDates('inválida', '2025', 'desc')).toBeGreaterThan(0);
    expect(compareCVDates('', 'inválida', 'desc')).toBe(0);
  });
});
