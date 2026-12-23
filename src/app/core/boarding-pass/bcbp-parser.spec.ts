import { BcbpLeg, parseBcbp, resolveFlightDate } from './bcbp-parser';

/** Builds a leg's 37 mandatory characters, plus any variable section, from readable pieces. */
function leg(parts: { pnr?: string; from?: string; to?: string; carrier?: string; flight?: string; day?: string; variable?: string } = {}) {
  const { pnr = 'ABC123', from = 'ORD', to = 'DEN', carrier = 'UA', flight = '1234', day = '359', variable = '' } = parts;
  const size = variable.length.toString(16).toUpperCase().padStart(2, '0');
  return (
    pnr.padEnd(6) + ' ' + from + to + carrier.padEnd(3) + flight.padEnd(5) + day + 'Y' + '012A' + '0001 ' + '1' + size + variable
  );
}

/** A whole pass: the 23-character header, then the legs. */
function pass(legs: string[], name = 'HARSHITH/CHARUGULLA') {
  return `M${legs.length}${name.padEnd(20)}E${legs.join('')}`;
}

describe('parseBcbp', () => {
  describe('a single flight', () => {
    it('reads the example from the IATA standard (Air Canada 834, Montreal to Frankfurt)', () => {
      const result = parseBcbp('M1DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100');
      expect(result).toEqual({
        ok: true,
        legs: [{ carrier: 'AC', flightNumber: '834', flightDay: 326, from: 'YUL', to: 'FRA' }],
      });
    });

    it('reads a United pass', () => {
      expect(parseBcbp(pass([leg()]))).toEqual({
        ok: true,
        legs: [{ carrier: 'UA', flightNumber: '1234', flightDay: 359, from: 'ORD', to: 'DEN' }],
      });
    });

    it('takes the leading zeros off the flight number', () => {
      const result = parseBcbp(pass([leg({ flight: '0007' })]));
      expect(result).toMatchObject({ ok: true, legs: [{ flightNumber: '7' }] });
    });

    it.each([
      ['0123 ', '123'],
      ['0007A', '7A'],
      [' 123 ', '123'],
      ['123  ', '123'],
      ['9999 ', '9999'],
      ['1    ', '1'],
    ])('reads the flight number field %j as %j', (field, expected) => {
      expect(parseBcbp(pass([leg({ flight: field })]))).toMatchObject({ ok: true, legs: [{ flightNumber: expected }] });
    });

    it('reads airline codes that mix a digit and a letter', () => {
      expect(parseBcbp(pass([leg({ carrier: '6E', flight: '2041' })]))).toMatchObject({ ok: true, legs: [{ carrier: '6E' }] });
      expect(parseBcbp(pass([leg({ carrier: 'U2' })]))).toMatchObject({ ok: true, legs: [{ carrier: 'U2' }] });
    });

    it('does not mind the passenger name or the booking reference, which it never uses', () => {
      const result = parseBcbp(pass([leg({ pnr: 'XYZ789' })], 'A'));
      expect(result.ok).toBe(true);
    });

    it('reads the day of the year', () => {
      expect(parseBcbp(pass([leg({ day: '001' })]))).toMatchObject({ ok: true, legs: [{ flightDay: 1 }] });
      expect(parseBcbp(pass([leg({ day: '366' })]))).toMatchObject({ ok: true, legs: [{ flightDay: 366 }] });
    });
  });

  describe('a pass with a variable section after the flight', () => {
    it('skips it, as its length says', () => {
      const conditional = '>6180O0305BUA              2A7000000000000';
      const result = parseBcbp(pass([leg({ variable: conditional })]));
      expect(result).toMatchObject({ ok: true, legs: [{ carrier: 'UA', flightNumber: '1234' }] });
    });

    it('reads a length written in hex', () => {
      const variable = 'x'.repeat(0x2a); // 42 characters, written "2A"
      expect(leg({ variable }).slice(35, 37)).toBe('2A');
      expect(parseBcbp(pass([leg({ variable })]))).toMatchObject({ ok: true, legs: [{ flightNumber: '1234' }] });
    });

    it('ignores anything after the last flight, such as the airline\'s own data and a signature', () => {
      const result = parseBcbp(pass([leg()]) + '^160MEUCIQC...signature...');
      expect(result.ok).toBe(true);
    });
  });

  describe('a pass with more than one flight', () => {
    it('reads them all, in order', () => {
      const result = parseBcbp(
        pass([
          leg({ from: 'ORD', to: 'DEN', flight: '1234', variable: '>6180O0305BUA' }),
          leg({ from: 'DEN', to: 'MYR', flight: '567' }),
        ]),
      );
      expect(result).toEqual({
        ok: true,
        legs: [
          { carrier: 'UA', flightNumber: '1234', flightDay: 359, from: 'ORD', to: 'DEN' },
          { carrier: 'UA', flightNumber: '567', flightDay: 359, from: 'DEN', to: 'MYR' },
        ],
      });
    });

    it('reads flights on different airlines', () => {
      const result = parseBcbp(pass([leg({ carrier: 'BA', flight: '12' }), leg({ carrier: 'AA', flight: '34', from: 'JFK', to: 'MIA' })]));
      expect(result).toMatchObject({ ok: true, legs: [{ carrier: 'BA' }, { carrier: 'AA' }] });
    });

    it('reads four, the most a pass can hold', () => {
      const result = parseBcbp(pass([leg(), leg(), leg(), leg({ flight: '9' })]));
      expect(result).toMatchObject({ ok: true });
      expect(result.ok && result.legs).toHaveLength(4);
    });
  });

  describe('something that is not a boarding pass', () => {
    it.each([
      ['an empty string', ''],
      ['some words', 'hello world'],
      ['a web address', 'https://example.com/ticket/12345'],
      ['a product barcode', '5012345678900'],
      ['the right start but nothing after it', 'M1'],
      ['too short to hold a flight', 'M1DESMARAIS/LUC       EABC123 YUL'],
      ['no leg count', 'MXDESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100'],
      ['zero flights', 'M0DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100'],
      ['five flights', 'M5DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100'],
      ['a different format code', 'S1DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100'],
      ['lower case', 'm1DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100'],
      ['leading spaces', ' M1DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100'],
    ])('says "not a pass" for %s', (_what, text) => {
      expect(parseBcbp(text)).toEqual({ ok: false, reason: 'not-a-pass' });
    });
  });

  describe('a pass that looks right but cannot be used', () => {
    const unreadable = { ok: false, reason: 'unreadable' };

    it.each([
      ['an airport code with a digit', pass([leg({ from: 'OR1' })])],
      ['an airport code in lower case', pass([leg({ to: 'den' })])],
      ['a three-letter airline code', pass([leg({ carrier: 'ABC' })])],
      ['a blank airline code', pass([leg({ carrier: '' })])],
      ['a flight number with no digits', pass([leg({ flight: 'ABCDE' })])],
      ['a blank flight number', pass([leg({ flight: '' })])],
      ['day 0', pass([leg({ day: '000' })])],
      ['day 367', pass([leg({ day: '367' })])],
      ['a day that is not a number', pass([leg({ day: 'ABC' })])],
      ['a field size that is not hex', pass([leg()]).replace(/100$/, '1ZZ')],
    ])('says "unreadable" for %s', (_what, text) => {
      expect(parseBcbp(text)).toEqual(unreadable);
    });

    it('says "unreadable" when a promised second flight is missing', () => {
      const text = pass([leg(), leg()]).slice(0, -20); // the barcode was cut off partway through the second flight
      expect(parseBcbp(text)).toEqual(unreadable);
    });

    it('says "unreadable" when the second flight is unusable, instead of returning half a pass', () => {
      expect(parseBcbp(pass([leg(), leg({ from: '???' })]))).toEqual(unreadable);
    });

    it('says "unreadable" when a variable section runs past the end', () => {
      const text = pass([leg(), leg()]).replace('1' + '00' + 'ABC123', '1' + 'FF' + 'ABC123');
      expect(parseBcbp(text).ok).toBe(false);
    });
  });
});

