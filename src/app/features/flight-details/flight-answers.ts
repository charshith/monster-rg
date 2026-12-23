import type { FlightInfoPayload } from '../../core/flight/flight-info.model';

/** What the guest has typed into the form, exactly as the controls hold it. */
export interface FlightAnswers {
  airline: string;
  flightNumber: string;
  arrivalDate: string;
  arrivalTime: string;
  numOfGuests: number | null;
  comments: string;
}

/** Cleans the typed answers into what the API expects: trimmed, upper-cased flight number without spaces, no empty notes. */
export function toPayload(answers: FlightAnswers): FlightInfoPayload {
  const comments = answers.comments.trim();
  return {
    airline: answers.airline.trim(),
    arrivalDate: answers.arrivalDate,
    arrivalTime: answers.arrivalTime,
    flightNumber: answers.flightNumber.replace(/\s+/g, '').toUpperCase(),
    numOfGuests: answers.numOfGuests as number,
    ...(comments && { comments }),
  };
}

/** The reverse, for filling the form from details that were already sent. */
export function toAnswers(payload: FlightInfoPayload): FlightAnswers {
  return { ...payload, comments: payload.comments ?? '' };
}

/** True when two payloads would send the same thing. Notes count as the same when both are blank. */
export function samePayload(a: FlightInfoPayload, b: FlightInfoPayload): boolean {
  return (
    a.airline === b.airline &&
    a.arrivalDate === b.arrivalDate &&
    a.arrivalTime === b.arrivalTime &&
    a.flightNumber === b.flightNumber &&
    a.numOfGuests === b.numOfGuests &&
    (a.comments ?? '') === (b.comments ?? '')
  );
}
