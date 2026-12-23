/**
 * Reads the text of an airline boarding pass barcode, which follows IATA Resolution 792 (BCBP).
 * Pure functions with no framework in them, so it is easy to test, and Node can run this file directly.
 *
 * The part of a pass this app needs is fixed-width text:
 *
 *   M1DESMARAIS/LUC       EABC123 YULFRAAC 0834 326J001A0025 100
 *   ^^|name (20)          ^|PNR(7) |from|to |carrier|flight|day|...|field size (2, hex)
 *
 * A pass has one to four "legs" (flights). Each leg is a 37-character block, followed by an optional
 * variable section whose length is given in the last two characters of the block.
 */

export interface BcbpLeg {
  /** Two-character airline code, e.g. "UA". */
  carrier: string;
  /** Flight number without leading zeros, with its letter suffix if it has one, e.g. "834" or "7A". */
  flightNumber: string;
  /** Day of the year the flight leaves, 1 to 366. The pass carries no year. */
  flightDay: number;
  /** Departure and arrival airports, e.g. "ORD" and "DEN". */
  from: string;
  to: string;
}

export type BcbpResult =
  | { ok: true; legs: BcbpLeg[] }
  /** "not-a-pass": some other barcode. "unreadable": it looks like a pass, but this app can't use it. */
  | { ok: false; reason: 'not-a-pass' | 'unreadable' };

const HEADER_LENGTH = 23;
const LEG_LENGTH = 37;
const MAX_LEGS = 4;

/** Reads every flight on the pass, in order. */
export function parseBcbp(text: string): BcbpResult {
  // Format code "M", then the number of legs (1-4), then enough text for at least one leg.
  if (!/^M[1-4]/.test(text) || text.length < HEADER_LENGTH + LEG_LENGTH) {
    return { ok: false, reason: 'not-a-pass' };
  }

  const legCount = Number(text[1]);
  const legs: BcbpLeg[] = [];
  let start = HEADER_LENGTH;

  for (let index = 0; index < legCount; index++) {
    const block = text.slice(start, start + LEG_LENGTH);
    if (block.length < LEG_LENGTH) {
      return unreadable(); // the barcode was cut short
    }

    const leg = readLeg(block);
    const variableSize = /^[0-9A-F]{2}$/i.test(block.slice(35, 37)) ? parseInt(block.slice(35, 37), 16) : NaN;
    if (!leg || Number.isNaN(variableSize)) {
      return unreadable();
    }

    legs.push(leg);
    start += LEG_LENGTH + variableSize;
  }

  return legs.length === legCount && legs.length <= MAX_LEGS ? { ok: true, legs } : unreadable();
}

const unreadable = (): BcbpResult => ({ ok: false, reason: 'unreadable' });

function readLeg(block: string): BcbpLeg | null {
  const from = block.slice(7, 10);
  const to = block.slice(10, 13);
  const carrier = block.slice(13, 16).trimEnd();
  const flight = /^\s*(\d{1,4})([A-Z]?)\s*$/.exec(block.slice(16, 21));
  const flightDay = Number(block.slice(21, 24));

  const valid =
    /^[A-Z]{3}$/.test(from) &&
    /^[A-Z]{3}$/.test(to) &&
    /^[A-Z0-9]{2}$/.test(carrier) && // a three-character designator can't be used as a flight number prefix
    flight !== null &&
    /^\d{3}$/.test(block.slice(21, 24)) &&
    flightDay >= 1 &&
    flightDay <= 366;
  if (!valid) {
    return null;
  }

  return { carrier, flightNumber: `${Number(flight[1])}${flight[2]}`, flightDay, from, to };
}

/**
 * Turns the day of the year on a boarding pass into a date. The pass has no year, so this picks the one that
 * puts the flight closest to today: a pass is only ever scanned shortly before or after its flight, so a day
 * number just after New Year, read in late December, means next year. Returns null for a day that exists in no
 * nearby year (366 outside a leap year).
 */
export function resolveFlightDate(flightDay: number, today: Date = new Date()): string | null {
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let best: { time: number; distance: number } | null = null;

  for (const year of [today.getFullYear() - 1, today.getFullYear(), today.getFullYear() + 1]) {
    const time = Date.UTC(year, 0, flightDay);
    if (new Date(time).getUTCFullYear() !== year) {
      continue; // day 366 spilled into the next year, so this year has no such day
    }
    const distance = Math.abs(time - todayUtc);
    if (best === null || distance < best.distance) {
      best = { time, distance };
    }
  }

  return best === null ? null : new Date(best.time).toISOString().slice(0, 10);
}
