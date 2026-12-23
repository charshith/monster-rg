import { parseLocalDateTime } from '../dates/local-dates';
import { FlightInfoPayload } from '../flight/flight-info.model';

/** A flight the guest sent to the resort, as kept in their history. */
export interface Pickup {
  /** Empty for a pickup that was sent but could not be saved to history. */
  id: string;
  /** Exactly what was sent to the resort's system. */
  payload: FlightInfoPayload;
  /** ISO timestamps. They are the same until the pickup is updated. */
  createdAt: string;
  updatedAt: string;
  /**
   * Minutes the guest's clock was ahead of UTC when they entered the arrival time (IST is +330). It says which
   * time zone the arrival time was written in, so "has it landed?" gives the same answer wherever the guest
   * opens the app. Missing on pickups saved before this was recorded.
   */
  utcOffsetMinutes?: number;
}

/** The guest's current offset from UTC in minutes, ahead being positive. */
export function currentUtcOffsetMinutes(now: Date = new Date()): number {
  // getTimezoneOffset is behind-positive, so flip it. "|| 0" avoids a negative zero.
  return -now.getTimezoneOffset() || 0;
}

/**
 * A pickup can be changed until the plane lands. The arrival time is read in the time zone the guest was in when
 * they entered it (`utcOffsetMinutes`), so opening the app somewhere else doesn't move the landing. The app can't
 * look up the airport's own zone. Pickups saved without an offset fall back to the guest's current clock.
 */
export function isPickupEditable(pickup: Pickup, now: Date = new Date()): boolean {
  const arrival = parseLocalDateTime(pickup.payload.arrivalDate, pickup.payload.arrivalTime);
  if (arrival === null) {
    return false;
  }
  if (typeof pickup.utcOffsetMinutes !== 'number') {
    return arrival.getTime() > now.getTime();
  }
  const wallClockAsUtc = Date.UTC(arrival.getFullYear(), arrival.getMonth(), arrival.getDate(), arrival.getHours(), arrival.getMinutes());
  return wallClockAsUtc - pickup.utcOffsetMinutes * 60_000 > now.getTime();
}

/** The same flight on the same day: what makes a new submission look like a repeat of an old one. */
export function isSameFlight(a: FlightInfoPayload, b: FlightInfoPayload): boolean {
  return a.flightNumber === b.flightNumber && a.arrivalDate === b.arrivalDate;
}
