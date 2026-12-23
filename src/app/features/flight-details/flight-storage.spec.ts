import { FlightDraft, clearFlightDraft, loadFlightDraft, saveFlightDraft } from './flight-storage';

const draft: FlightDraft = {
  airline: 'United Airlines',
  flightNumber: 'UA 1234',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  numOfGuests: 2,
  comments: '',
};

describe('flight draft storage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('round-trips and clears', () => {
    expect(loadFlightDraft()).toBeNull();
    saveFlightDraft(draft);
    expect(loadFlightDraft()).toEqual(draft);
    clearFlightDraft();
    expect(loadFlightDraft()).toBeNull();
  });

  it('remembers which pickup the draft was an update to, so a refresh stays in that update', () => {
    saveFlightDraft({ ...draft, pickupId: 'pickup-7' });
    expect(loadFlightDraft()?.pickupId).toBe('pickup-7');
  });

  it('remembers a new flight as having no pickup', () => {
    saveFlightDraft({ ...draft, pickupId: null });
    expect(loadFlightDraft()?.pickupId).toBeNull();
  });

  it('lives in sessionStorage, so it ends with the tab', () => {
    saveFlightDraft(draft);
    expect(sessionStorage.length).toBe(1);
    expect(localStorage.length).toBe(0);
  });

  it('keeps nothing about what was sent, which now lives in the guest\'s account', () => {
    saveFlightDraft(draft);
    clearFlightDraft();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('treats corrupt data as no draft instead of throwing', () => {
    sessionStorage.setItem('flight-details-draft', '{not json');
    expect(loadFlightDraft()).toBeNull();
  });

  it('ignores stored values that are not objects', () => {
    sessionStorage.setItem('flight-details-draft', '"just a string"');
    expect(loadFlightDraft()).toBeNull();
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
