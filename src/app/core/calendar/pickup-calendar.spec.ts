import { FlightInfoPayload } from '../flight/flight-info.model';
import { buildPickupCalendar, escapeText, fold, pickupCalendarFilename } from './pickup-calendar';

const PICKUP: FlightInfoPayload = {
  airline: 'United Airlines',
  arrivalDate: '2026-12-22',
  arrivalTime: '15:03',
  flightNumber: 'UA1234',
  numOfGuests: 2,
  comments: 'Child seat please',
};

const NOW = new Date(Date.UTC(2026, 11, 20, 8, 5, 9));

/** Reverses folding (RFC 5545 section 3.1), to read a property back the way a calendar app would. */
const unfold = (ics: string) => ics.replace(/\r\n[ \t]/g, '');
const lines = (ics: string) => unfold(ics).split('\r\n');
const property = (ics: string, name: string) => lines(ics).find((line) => line.startsWith(`${name}:`));

describe('buildPickupCalendar', () => {
  const ics = buildPickupCalendar(PICKUP, NOW);

  describe('format', () => {
    it('is one calendar holding one event', () => {
      const all = lines(ics);
      expect(all[0]).toBe('BEGIN:VCALENDAR');
      expect(all).toContain('VERSION:2.0');
      expect(all.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1);
      expect(all.filter((line) => line === 'END:VEVENT')).toHaveLength(1);
      expect(all.at(-2)).toBe('END:VCALENDAR');
    });

    it('ends every line with CRLF, and uses no bare line feeds', () => {
      expect(ics.endsWith('\r\n')).toBe(true);
      expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    });

    it('has the properties a calendar app needs', () => {
      for (const name of ['PRODID', 'UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY', 'DESCRIPTION']) {
        expect(property(ics, name), name).toBeDefined();
      }
    });

    it('keeps every line within 75 bytes', () => {
      const long = buildPickupCalendar({ ...PICKUP, comments: 'Please bring a large sign, two child seats; call +1 555 0100. '.repeat(8) }, NOW);
      const encoder = new TextEncoder();
      for (const line of long.split('\r\n')) {
        expect(encoder.encode(line).length, line).toBeLessThanOrEqual(75);
      }
    });
  });

  describe('the event', () => {
    it('is titled "Airport pickup – {flight number}"', () => {
      expect(property(ics, 'SUMMARY')).toBe('SUMMARY:Airport pickup – UA1234');
    });

    it('starts at the arrival date and time, and lasts one hour', () => {
      expect(property(ics, 'DTSTART')).toBe('DTSTART:20261222T150300');
      expect(property(ics, 'DTEND')).toBe('DTEND:20261222T160300');
    });

    it('uses floating local time, since the airport time zone is unknown', () => {
      expect(property(ics, 'DTSTART')).not.toMatch(/Z$|TZID/);
    });

    it('rolls over midnight and the new year', () => {
      const late = buildPickupCalendar({ ...PICKUP, arrivalDate: '2026-12-31', arrivalTime: '23:30' }, NOW);
      expect(property(late, 'DTSTART')).toBe('DTSTART:20261231T233000');
      expect(property(late, 'DTEND')).toBe('DTEND:20270101T003000');
    });

    it('handles a leap day', () => {
      const leap = buildPickupCalendar({ ...PICKUP, arrivalDate: '2028-02-28', arrivalTime: '23:45' }, NOW);
      expect(property(leap, 'DTEND')).toBe('DTEND:20280229T004500');
    });

    it('stamps when the file was made, in UTC', () => {
      expect(property(ics, 'DTSTAMP')).toBe('DTSTAMP:20261220T080509Z');
    });

    it('gives the same flight on the same day the same UID, so importing twice updates one event', () => {
      const again = buildPickupCalendar({ ...PICKUP, numOfGuests: 5 }, new Date());
      expect(property(again, 'UID')).toBe(property(ics, 'UID'));
      expect(property(ics, 'UID')).toBe('UID:UA1234-2026-12-22@monster-reservations');
    });
  });

  describe('description', () => {
    const description = unfold(ics).split('\r\n').find((line) => line.startsWith('DESCRIPTION:'))!;

    it('lists the airline, guests, notes and a line for the driver', () => {
      expect(description).toBe(
        'DESCRIPTION:Airline: United Airlines\\nGuests: 2\\nNotes: Child seat please\\nYour driver will be waiting at arrivals.',
      );
    });

    it('leaves the notes line out when there are no notes', () => {
      const { comments: _unused, ...withoutNotes } = PICKUP;
      const plain = property(buildPickupCalendar(withoutNotes, NOW), 'DESCRIPTION');
      expect(plain).toBe('DESCRIPTION:Airline: United Airlines\\nGuests: 2\\nYour driver will be waiting at arrivals.');
    });

    it('escapes commas, semicolons, backslashes and line breaks the guest typed', () => {
      const tricky = buildPickupCalendar({ ...PICKUP, comments: 'Two bags, one seat; gate B\\4\nCall me' }, NOW);
      expect(property(tricky, 'DESCRIPTION')).toContain('Notes: Two bags\\, one seat\\; gate B\\\\4\\nCall me');
    });

    it('cannot be tricked into adding extra calendar properties by a line break in the notes', () => {
      const attack = buildPickupCalendar({ ...PICKUP, comments: 'hi\r\nATTENDEE:mailto:evil@example.com' }, NOW);
      expect(lines(attack).some((line) => line.startsWith('ATTENDEE'))).toBe(false);
    });
  });
});

