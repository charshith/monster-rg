import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import { Airline, AirlineDirectory } from '../../core/airlines/airline-directory.service';
import { Announcer } from '../../core/a11y/announcer.service';
import { AuthService } from '../../core/auth/auth.service';
import { FlightInfoPayload, SubmissionFailure } from '../../core/flight/flight-info.model';
import { FlightInfoService } from '../../core/flight/flight-info.service';
import { blur, buttonLabeled, click, query, submit, textOf, type } from '../../../testing/dom-helpers';
import { FlightDetails } from './flight-details';
import { addDays, toLocalIsoDate } from './flight-details.validators';
import { loadFlightDraft, loadFlightSubmission, saveFlightDraft, saveFlightSubmission } from './flight-storage';

const UID = 'user-1';

const AIRLINES: Airline[] = [
  { name: 'United Airlines', code: 'UA' },
  { name: 'Delta Air Lines', code: 'DL' },
];

const daysFromNow = (days: number) => toLocalIsoDate(addDays(new Date(), days));

const SERVER_ERROR: SubmissionFailure = {
  kind: 'server',
  title: 'The booking system is having trouble',
  message: "This is on our side, and it's usually brief. Please try again in a few minutes.",
  reference: 'HTTP 503',
};

describe('FlightDetails', () => {
  /** Stands in for the shared announcer, so tests can check what would be spoken. */
  const announce = vi.fn();
  let displayName: string | null;
  let submitRequest: ReturnType<typeof vi.fn<(payload: FlightInfoPayload) => Observable<void>>>;
  let response: Subject<void>;

  function render() {
    TestBed.configureTestingModule({
      providers: [
        { provide: FlightInfoService, useValue: { submit: submitRequest } },
        { provide: Announcer, useValue: { announce, clear: vi.fn() } },
        {
          provide: AuthService,
          useValue: { uid: () => UID, displayName: () => displayName, email: () => 'harshith@example.com' },
        },
        {
          provide: AirlineDirectory,
          useValue: {
            search: (text: string) =>
              AIRLINES.filter((airline) => airline.name.toLowerCase().includes(text.trim().toLowerCase())),
            findByCode: (code: string) => AIRLINES.find((airline) => airline.code === code.toUpperCase()) ?? null,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(FlightDetails);
    fixture.detectChanges();
    return fixture;
  }

  type Fixture = ReturnType<typeof render>;

  const value = (fixture: Fixture, selector: string) => query<HTMLInputElement>(fixture, selector)!.value;
  const settle = async (fixture: Fixture) => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  /** Fills every required field with valid answers. Pass overrides to change one. */
  async function fillForm(
    fixture: Fixture,
    answers: Partial<Record<'airline' | 'flightNumber' | 'date' | 'time' | 'guests' | 'comments', string>> = {},
  ) {
    const a = {
      airline: 'United Airlines',
      flightNumber: 'UA 1234',
      date: daysFromNow(30),
      time: '14:30',
      guests: '2',
      comments: '',
      ...answers,
    };
    await type(fixture, '#flightNumber', a.flightNumber);
    await type(fixture, '#airline', a.airline); // after the flight number, so it wins over the automatic fill-in
    await type(fixture, '#arrivalDate', a.date);
    await type(fixture, '#arrivalTime', a.time);
    await type(fixture, '#numOfGuests', a.guests);
    if (a.comments) {
      await type(fixture, '#comments', a.comments);
    }
  }

  const sentPayload = () => submitRequest.mock.calls[0][0];

  beforeEach(() => {
    announce.mockClear();
    displayName = 'Harshith Kumar';
    sessionStorage.clear();
    localStorage.clear();
    response = new Subject<void>();
    submitRequest = vi.fn<(payload: FlightInfoPayload) => Observable<void>>().mockReturnValue(response);
    // jsdom doesn't implement these. The app calls them to keep the right thing in view.
    vi.stubGlobal('scrollTo', vi.fn());
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => vi.unstubAllGlobals());

  describe('first visit', () => {
    it('shows step 2 and a heading that says what this is for', () => {
      const fixture = render();
      expect(textOf(fixture, '[aria-current="step"]')).toContain('Flight details');
      expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
      expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
    });

    it('starts with one guest, and offers no way back to earlier details', () => {
      const fixture = render();
      expect(value(fixture, '#numOfGuests')).toBe('1');
      expect(buttonLabeled(fixture, /Cancel and keep/)).toBeNull();
    });

    it('puts the flight number first, because the guest reads it off their ticket', () => {
      const fixture = render();
      const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('label')].map((l) => l.htmlFor);
      expect(labels.indexOf('flightNumber')).toBeLessThan(labels.indexOf('airline'));
    });
  });

  describe('validation', () => {
    it('blocks sending and explains every missing answer', async () => {
      const fixture = render();
      await submit(fixture);

      expect(submitRequest).not.toHaveBeenCalled();
      expect(textOf(fixture, '#flightNumber-error')).toBe('Enter your flight number, for example UA 1234.');
      expect(textOf(fixture, '#airline-error')).toBe('Tell us which airline you are flying with.');
      expect(textOf(fixture, '#arrivalDate-error')).toBe('Choose the day you land.');
      expect(textOf(fixture, '#arrivalTime-error')).toBe('Choose the time you land.');
    });

    it('moves focus to the first problem', async () => {
      const fixture = render();
      await submit(fixture);
      await settle(fixture);
      expect(document.activeElement?.id).toBe('flightNumber');
    });

    it('does not shout at a field the guest has not touched yet', () => {
      const fixture = render();
      expect(query(fixture, '.error')).toBeNull();
    });

    it('shows a field\'s error once the guest leaves it empty', async () => {
      const fixture = render();
      await blur(fixture, '#arrivalTime');
      expect(textOf(fixture, '#arrivalTime-error')).toBe('Choose the time you land.');
    });

    it('rejects something that does not look like a flight number', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UNITED');
      await blur(fixture, '#flightNumber');
      expect(textOf(fixture, '#flightNumber-error')).toContain("doesn't look like a flight number");
    });

    it('rejects an arrival date that has already passed everywhere', async () => {
      const fixture = render();
      await fillForm(fixture, { date: daysFromNow(-5) });
      await submit(fixture);
      expect(textOf(fixture, '#arrivalDate-error')).toBe('That date has already passed. Please check the day you land.');
      expect(submitRequest).not.toHaveBeenCalled();
    });

    it('rejects an arrival more than a year away', async () => {
      const fixture = render();
      await fillForm(fixture, { date: daysFromNow(400) });
      await submit(fixture);
      expect(textOf(fixture, '#arrivalDate-error')).toContain('more than a year away');
    });

    it('rejects too few or too many guests', async () => {
      const fixture = render();
      await fillForm(fixture, { guests: '0' });
      await submit(fixture);
      expect(textOf(fixture, '#numOfGuests-error')).toBe('You need at least 1 guest.');

      await type(fixture, '#numOfGuests', '21');
      expect(textOf(fixture, '#numOfGuests-error')).toContain('larger than 20');
      expect(query(fixture, '#numOfGuests')?.getAttribute('aria-describedby')).toBe('numOfGuests-error');
    });

    it('asks for shorter notes rather than losing the end of them', async () => {
      const fixture = render();
      await fillForm(fixture, { comments: 'x'.repeat(501) });
      await submit(fixture);
      expect(textOf(fixture, '#comments-error')).toBe('Please keep notes under 500 characters.');
      expect(submitRequest).not.toHaveBeenCalled();
    });

    it('accepts notes of exactly 500 characters', async () => {
      const fixture = render();
      await fillForm(fixture, { comments: 'x'.repeat(500) });
      await submit(fixture);
      expect(submitRequest).toHaveBeenCalledTimes(1);
    });

    it('asks for a shorter airline name when it is over 60 characters', async () => {
      const fixture = render();
      await fillForm(fixture, { airline: 'A'.repeat(61) });
      await submit(fixture);
      expect(textOf(fixture, '#airline-error')).toContain('60 characters');
    });

    it('counts the characters in the notes', async () => {
      const fixture = render();
      await type(fixture, '#comments', 'hello');
      expect(textOf(fixture, '.hint--end')).toBe('5 / 500');
    });
  });

  describe('confirmations under the fields', () => {
    // A fixed "today" (Mon, Jun 15, 2026), so weekdays and the year rule never drift with the real date.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 5, 15, 9, 0));
    });
    afterEach(() => vi.useRealTimers());

    it('spells the date out, so day and month cannot be mixed up', async () => {
      const fixture = render();
      await type(fixture, '#arrivalDate', '2026-12-22');
      expect(textOf(fixture, '#arrivalDate-hint')).toBe('Tuesday, December 22');
    });

    it('adds the year only when the date is not in the current year', async () => {
      const fixture = render();
      await type(fixture, '#arrivalDate', '2027-01-10');
      expect(textOf(fixture, '#arrivalDate-hint')).toBe('Sunday, January 10, 2027');
    });

    it('goes back to the plain hint when the date is cleared', async () => {
      const fixture = render();
      await type(fixture, '#arrivalDate', '2026-12-22');
      await type(fixture, '#arrivalDate', '');
      expect(textOf(fixture, '#arrivalDate-hint')).toBe('The day you land, not the day you depart.');
    });

    it.each([
      ['14:18', 'Lands 2:18 PM local'],
      ['02:18', 'Lands 2:18 AM local'],
      ['00:05', 'Lands 12:05 AM local'],
      ['12:00', 'Lands 12:00 PM local'],
      ['23:59', 'Lands 11:59 PM local'],
    ])('repeats %s in 12-hour form, so an AM/PM slip is easy to spot', async (time, expected) => {
      const fixture = render();
      await type(fixture, '#arrivalTime', time);
      expect(textOf(fixture, '#arrivalTime-hint')).toBe(expected);
    });

    it('goes back to the plain hint when the time is cleared', async () => {
      const fixture = render();
      await type(fixture, '#arrivalTime', '14:18');
      await type(fixture, '#arrivalTime', '');
      expect(textOf(fixture, '#arrivalTime-hint')).toBe('Local time at the airport you land in.');
    });

    it('shows a problem instead of a confirmation when the date has already passed', async () => {
      const fixture = render();
      await type(fixture, '#arrivalDate', '2026-06-01');
      await blur(fixture, '#arrivalDate');
      expect(textOf(fixture, '#arrivalDate-error')).toContain('already passed');
      expect(query(fixture, 'app-field-confirmation[id="arrivalDate-hint"]')).toBeNull();
    });

    it('uses a sparkle for what we filled in and a tick for what we read back', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#arrivalDate', '2026-12-22');
      const icons = (id: string) => query(fixture, `#${id} svg path`)?.getAttribute('d');

      expect(icons('airline-hint')).not.toBe(icons('arrivalDate-hint'));
      expect(icons('arrivalDate-hint')).toBe('M3.5 8.5l3 3 6-7');
    });

    it('leaves speaking to the shared announcer, so nothing is read twice', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#arrivalDate', '2026-12-22');
      await type(fixture, '#arrivalTime', '14:18');
      for (const id of ['airline-hint', 'arrivalDate-hint', 'arrivalTime-hint']) {
        expect(query(fixture, `#${id}`)?.hasAttribute('aria-live'), id).toBe(false);
      }
    });
  });

  describe('guest stepper', () => {
    it('adds and removes guests', async () => {
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, 'More guests'));
      await click(fixture, buttonLabeled(fixture, 'More guests'));
      expect(value(fixture, '#numOfGuests')).toBe('3');
      await click(fixture, buttonLabeled(fixture, 'Fewer guests'));
      expect(value(fixture, '#numOfGuests')).toBe('2');
    });

    it('stops at 1 guest', () => {
      const fixture = render();
      expect(buttonLabeled(fixture, 'Fewer guests')?.disabled).toBe(true);
    });

    it('stops at 20 guests', async () => {
      const fixture = render();
      await type(fixture, '#numOfGuests', '20');
      expect(buttonLabeled(fixture, 'More guests')?.disabled).toBe(true);
    });
  });

  describe('sending', () => {
    it('sends exactly what the API expects: trimmed, upper-cased, no spaces in the flight number', async () => {
      const fixture = render();
      await fillForm(fixture, { airline: '  United Airlines ', flightNumber: 'ua 1234', time: '09:05' });
      await submit(fixture);

      expect(sentPayload()).toEqual({
        airline: 'United Airlines',
        arrivalDate: daysFromNow(30),
        arrivalTime: '09:05',
        flightNumber: 'UA1234',
        numOfGuests: 2,
      });
    });

    it('sends the guest count as a number, not text', async () => {
      const fixture = render();
      await fillForm(fixture, { guests: '3' });
      await submit(fixture);
      expect(sentPayload().numOfGuests).toBe(3);
    });

    it('leaves comments out entirely when blank or only spaces', async () => {
      const fixture = render();
      await fillForm(fixture, { comments: '   ' });
      await submit(fixture);
      expect(sentPayload()).not.toHaveProperty('comments');
    });

    it('sends comments, trimmed, when the guest wrote some', async () => {
      const fixture = render();
      await fillForm(fixture, { comments: '  Child seat please  ' });
      await submit(fixture);
      expect(sentPayload().comments).toBe('Child seat please');
    });

    it('shows progress and locks the form while the request is in flight', async () => {
      const fixture = render();
      await fillForm(fixture);
      await submit(fixture);

      const button = buttonLabeled(fixture, /Sending your details/);
      expect(button?.disabled).toBe(true);
      expect(query<HTMLFieldSetElement>(fixture, 'fieldset')?.disabled).toBe(true);
    });

    it('ignores a second submit while the first is still going (double tap, Enter key)', async () => {
      const fixture = render();
      await fillForm(fixture);
      await submit(fixture);
      await submit(fixture);
      await submit(fixture);
      expect(submitRequest).toHaveBeenCalledTimes(1);
    });
  });

  describe('when sending works', () => {
    async function sendSuccessfully(fixture: Fixture) {
      await fillForm(fixture, { comments: 'Child seat please' });
      await submit(fixture);
      response.next();
      response.complete();
      await settle(fixture);
    }

    it('says they are done, by name, with step 3 complete', async () => {
      const fixture = render();
      await sendSuccessfully(fixture);

      expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
      expect(textOf(fixture, '.success .lead')).toContain("There's nothing else you need to do");
      expect(textOf(fixture, '[aria-current="step"]')).toContain('All set');
      expect(query(fixture, 'form')).toBeNull();
    });

    it('still congratulates a guest whose account has no name', async () => {
      displayName = null;
      const fixture = render();
      await sendSuccessfully(fixture);
      expect(textOf(fixture, 'h1')).toBe('See you at arrivals!');
    });

    it('shows what was sent on the boarding pass', async () => {
      const fixture = render();
      await sendSuccessfully(fixture);

      const pass = textOf(fixture, 'app-boarding-pass');
      expect(pass).toContain('UA1234');
      expect(pass).toContain('United Airlines');
      expect(pass).toContain('2:30 PM');
      expect(pass).toContain('Child seat please');
      expect(pass).toContain('Pickup requested');
    });

    it('moves focus to the new heading, so screen readers announce it', async () => {
      const fixture = render();
      await sendSuccessfully(fixture);
      expect(document.activeElement?.id).toBe('success-title');
    });

    it('remembers what was sent, and forgets the draft', async () => {
      const fixture = render();
      await fillForm(fixture);
      await type(fixture, '#comments', 'draft me');
      await new Promise((resolve) => setTimeout(resolve, 350)); // draft is saved after a short pause
      expect(loadFlightDraft()).not.toBeNull();

      await submit(fixture);
      response.next();
      await settle(fixture);

      expect(loadFlightSubmission(UID)?.payload.flightNumber).toBe('UA1234');
      expect(loadFlightDraft()).toBeNull();
    });
  });

  describe('when sending fails', () => {
    async function sendAndFail(fixture: Fixture, failure = SERVER_ERROR) {
      await fillForm(fixture, { comments: 'Child seat please' });
      await submit(fixture);
      response.error(failure);
      await settle(fixture);
    }

    it('says what went wrong, what to do, and that nothing was lost', async () => {
      const fixture = render();
      await sendAndFail(fixture);

      const alert = textOf(fixture, '[role="alert"]');
      expect(alert).toContain('The booking system is having trouble');
      expect(alert).toContain('try again in a few minutes');
      expect(alert).toContain('Your details were not sent, but everything you entered is still here');
      expect(alert).toContain('Error code: HTTP 503');
    });

    it('leaves out the error code when there is none', async () => {
      const fixture = render();
      await sendAndFail(fixture, { ...SERVER_ERROR, reference: null });
      expect(query(fixture, '.alert__reference')).toBeNull();
    });

    it('keeps every answer, unlocks the form, and offers "Try again"', async () => {
      const fixture = render();
      await sendAndFail(fixture);

      expect(value(fixture, '#flightNumber')).toBe('UA 1234');
      expect(value(fixture, '#airline')).toBe('United Airlines');
      expect(value(fixture, '#comments')).toBe('Child seat please');
      expect(query<HTMLFieldSetElement>(fixture, 'fieldset')?.disabled).toBe(false);
      expect(buttonLabeled(fixture, 'Try again')?.disabled).toBe(false);
      expect(loadFlightSubmission(UID)).toBeNull();
    });

    it('keeps the alert in view, since a phone keyboard can hide it', async () => {
      const fixture = render();
      await sendAndFail(fixture);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    });

    it('works on the second attempt, and removes the alert', async () => {
      const fixture = render();
      await sendAndFail(fixture);

      response = new Subject<void>();
      submitRequest.mockReturnValue(response);
      await submit(fixture);
      expect(query(fixture, '[role="alert"]')).toBeNull();

      response.next();
      await settle(fixture);
      expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
      expect(submitRequest).toHaveBeenCalledTimes(2);
    });
  });

  describe('airline fill-in from the flight number', () => {
    it('fills in the airline and says where it came from', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      expect(value(fixture, '#airline')).toBe('United Airlines');
      expect(textOf(fixture, '#airline-hint')).toBe('Filled in from UA');
    });

    it('follows the flight number while the guest is still correcting it', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#flightNumber', 'DL 55');
      expect(value(fixture, '#airline')).toBe('Delta Air Lines');
    });

    it('clears a fill-in that no longer matches', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#flightNumber', 'ZZ 12');
      expect(value(fixture, '#airline')).toBe('');
    });

    it('never replaces an airline the guest typed first', async () => {
      const fixture = render();
      await type(fixture, '#airline', 'Tiny Island Air');
      await type(fixture, '#flightNumber', 'UA 1234');
      expect(value(fixture, '#airline')).toBe('Tiny Island Air');
    });

    it('never replaces an airline the guest edited after the fill-in', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#airline', 'United Express');
      await type(fixture, '#flightNumber', 'DL 55');
      expect(value(fixture, '#airline')).toBe('United Express');
    });
  });

  describe('draft', () => {
    it('saves what the guest typed after a short pause', async () => {
      const fixture = render();
      await type(fixture, '#flightNumber', 'UA 1234');
      expect(loadFlightDraft()).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 350));
      expect(loadFlightDraft()?.flightNumber).toBe('UA 1234');
    });

    it('brings a half-finished form back after a refresh', () => {
      saveFlightDraft({
        airline: 'Delta Air Lines',
        flightNumber: 'DL 55',
        arrivalDate: daysFromNow(10),
        arrivalTime: '08:15',
        numOfGuests: 4,
        comments: 'Late connection',
      });
      const fixture = render();

      expect(value(fixture, '#airline')).toBe('Delta Air Lines');
      expect(value(fixture, '#flightNumber')).toBe('DL 55');
      expect(value(fixture, '#numOfGuests')).toBe('4');
      expect(value(fixture, '#comments')).toBe('Late connection');
    });
  });

  describe('coming back after already sending', () => {
    const sent: FlightInfoPayload = {
      airline: 'United Airlines',
      arrivalDate: daysFromNow(30),
      arrivalTime: '14:30',
      flightNumber: 'UA1234',
      numOfGuests: 2,
      comments: 'Child seat please',
    };

    beforeEach(() => saveFlightSubmission(UID, { payload: sent, submittedAt: new Date().toISOString() }));

    it('shows what was sent instead of an empty form that invites a duplicate', () => {
      const fixture = render();
      expect(textOf(fixture, 'h1')).toBe("See you at arrivals!");
      expect(textOf(fixture, 'app-boarding-pass')).toContain('UA1234');
      expect(query(fixture, 'form')).toBeNull();
    });

    it('does not replay the celebration', () => {
      expect(query(render(), '.pass--celebrate')).toBeNull();
    });

    it('goes back to the form if there is an unsaved draft, because the guest was mid-edit', () => {
      saveFlightDraft({ ...sent, comments: sent.comments ?? '', flightNumber: 'UA 9999' });
      const fixture = render();
      expect(query(fixture, 'form')).not.toBeNull();
      expect(value(fixture, '#flightNumber')).toBe('UA 9999');
    });

    it('re-opens the form with the sent details to correct them', async () => {
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));

      expect(textOf(fixture, 'h1')).toBe('Update your flight details');
      expect(value(fixture, '#flightNumber')).toBe('UA1234');
      expect(value(fixture, '#airline')).toBe('United Airlines');
      expect(value(fixture, '#comments')).toBe('Child seat please');
      expect(buttonLabeled(fixture, 'Send updated details')).not.toBeNull();
    });

    it('sends the update and shows the new details', async () => {
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
      await type(fixture, '#numOfGuests', '4');
      await submit(fixture);
      response.next();
      await settle(fixture);

      expect(sentPayload().numOfGuests).toBe(4);
      expect(loadFlightSubmission(UID)?.payload.numOfGuests).toBe(4);
      expect(textOf(fixture, 'app-boarding-pass')).toContain('4');
    });

    it('lets the guest back out without changing anything', async () => {
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
      await type(fixture, '#numOfGuests', '9');
      await click(fixture, buttonLabeled(fixture, 'Cancel and keep what I sent before'));
      await new Promise((resolve) => setTimeout(resolve, 350));

      expect(textOf(fixture, 'h1')).toBe("See you at arrivals!");
      expect(submitRequest).not.toHaveBeenCalled();
      expect(loadFlightDraft()).toBeNull();
      expect(loadFlightSubmission(UID)?.payload.numOfGuests).toBe(2);
    });

    it('opens a blank form for another flight', async () => {
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));

      expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
      expect(value(fixture, '#flightNumber')).toBe('');
      expect(value(fixture, '#numOfGuests')).toBe('1');
      expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
    });

    it('does not show one guest\'s flight to another guest on the same device', () => {
      localStorage.clear();
      saveFlightSubmission('someone-else', { payload: sent, submittedAt: new Date().toISOString() });
      const fixture = render();
      expect(query(fixture, 'form')).not.toBeNull();
    });
  });

  describe('accessibility', () => {
    describe('required fields', () => {
      it.each(['#flightNumber', '#airline', '#arrivalDate', '#arrivalTime', '#numOfGuests'])(
        'tells screen readers %s is required',
        (selector) => {
          expect(query(render(), selector)?.getAttribute('aria-required')).toBe('true');
        },
      );

      it('does not mark the optional notes as required', () => {
        expect(query(render(), '#comments')?.hasAttribute('aria-required')).toBe(false);
      });
    });

    describe('reading answers back aloud', () => {
      it('says the date in words once the guest picks it', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 5, 15, 9, 0));
        const fixture = render();
        await type(fixture, '#arrivalDate', '2026-12-22');
        expect(announce).toHaveBeenCalledWith('Arrival date: Tuesday, December 22.');
        vi.useRealTimers();
      });

      it('says the time in 12-hour form', async () => {
        const fixture = render();
        await type(fixture, '#arrivalTime', '14:18');
        expect(announce).toHaveBeenCalledWith('Arrival time: Lands 2:18 PM local.');
      });

      it('stays quiet while the date or time is incomplete or wrong', async () => {
        const fixture = render();
        await type(fixture, '#arrivalDate', daysFromNow(-5));
        await type(fixture, '#arrivalTime', '');
        expect(announce).not.toHaveBeenCalled();
      });

      it('does not announce answers the app filled in itself, such as a restored draft', async () => {
        saveFlightDraft({
          airline: 'Delta Air Lines', flightNumber: 'DL 55', arrivalDate: daysFromNow(10),
          arrivalTime: '08:15', numOfGuests: 1, comments: '',
        });
        const fixture = render();
        await fixture.whenStable();
        expect(announce).not.toHaveBeenCalled();
      });

      it('says when the airline was filled in from the flight number', async () => {
        const fixture = render();
        await type(fixture, '#flightNumber', 'UA 1234');
        expect(announce).toHaveBeenCalledWith('Airline filled in as United Airlines, from your flight number.');
      });

      it('does not announce a fill-in for an airline the guest typed', async () => {
        const fixture = render();
        await type(fixture, '#airline', 'Tiny Island Air');
        await type(fixture, '#flightNumber', 'UA 1234');
        expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('filled in'));
      });
    });

    describe('when the form has problems', () => {
      it('says how many, and which, while focus goes to the first one', async () => {
        const fixture = render();
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith(
          '4 answers need fixing before you can send: Flight number, Airline, Arrival date, Arrival time.',
          400,
        );
      });

      it('uses the singular for one problem', async () => {
        const fixture = render();
        await fillForm(fixture, { flightNumber: '' });
        await type(fixture, '#airline', 'Tiny Island Air');
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith('1 answer needs fixing before you can send: Flight number.', 400);
      });

      it('names the notes field when they are too long', async () => {
        const fixture = render();
        await fillForm(fixture, { comments: 'x'.repeat(501) });
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith('1 answer needs fixing before you can send: Notes.', 400);
      });

      it('says nothing extra when everything is fine', async () => {
        const fixture = render();
        await fillForm(fixture);
        await submit(fixture);
        expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('fixing'), expect.anything());
      });
    });

    describe('sending', () => {
      it('says it is sending, since the button is disabled while it happens', async () => {
        const fixture = render();
        await fillForm(fixture);
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith('Sending your details…', 0);
      });

      it('puts focus on "Try again" after a failure, instead of dropping it to the top of the page', async () => {
        const fixture = render();
        await fillForm(fixture);
        buttonLabeled(fixture, 'Send my flight details')!.focus();
        await submit(fixture);
        response.error(SERVER_ERROR);
        await settle(fixture);

        const tryAgain = buttonLabeled(fixture, 'Try again');
        expect(tryAgain).not.toBeNull();
        expect(document.activeElement).toBe(tryAgain);
      });

      it('scrolls the alert into view smoothly by default', async () => {
        const fixture = render();
        await fillForm(fixture);
        await submit(fixture);
        response.error(SERVER_ERROR);
        await settle(fixture);
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
      });

      it('scrolls without animation when the guest prefers reduced motion', async () => {
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
        const fixture = render();
        await fillForm(fixture);
        await submit(fixture);
        response.error(SERVER_ERROR);
        await settle(fixture);
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
      });
    });
  });
});
