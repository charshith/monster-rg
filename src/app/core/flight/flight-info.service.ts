import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, TimeoutError, catchError, map, throwError, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { FlightInfoPayload, SubmissionFailure } from './flight-info.model';

const REQUEST_TIMEOUT_MS = 20_000;

@Injectable({ providedIn: 'root' })
export class FlightInfoService {
  private readonly http = inject(HttpClient);

  /** Sends the guest's flight details. Errors are mapped to {@link SubmissionFailure}. */
  submit(payload: FlightInfoPayload): Observable<void> {
    // Fail straight away instead of waiting for the browser to give up on a dead connection.
    if (!navigator.onLine) {
      return throwError(() => offlineFailure());
    }

    const { url, token, candidateName } = environment.flightApi;

    return this.http
      .post(url, payload, {
        headers: { token, candidate: candidateName },
        // The endpoint replies with plain text, so skip JSON parsing.
        responseType: 'text',
      })
      .pipe(
        timeout(REQUEST_TIMEOUT_MS),
        map(() => undefined),
        catchError((error: unknown) => throwError(() => toSubmissionFailure(error))),
      );
  }
}

function offlineFailure(): SubmissionFailure {
  return {
    kind: 'offline',
    title: "You're offline",
    message: 'Check your Wi-Fi or mobile data, then try again.',
    reference: null,
  };
}

function toSubmissionFailure(error: unknown): SubmissionFailure {
  if (error instanceof TimeoutError) {
    return {
      kind: 'timeout',
      title: 'This is taking too long',
      message: 'Your connection may be slow, or the booking system is busy. Please try again.',
      reference: null,
    };
  }

  if (!(error instanceof HttpErrorResponse)) {
    return unknownFailure(null);
  }

  const { status } = error;
  const reference = status ? `HTTP ${status}` : null;

  // Status 0: the request never got a response (no connection, DNS, CORS, blocked by an extension).
  if (status === 0) {
    return navigator.onLine
      ? {
          kind: 'offline',
          title: "We couldn't reach the booking system",
          message: 'Please check your connection and try again. If you use an ad or privacy blocker, try turning it off for this page.',
          reference: null,
        }
      : offlineFailure();
  }

  if (status === 400 || status === 422) {
    // The form is validated first, so this means the system read the request differently from us.
    return {
      kind: 'invalid',
      title: "The booking system couldn't accept these details",
      message: 'Please check each field and try again. If it keeps happening, contact the resort team.',
      reference,
    };
  }

  if (status === 401 || status === 403) {
    // Our API token was refused. Nothing the guest entered or can change.
    return {
      kind: 'unauthorized',
      title: "Sending isn't working right now",
      message: "This is a problem on our side, not something you did. Please try again later, or contact the resort team.",
      reference,
    };
  }

  if (status === 429) {
    return {
      kind: 'rate-limited',
      title: 'Too many attempts',
      message: 'Please wait a minute, then try again.',
      reference,
    };
  }

  if (status >= 500) {
    return {
      kind: 'server',
      title: 'The booking system is having trouble',
      message: "This is on our side, and it's usually brief. Please try again in a few minutes.",
      reference,
    };
  }

  return unknownFailure(reference);
}

function unknownFailure(reference: string | null): SubmissionFailure {
  return {
    kind: 'unknown',
    title: 'Something went wrong',
    message: 'Please try again. If it keeps happening, contact the resort team.',
    reference,
  };
}