describe('escapeText', () => {
  it.each([
    ['plain text', 'plain text'],
    ['a,b', 'a\\,b'],
    ['a;b', 'a\\;b'],
    ['a\\b', 'a\\\\b'],
    ['line1\nline2', 'line1\\nline2'],
    ['line1\r\nline2', 'line1\\nline2'],
    ['a\\,;b', 'a\\\\\\,\\;b'],
  ])('turns %j into %j', (input, expected) => {
    expect(escapeText(input)).toBe(expected);
  });
});

describe('fold', () => {
  const octets = (text: string) => new TextEncoder().encode(text).length;

  it('leaves a short line alone', () => {
    expect(fold('SUMMARY:Short')).toBe('SUMMARY:Short');
  });

  it('keeps a line of exactly 75 bytes whole, and folds one of 76', () => {
    expect(fold('x'.repeat(75))).toBe('x'.repeat(75));
    expect(fold('x'.repeat(76))).toBe(`${'x'.repeat(75)}\r\n x`);
  });

  it('starts every continuation with one space and keeps it within 75 bytes', () => {
    const parts = fold('y'.repeat(400)).split('\r\n');
    expect(parts.length).toBeGreaterThan(4);
    parts.slice(1).forEach((part) => expect(part.startsWith(' ')).toBe(true));
    parts.forEach((part) => expect(octets(part)).toBeLessThanOrEqual(75));
  });

  it('unfolds back to exactly the original', () => {
    const original = 'DESCRIPTION:' + 'The quick brown fox, jumps; over the lazy dog. '.repeat(10);
    expect(fold(original).replace(/\r\n /g, '')).toBe(original);
  });

  it('counts bytes, not characters, and never splits a multi-byte character or an emoji', () => {
    const original = 'SUMMARY:' + 'é–✈️👨‍👩‍👧 '.repeat(30);
    const folded = fold(original);
    folded.split('\r\n').forEach((part) => expect(octets(part)).toBeLessThanOrEqual(75));
    expect(folded.replace(/\r\n /g, '')).toBe(original);
    expect(folded).not.toContain('\uFFFD');
  });
});

describe('pickupCalendarFilename', () => {
  it('names the file after the flight and day', () => {
    expect(pickupCalendarFilename(PICKUP)).toBe('airport-pickup-UA1234-2026-12-22.ics');
  });

  it('keeps unsafe characters out of the file name', () => {
    expect(pickupCalendarFilename({ ...PICKUP, flightNumber: 'U/A..12 34' })).toBe('airport-pickup-UA1234-2026-12-22.ics');
  });
});
