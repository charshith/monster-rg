import { FlightAnswers } from './flight-answers';

const DRAFT_KEY = 'flight-details-draft';

/** What was typed, and which pickup it was an update to (null for a new flight). */
export interface FlightDraft extends FlightAnswers {
  pickupId?: string | null;
}

/**
 * A half-finished form, kept across an accidental refresh. Uses sessionStorage so it doesn't outlive
 * the tab on a shared device. What the guest has already sent is kept in Firestore, not here.
 */
export function saveFlightDraft(draft: FlightDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage can be unavailable (private mode, quota). Losing a draft isn't worth interrupting the guest.
  }
}

export function loadFlightDraft(): Partial<FlightDraft> | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed !== null && typeof parsed === 'object' ? (parsed as Partial<FlightDraft>) : null;
  } catch {
    return null;
  }
}

export function clearFlightDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // See saveFlightDraft.
  }
}
