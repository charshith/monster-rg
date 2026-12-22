/** Request body expected by the flight info endpoint. */
export interface FlightInfoPayload {
  airline: string;
  /** ISO calendar date, e.g. `2027-01-10`. */
  arrivalDate: string;
  /** 24-hour local time, e.g. `14:30`. */
  arrivalTime: string;
  flightNumber: string;
  numOfGuests: number;
  comments?: string;
}

export type SubmissionFailureKind =
  | 'offline'
  | 'timeout'
  | 'invalid'
  | 'unauthorized'
  | 'rate-limited'
  | 'server'
  | 'unknown';

/** A submission error already translated into something a guest can act on. */
export interface SubmissionFailure {
  kind: SubmissionFailureKind;
  /** Short headline, e.g. "You're offline". */
  title: string;
  /** What happened and what to do next, in plain language. */
  message: string;
  /** Shown small, so the guest can quote it if they contact the resort. e.g. "HTTP 503". */
  reference: string | null;
}