describe('resolveFlightDate', () => {
  const on = (year: number, month: number, day: number) => new Date(year, month - 1, day);

  it('turns a day of the year into a date in the same year', () => {
    expect(resolveFlightDate(1, on(2027, 1, 5))).toBe('2027-01-01');
    expect(resolveFlightDate(100, on(2027, 4, 10))).toBe('2027-04-10');
    expect(resolveFlightDate(359, on(2026, 12, 20))).toBe('2026-12-25');
  });

  it('knows leap years', () => {
    expect(resolveFlightDate(60, on(2028, 3, 1))).toBe('2028-02-29');
    expect(resolveFlightDate(60, on(2027, 3, 1))).toBe('2027-03-01');
    expect(resolveFlightDate(366, on(2028, 12, 20))).toBe('2028-12-31');
  });

  it('puts an early-January flight in the next year when scanned in late December', () => {
    expect(resolveFlightDate(5, on(2026, 12, 28))).toBe('2027-01-05');
  });

  it('puts a late-December flight in the previous year when scanned just after New Year', () => {
    expect(resolveFlightDate(360, on(2027, 1, 3))).toBe('2026-12-26');
  });

  it('keeps a flight earlier this year in this year, such as a boarding pass found weeks later', () => {
    expect(resolveFlightDate(300, on(2026, 11, 2))).toBe('2026-10-27');
  });

  it('is exact on the day itself', () => {
    expect(resolveFlightDate(180, on(2026, 6, 29))).toBe('2026-06-29');
  });

  it('gives nothing for day 366 when no nearby year has one', () => {
    expect(resolveFlightDate(366, on(2026, 12, 20))).toBeNull(); // 2025, 2026 and 2027 are not leap years
  });

  it('finds day 366 in a nearby leap year', () => {
    expect(resolveFlightDate(366, on(2027, 12, 31))).toBe('2028-12-31');
  });

  it('gives a date in the format the date field uses', () => {
    expect(resolveFlightDate(10, on(2027, 1, 8))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// Type check that the exported shapes are what the scanner relies on.
const _leg: BcbpLeg = { carrier: 'UA', flightNumber: '1', flightDay: 1, from: 'AAA', to: 'BBB' };
void _leg;
