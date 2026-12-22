import { FormControl, FormGroup } from '@angular/forms';
import {
  MAX_DAYS_AHEAD,
  addDays,
  arrivalDateValidator,
  arrivalNotInPastValidator,
  earliestArrivalDate,
  flightNumberValidator,
  parseLocalDate,
  parseLocalDateTime,
  toLocalIsoDate,
  wholeNumberValidator,
} from './flight-details.validators';

/** A fixed "now" on the guest's device: Dec 21, 2026, 10:00 local time. */
const NOW = new Date(2026, 11, 21, 10, 0);
const now = () => NOW;

describe('date helpers', () => {
  it('formats a date as local YYYY-MM-DD with zero padding', () => {
    expect(toLocalIsoDate(new Date(2027, 0, 5))).toBe('2027-01-05');
  });

  it('uses the local calendar day, not UTC, near midnight', () => {
    expect(toLocalIsoDate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });

  it('adds days across a month boundary without changing the original', () => {
    const start = new Date(2026, 11, 30);
    expect(toLocalIsoDate(addDays(start, 3))).toBe('2027-01-02');
    expect(toLocalIsoDate(start)).toBe('2026-12-30');
  });

  describe('parseLocalDate', () => {
    it('parses a valid ISO date as local midnight', () => {
      const date = parseLocalDate('2027-01-10');
      expect(date?.getFullYear()).toBe(2027);
      expect(date?.getMonth()).toBe(0);
      expect(date?.getDate()).toBe(10);
      expect(date?.getHours()).toBe(0);
    });

    it.each(['', '01/10/2027', '2027-1-10', 'not a date'])('returns null for %j', (value) => {
      expect(parseLocalDate(value)).toBeNull();
    });
  });

  describe('parseLocalDateTime', () => {
    it('combines a date and a 24-hour time', () => {
      const result = parseLocalDateTime('2027-01-10', '14:30');
      expect([result?.getHours(), result?.getMinutes()]).toEqual([14, 30]);
    });

    it('returns null when either part is missing', () => {
      expect(parseLocalDateTime('', '14:30')).toBeNull();
      expect(parseLocalDateTime('2027-01-10', '')).toBeNull();
    });
  });

  it('allows arrival dates from 26 hours back, so a guest landing across the date line is not blocked', () => {
    expect(earliestArrivalDate(NOW)).toBe('2026-12-20');
  });
});

describe('flightNumberValidator', () => {
  const check = (value: string) => flightNumberValidator(new FormControl(value, { nonNullable: true }));

  it.each(['UA1234', 'UA 1234', 'ua 1234', '6E 2041', 'BA12', 'AA100A', '  UA 1234  '])(
    'accepts %j',
    (value) => expect(check(value)).toBeNull(),
  );

  it('accepts airline codes that mix a digit and a letter', () => {
    expect(check('U21234')).toBeNull(); // easyJet "U2" + 1234
    expect(check('3K 501')).toBeNull();
  });

  it.each(['UNITED', '1234', '12 345', 'U 1234', 'UA', 'UA 12345', 'UA-1234', 'UA 12 34'])('rejects %j', (value) => {
    expect(check(value)).toEqual({ flightNumber: true });
  });

  it('leaves an empty value to the required validator', () => {
    expect(check('')).toBeNull();
    expect(check('   ')).toBeNull();
  });
});

describe('wholeNumberValidator', () => {
  const check = (value: number | null) => wholeNumberValidator(new FormControl<number | null>(value));

  it('accepts whole numbers and empty values', () => {
    expect(check(3)).toBeNull();
    expect(check(null)).toBeNull();
  });

  it('rejects fractions', () => {
    expect(check(2.5)).toEqual({ wholeNumber: true });
  });
});

describe('arrivalDateValidator', () => {
  const check = (value: string) => arrivalDateValidator(now)(new FormControl(value));

  it('accepts today and later dates', () => {
    expect(check('2026-12-21')).toBeNull();
    expect(check('2027-06-01')).toBeNull();
  });

  it('accepts yesterday on the guest\'s clock, which may still be "today" at the destination', () => {
    expect(check('2026-12-20')).toBeNull();
  });

  it('rejects dates that are past everywhere on Earth', () => {
    expect(check('2026-12-19')).toEqual({ pastDate: true });
  });

  it('accepts the last allowed day and rejects the next one', () => {
    const last = toLocalIsoDate(addDays(NOW, MAX_DAYS_AHEAD));
    const tooFar = toLocalIsoDate(addDays(NOW, MAX_DAYS_AHEAD + 1));
    expect(check(last)).toBeNull();
    expect(check(tooFar)).toEqual({ tooFarAhead: true });
  });

  it('leaves an empty value to the required validator', () => {
    expect(check('')).toBeNull();
  });
});

describe('arrivalNotInPastValidator', () => {
  const check = (date: string, time: string) =>
    arrivalNotInPastValidator(now)(new FormGroup({ arrivalDate: new FormControl(date), arrivalTime: new FormControl(time) }));

  it('accepts a time later today', () => {
    expect(check('2026-12-21', '18:00')).toBeNull();
  });

  it('accepts an earlier time today, which can still be upcoming in a different time zone', () => {
    expect(check('2026-12-21', '08:00')).toBeNull();
  });

  it('accepts yesterday evening, e.g. a Sydney to Honolulu flight', () => {
    expect(check('2026-12-20', '22:00')).toBeNull();
  });

  it('rejects an arrival more than 26 hours ago', () => {
    expect(check('2026-12-20', '07:00')).toEqual({ arrivalInPast: true });
  });

  it('does nothing until both date and time are filled in', () => {
    expect(check('2026-12-01', '')).toBeNull();
    expect(check('', '10:00')).toBeNull();
  });
});
