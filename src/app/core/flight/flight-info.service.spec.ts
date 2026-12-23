import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { FlightInfoPayload, SubmissionFailure } from './flight-info.model';
import { FlightInfoService } from './flight-info.service';

const payload: FlightInfoPayload = {
  airline: 'United Airlines',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  flightNumber: 'UA1234',
  numOfGuests: 2,
  comments: 'Child seat please',
};

describe('FlightInfoService', () => {
  let service: FlightInfoService;
  let http: HttpTestingController;

  /** Sends the payload and returns whichever failure the service reports. */
  function failWith(respond: (request: ReturnType<HttpTestingController['expectOne']>) => void): SubmissionFailure {
    let failure: SubmissionFailure | undefined;
    service.submit(payload).subscribe({ error: (error: SubmissionFailure) => (failure = error) });
    respond(http.expectOne(environment.flightApi.url));
    expect(failure).toBeDefined();
    return failure!;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(FlightInfoService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('request', () => {
    it('POSTs the payload to the challenge URL', () => {
      service.submit(payload).subscribe();
      const request = http.expectOne(environment.flightApi.url);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual(payload);
      request.flush('true');
    });

    it('sends the token and candidate headers', () => {
      service.submit(payload).subscribe();
      const request = http.expectOne(environment.flightApi.url);
      expect(request.request.headers.get('token')).toBe(environment.flightApi.token);
      expect(request.request.headers.get('candidate')).toBe(environment.flightApi.candidateName);
      // The brief requires the candidate header to carry the full name, so pin the exact value.
      expect(request.request.headers.get('candidate')).toBe('Harshith Charugulla');
      request.flush('true');
    });

    it('reads the reply as text, so a plain-text success body is not a parse error', () => {
      let completed = false;
      service.submit(payload).subscribe({ complete: () => (completed = true) });
      http.expectOne(environment.flightApi.url).flush('OK', { status: 200, statusText: 'OK' });
      expect(completed).toBe(true);
    });
  });

  describe('failures', () => {
    it('reports being offline without sending anything', () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      let failure: SubmissionFailure | undefined;
      service.submit(payload).subscribe({ error: (error: SubmissionFailure) => (failure = error) });

      http.expectNone(environment.flightApi.url);
      expect(failure).toMatchObject({ kind: 'offline', title: "You're offline", reference: null });
    });

    it('explains a request that never got a response', () => {
      const failure = failWith((request) => request.error(new ProgressEvent('error')));
      expect(failure.kind).toBe('offline');
      expect(failure.title).toBe("We couldn't reach the booking system");
      expect(failure.reference).toBeNull();
    });

    it('says "offline", not "could not reach", when the connection drops while sending', () => {
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      let failure: SubmissionFailure | undefined;
      service.submit(payload).subscribe({ error: (error: SubmissionFailure) => (failure = error) });
      const request = http.expectOne(environment.flightApi.url);

      online.mockReturnValue(false); // the Wi-Fi goes away mid-request
      request.error(new ProgressEvent('error'));
      expect(failure).toMatchObject({ kind: 'offline', title: "You're offline" });
    });

    it.each([400, 422])('maps %i to "invalid" with an error code', (status) => {
      const failure = failWith((request) => request.flush('Bad request', { status, statusText: 'Bad' }));
      expect(failure).toMatchObject({ kind: 'invalid', reference: `HTTP ${status}` });
    });

    it.each([401, 403])('maps %i (our token refused) to "not your fault"', (status) => {
      const failure = failWith((request) => request.flush('Unauthorized', { status, statusText: 'No' }));
      expect(failure.kind).toBe('unauthorized');
      expect(failure.message).toContain('not something you did');
      expect(failure.reference).toBe(`HTTP ${status}`);
    });

    it('maps 429 to a wait-and-retry message', () => {
      const failure = failWith((request) => request.flush('', { status: 429, statusText: 'Too Many' }));
      expect(failure).toMatchObject({ kind: 'rate-limited', reference: 'HTTP 429' });
    });

    it.each([500, 502, 503])('maps %i to a server problem', (status) => {
      const failure = failWith((request) => request.flush('', { status, statusText: 'Err' }));
      expect(failure).toMatchObject({ kind: 'server', reference: `HTTP ${status}` });
    });

    it('falls back to a generic message for anything else, such as 404', () => {
      const failure = failWith((request) => request.flush('', { status: 404, statusText: 'Not Found' }));
      expect(failure).toMatchObject({ kind: 'unknown', reference: 'HTTP 404' });
    });

    it('gives up after 20 seconds instead of hanging', () => {
      vi.useFakeTimers();
      let failure: SubmissionFailure | undefined;
      service.submit(payload).subscribe({ error: (error: SubmissionFailure) => (failure = error) });
      http.expectOne(environment.flightApi.url);

      vi.advanceTimersByTime(19_999);
      expect(failure).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(failure).toMatchObject({ kind: 'timeout', title: 'This is taking too long' });
    });

    it('does not leak a technical error if something unexpected is thrown', () => {
      vi.spyOn(TestBed.inject(HttpClient), 'post').mockReturnValue(throwError(() => new TypeError('x is not a function')));
      let failure: SubmissionFailure | undefined;
      service.submit(payload).subscribe({ error: (error: SubmissionFailure) => (failure = error) });

      expect(failure).toMatchObject({ kind: 'unknown', title: 'Something went wrong', reference: null });
      expect(failure?.message).not.toContain('x is not a function');
    });

    it('gives every failure a title and a next step the guest can act on', () => {
      for (const status of [400, 401, 429, 500, 404]) {
        const failure = failWith((request) => request.flush('', { status, statusText: 'x' }));
        expect(failure.title.length).toBeGreaterThan(0);
        expect(failure.message.length).toBeGreaterThan(0);
      }
    });
  });
});
