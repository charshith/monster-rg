import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** How far ahead a guest can plausibly book a transfer. */
export const MAX_DAYS_AHEAD = 365;

/**
 * Largest clock difference between two places on Earth (UTC-12 to UTC+14).
 *
 * The guest enters arrival time in the destination's local time, but we only know
 * the device's time zone. A guest in Sydney flying to Honolulu can land on what is
 * "yesterday" for their phone. So an arrival only counts as past once it's
 * earlier than now by more than this gap, meaning it's in the past everywhere.
 */
const MAX_TIME_ZONE_GAP_MS = 26 * 60 * 60 * 1000;

/**
 * Airline code (2 letters/digits), up to 4 digits, optional trailing letter. Spaces allowed. e.g. "UA 1234".
 * IATA codes can't be two digits, so "1234" (just the number) is rejected instead of read as code "12" + "34".
 */
const FLIGHT_NUMBER_PATTERN = /^(?!\d{2})[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/i;

/** Formats a date as `YYYY-MM-DD` in the guest's local time zone (not UTC). */
export function toLocalIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** The earliest arrival date that could still be in the future somewhere. */
export function earliestArrivalDate(now: Date = new Date()): string {
  return toLocalIsoDate(new Date(now.getTime() - MAX_TIME_ZONE_GAP_MS));
}

/** Parses a `YYYY-MM-DD` string as a local date. Returns null if it's missing or invalid. */
export function parseLocalDate(date: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match.map(Number);
  return new Date(year, month - 1, day);
}

/** Parses `YYYY-MM-DD` and `HH:mm` strings as a local date-time. Returns null if either is missing or invalid. */
export function parseLocalDateTime(date: string, time: string): Date | null {
  const day = parseLocalDate(date);
  const timeMatch = /^(\d{2}):(\d{2})/.exec(time);
  if (!day || !timeMatch) {
    return null;
  }
  const [, hours, minutes] = timeMatch.map(Number);
  day.setHours(hours, minutes);
  return day;
}

export function flightNumberValidator(control: AbstractControl<string>): ValidationErrors | null {
  const value = control.value.trim();
  return value === '' || FLIGHT_NUMBER_PATTERN.test(value) ? null : { flightNumber: true };
}

export function wholeNumberValidator(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  return value === null || Number.isInteger(value) ? null : { wholeNumber: true };
}

/** The arrival date can't be past everywhere on Earth, or unreasonably far away. */
export function arrivalDateValidator(now: () => Date = () => new Date()): ValidatorFn {
  return (control) => {
    const value = control.value as string;
    if (!value) {
      return null;
    }
    const today = now();
    if (value < earliestArrivalDate(today)) {
      return { pastDate: true };
    }
    if (value > toLocalIsoDate(addDays(today, MAX_DAYS_AHEAD))) {
      return { tooFarAhead: true };
    }
    return null;
  };
}

/** Catches a valid date combined with a time that has already passed everywhere. */
export function arrivalNotInPastValidator(now: () => Date = () => new Date()): ValidatorFn {
  return (group) => {
    const arrival = parseLocalDateTime(group.get('arrivalDate')?.value, group.get('arrivalTime')?.value);
    const isPast = arrival !== null && arrival.getTime() < now().getTime() - MAX_TIME_ZONE_GAP_MS;
    return isPast ? { arrivalInPast: true } : null;
  };
}
