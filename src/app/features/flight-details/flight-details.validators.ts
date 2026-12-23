import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { addDays, parseLocalDate, parseLocalDateTime, toLocalIsoDate } from '../../core/dates/local-dates';

// Re-exported so existing imports keep working. The helpers now live in core/dates.
export { addDays, parseLocalDate, parseLocalDateTime, toLocalIsoDate };

/** How far ahead a guest can plausibly book a transfer. */
export const MAX_DAYS_AHEAD = 365;

/**
 * Airline code (2 letters/digits), up to 4 digits, optional trailing letter. Spaces allowed. e.g. "UA 1234".
 * IATA codes can't be two digits, so "1234" (just the number) is rejected instead of read as code "12" + "34".
 */
const FLIGHT_NUMBER_PATTERN = /^(?!\d{2})[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/i;

/** The earliest arrival date a guest can pick: today, on their own clock. */
export function earliestArrivalDate(now: Date = new Date()): string {
  return toLocalIsoDate(now);
}

export function flightNumberValidator(control: AbstractControl<string>): ValidationErrors | null {
  const value = control.value.trim();
  return value === '' || FLIGHT_NUMBER_PATTERN.test(value) ? null : { flightNumber: true };
}

export function wholeNumberValidator(control: AbstractControl<number | null>): ValidationErrors | null {
  const value = control.value;
  return value === null || Number.isInteger(value) ? null : { wholeNumber: true };
}

/** The arrival date can't be before today, or unreasonably far away. */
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

/** Catches a valid date combined with a time that has already passed today. */
export function arrivalNotInPastValidator(now: () => Date = () => new Date()): ValidatorFn {
  return (group) => {
    const arrival = parseLocalDateTime(group.get('arrivalDate')?.value, group.get('arrivalTime')?.value);
    const isPast = arrival !== null && arrival.getTime() < now().getTime();
    return isPast ? { arrivalInPast: true } : null;
  };
}
