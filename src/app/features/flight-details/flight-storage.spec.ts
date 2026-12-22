import { FlightInfoPayload } from '../../core/flight/flight-info.model';
import {
  FlightDraft,
  clearFlightDraft,
  clearFlightSubmission,
  loadFlightDraft,
  loadFlightSubmission,
  saveFlightDraft,
  saveFlightSubmission,
} from './flight-storage';

const draft: FlightDraft = {
  airline: 'United Airlines',
  flightNumber: 'UA 1234',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  numOfGuests: 2,
  comments: '',
};

const payload: FlightInfoPayload = {
  airline: 'United Airlines',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  flightNumber: 'UA1234',
  numOfGuests: 2,
};

describe('flight storage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  describe('draft', () => {
    it('round-trips and clears', () => {
      expect(loadFlightDraft()).toBeNull();
      saveFlightDraft(draft);
      expect(loadFlightDraft()).toEqual(draft);
      clearFlightDraft();
      expect(loadFlightDraft()).toBeNull();
    });

    it('lives in sessionStorage, so it ends with the tab', () => {
      saveFlightDraft(draft);
      expect(sessionStorage.length).toBe(1);
      expect(localStorage.length).toBe(0);
    });

    it('treats corrupt data as no draft instead of throwing', () => {
      sessionStorage.setItem('flight-details-draft', '{not json');
      expect(loadFlightDraft()).toBeNull();
    });

    it('ignores stored values that are not objects', () => {
      sessionStorage.setItem('flight-details-draft', '"just a string"');
      expect(loadFlightDraft()).toBeNull();
    });
  });

  describe('submission', () => {
    const submission = { payload, submittedAt: '2026-12-21T08:30:00.000Z' };

    it('round-trips per user', () => {
      saveFlightSubmission('user-a', submission);
      expect(loadFlightSubmission('user-a')).toEqual(submission);
    });

    it('keeps users separate on a shared device', () => {
      saveFlightSubmission('user-a', submission);
      expect(loadFlightSubmission('user-b')).toBeNull();
    });

    it('clears only that user', () => {
      saveFlightSubmission('user-a', submission);
      saveFlightSubmission('user-b', submission);
      clearFlightSubmission('user-a');
      expect(loadFlightSubmission('user-a')).toBeNull();
      expect(loadFlightSubmission('user-b')).toEqual(submission);
    });

    it('rejects stored data missing the payload or timestamp', () => {
      localStorage.setItem('flight-details-submitted:user-a', JSON.stringify({ submittedAt: 'x' }));
      expect(loadFlightSubmission('user-a')).toBeNull();
      localStorage.setItem('flight-details-submitted:user-a', JSON.stringify({ payload }));
      expect(loadFlightSubmission('user-a')).toBeNull();
    });
  });

  describe('when storage is unavailable', () => {
    afterEach(() => vi.restoreAllMocks());

    it('does not throw on write, read or remove', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      });
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('Denied', 'SecurityError');
      });
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new DOMException('Denied', 'SecurityError');
      });

      expect(() => saveFlightDraft(draft)).not.toThrow();
      expect(loadFlightDraft()).toBeNull();
      expect(() => clearFlightDraft()).not.toThrow();
    });
  });
});
