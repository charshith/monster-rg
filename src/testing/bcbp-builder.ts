/**
 * Builds boarding pass barcode text (IATA BCBP) from readable pieces, for tests. Test-only: excluded from the app build.
 */

/** One flight's 37 mandatory characters, plus any variable section after it. */
export function bcbpLeg(parts: { pnr?: string; from?: string; to?: string; carrier?: string; flight?: string; day?: string; variable?: string } = {}): string {
  const { pnr = 'ABC123', from = 'ORD', to = 'DEN', carrier = 'UA', flight = '1234', day = '359', variable = '' } = parts;
  const size = variable.length.toString(16).toUpperCase().padStart(2, '0');
  return pnr.padEnd(6) + ' ' + from + to + carrier.padEnd(3) + flight.padEnd(5) + day + 'Y' + '012A' + '0001 ' + '1' + size + variable;
}

/** A whole pass: the 23-character header, then the flights. */
export function bcbpPass(legs: string[], name = 'HARSHITH/CHARUGULLA'): string {
  return `M${legs.length}${name.padEnd(20)}E${legs.join('')}`;
}

/** The day of the year for a YYYY-MM-DD date, as a pass writes it: three digits, "001" to "366". */
export function julianDay(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const dayOfYear = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86_400_000);
  return String(dayOfYear).padStart(3, '0');
}

/** A single-flight pass for a carrier, flight number and departure date, e.g. IndiGo 2016 on 2026-12-31. */
export function passFor(carrier: string, flight: string, isoDate: string, from = 'BLR', to = 'DEL'): string {
  return bcbpPass([bcbpLeg({ carrier, flight, from, to, day: julianDay(isoDate) })]);
}
