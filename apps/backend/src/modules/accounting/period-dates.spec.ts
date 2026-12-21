import { BadRequestException } from '@nestjs/common';
import { assertFullyElapsed, periodBounds } from './period-dates';

describe('periodBounds', () => {
  it('finds the last day of any month, leap years included', () => {
    expect(periodBounds('MONTH', '2026-01-01').end).toBe('2026-01-31');
    expect(periodBounds('MONTH', '2026-02-01').end).toBe('2026-02-28');
    expect(periodBounds('MONTH', '2028-02-01').end).toBe('2028-02-29');
    expect(periodBounds('MONTH', '2026-04-01').end).toBe('2026-04-30');
    expect(periodBounds('MONTH', '2026-12-01').end).toBe('2026-12-31');
  });

  it('covers a whole year', () => {
    expect(periodBounds('YEAR', '2026-01-01')).toEqual({
      start: '2026-01-01',
      end: '2026-12-31',
    });
  });

  it('refuses periods that do not start on a boundary', () => {
    expect(() => periodBounds('MONTH', '2026-03-02')).toThrow(
      BadRequestException,
    );
    expect(() => periodBounds('YEAR', '2026-02-01')).toThrow(
      BadRequestException,
    );
    expect(() => periodBounds('MONTH', '2026-13-01')).toThrow(
      BadRequestException,
    );
    expect(() => periodBounds('MONTH', 'March')).toThrow(BadRequestException);
  });
});

describe('assertFullyElapsed', () => {
  it('allows a period that ended before today', () => {
    expect(() => assertFullyElapsed('2026-11-30', '2026-12-01')).not.toThrow();
  });
  it('refuses the current or a future period, including its last day', () => {
    expect(() => assertFullyElapsed('2026-12-31', '2026-12-31')).toThrow(
      BadRequestException,
    );
    expect(() => assertFullyElapsed('2026-12-31', '2026-12-21')).toThrow(
      BadRequestException,
    );
  });
});
