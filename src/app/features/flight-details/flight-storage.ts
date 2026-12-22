import { FlightInfoPayload } from '../../core/flight/flight-info.model';

const DRAFT_KEY = 'flight-details-draft';
const SUBMISSION_KEY_PREFIX = 'flight-details-submitted:';

export interface FlightDraft {
  airline: string;
  flightNumber: string;
  arrivalDate: string;
  arrivalTime: string;
  numOfGuests: number | null;
  comments: string;
}

export interface FlightSubmission {
  payload: FlightInfoPayload;
  /** ISO timestamp of when the details were accepted. */
  submittedAt: string;
}

/**
 * A half-finished form, kept across an accidental refresh. Uses sessionStorage
 * so it doesn't outlive the tab on a shared device.
 */
export function saveFlightDraft(draft: FlightDraft): void {
  write(sessionStorage, DRAFT_KEY, draft);
}

export function loadFlightDraft(): Partial<FlightDraft> | null {
  return read<Partial<FlightDraft>>(sessionStorage, DRAFT_KEY);
}

export function clearFlightDraft(): void {
  remove(sessionStorage, DRAFT_KEY);
}

/**
 * The last details a guest sent, so coming back from the email link shows
 * "already sent" instead of an empty form that invites a duplicate.
 * Keyed by user, and cleared on sign-out.
 */
export function saveFlightSubmission(uid: string, submission: FlightSubmission): void {
  write(localStorage, SUBMISSION_KEY_PREFIX + uid, submission);
}

export function loadFlightSubmission(uid: string): FlightSubmission | null {
  const submission = read<FlightSubmission>(localStorage, SUBMISSION_KEY_PREFIX + uid);
  return submission?.payload && submission.submittedAt ? submission : null;
}

export function clearFlightSubmission(uid: string): void {
  remove(localStorage, SUBMISSION_KEY_PREFIX + uid);
}

// Storage can be unavailable (private mode, quota, disabled cookies). Losing a
// draft or a confirmation is not worth interrupting the guest, so failures are ignored.

function write(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* see note above */
  }
}

function read<T extends object>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed !== null && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function remove(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* see note above */
  }
}
