import { FlightInfoPayload } from '../flight/flight-info.model';

const CRLF = '\r\n';
const PICKUP_LENGTH_MS = 60 * 60 * 1000;
/** RFC 5545 asks for lines of at most 75 octets (bytes), not characters. */
const MAX_LINE_OCTETS = 75;
const DRIVER_NOTE = 'Your driver will be waiting at arrivals.';

/**
 * Builds an iCalendar (.ics) file for an airport pickup, following RFC 5545. No library: the format is small,
 * and a pure function is easy to test.
 *
 * Times are "floating" (no time zone, no Z). The arrival time is the airport's local time, which this app
 * doesn't know the zone of. A floating time shows as that same wall-clock time wherever the calendar is.
 * That is right for a guest who has landed there, and it never claims a zone that could be wrong.
 */
export function buildPickupCalendar(pickup: FlightInfoPayload, now: Date = new Date()): string {
  const start = parseArrival(pickup.arrivalDate, pickup.arrivalTime);
  const end = new Date(start.getTime() + PICKUP_LENGTH_MS);

  const description = [
    `Airline: ${pickup.airline}`,
    `Guests: ${pickup.numOfGuests}`,
    ...(pickup.comments ? [`Notes: ${pickup.comments}`] : []),
    DRIVER_NOTE,
  ].join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Monster Reservations Group//Airport Pickup//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    // The same flight on the same day always gets the same UID, so importing it twice updates one event.
    `UID:${pickup.flightNumber}-${pickup.arrivalDate}@monster-reservations`,
    `DTSTAMP:${formatUtc(now)}`,
    `DTSTART:${formatFloating(start)}`,
    `DTEND:${formatFloating(end)}`,
    `SUMMARY:${escapeText(`Airport pickup – ${pickup.flightNumber}`)}`,
    `DESCRIPTION:${escapeText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.map(fold).join(CRLF) + CRLF;
}

export function pickupCalendarFilename(pickup: FlightInfoPayload): string {
  const safe = (text: string) => text.replace(/[^A-Za-z0-9-]/g, '');
  return `airport-pickup-${safe(pickup.flightNumber)}-${safe(pickup.arrivalDate)}.ics`;
}

/**
 * RFC 5545 section 3.3.11: a backslash, semicolon and comma are escaped with a backslash,
 * and a line break becomes the two characters "\n".
 */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * RFC 5545 section 3.1: long lines are folded by inserting a line break and one space.
 * Counted in UTF-8 bytes, and never splitting a character (or an emoji) in half.
 */
export function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let octets = 0;

  for (const character of line) {
    const size = encoder.encode(character).length;
    // Continuation lines start with a space, which counts toward their 75.
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
    }
    current += character;
    octets += size;
  }
  parts.push(current);

  return parts.join(CRLF + ' ');
}

/** The arrival as a UTC Date holding the same wall-clock numbers, so adding an hour ignores daylight saving. */
function parseArrival(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hours, minutes));
}

const pad = (n: number, length = 2) => String(n).padStart(length, '0');

/** 20261222T150300 */
function formatFloating(date: Date): string {
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

/** 20261222T150300Z */
function formatUtc(date: Date): string {
  return `${formatFloating(date)}Z`;
}
