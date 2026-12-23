/**
 * Calendar dates and clock times are handled as plain strings ("2027-01-10", "14:30") in the guest's
 * local calendar, never as UTC instants. A flight lands on a wall-clock time at an airport whose
 * time zone this app doesn't know, so converting through UTC would only add errors.
 */

/** Formats a date as `YYYY-MM-DD` in the local time zone (not UTC). */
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
