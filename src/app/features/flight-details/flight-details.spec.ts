import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, Subject } from 'rxjs';
import { Airline, AirlineDirectory } from '../../core/airlines/airline-directory.service';
import { Announcer } from '../../core/a11y/announcer.service';
import { AuthService } from '../../core/auth/auth.service';
import { FlightInfoPayload, SubmissionFailure } from '../../core/flight/flight-info.model';
import { FlightInfoService } from '../../core/flight/flight-info.service';
import { BarcodeDecoder } from '../../core/boarding-pass/barcode-decoder';
import { CameraService } from '../../core/boarding-pass/camera.service';
import { FileDownloader } from '../../core/files/file-downloader';
import { FirestorePickupClient } from '../../core/pickups/firestore-pickup-client';
import { Pickup } from '../../core/pickups/pickup.model';
import { passFor } from '../../../testing/bcbp-builder';
import { FakePickupClient } from '../../../testing/fake-pickup-client';
import { blur, buttonLabeled, click, query, submit, textOf, type } from '../../../testing/dom-helpers';
import { FlightDetails } from './flight-details';
import { addDays, parseLocalDate, toLocalIsoDate } from './flight-details.validators';
import { loadFlightDraft, saveFlightDraft } from './flight-storage';

const UID = 'user-1';

const AIRLINES: Airline[] = [
  { name: 'United Airlines', code: 'UA' },
  { name: 'Delta Air Lines', code: 'DL' },
  { name: 'IndiGo Airlines', code: '6E' },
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
  /** Stands in for the file download, so tests can read what would have been saved. */
  const download = vi.fn();
  let displayName: string | null;
  /** Stands in for the barcode reader. Tests say what text a scan finds. */
  let decoder: { decode: ReturnType<typeof vi.fn> };
  /** Stands in for the phone's camera. */
  let camera: { isSupported: ReturnType<typeof vi.fn>; prefersCamera: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn>; grabFrame: ReturnType<typeof vi.fn> };
  /** The guest's history, in memory. The real PickupService runs on top of it. */
  let client: FakePickupClient;
  /** The address's query string, e.g. { edit: 'seed-1' } for a link from My pickups. */
  let queryParams: Record<string, string>;
  let router: Router;
  let submitRequest: ReturnType<typeof vi.fn<(payload: FlightInfoPayload) => Observable<void>>>;
  let response: Subject<void>;

  /** The form's answers for a payload, as they would be kept in a draft. */
  const toDraft = (payload: FlightInfoPayload) => ({ ...payload, comments: payload.comments ?? '' });

  /** Like render(), but doesn't wait for the history to load, so a test can look at the loading state. */
  async function renderWithoutWaiting() {
    return renderFixture(false);
  }

  async function render() {
    return renderFixture(true);
  }

  async function renderFixture(waitForHistory: boolean) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } } },
        { provide: FirestorePickupClient, useValue: client },
        { provide: FlightInfoService, useValue: { submit: submitRequest } },
        { provide: Announcer, useValue: { announce, clear: vi.fn() } },
        { provide: FileDownloader, useValue: { download } },
        { provide: BarcodeDecoder, useValue: decoder },
        { provide: CameraService, useValue: camera },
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
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(FlightDetails);
    fixture.detectChanges();
    if (waitForHistory) {
      await settle(fixture); // the guest's history loads before the page decides what to show
    }
    return fixture;
  }

  type Fixture = Awaited<ReturnType<typeof renderFixture>>;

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
  /** What is in the guest's history in Firestore right now. */
  const history = () => [...client.store.entries()].filter(([key]) => key.startsWith(`${UID}/`)).map(([, pickup]) => pickup);

  beforeEach(() => {
    announce.mockClear();
    download.mockClear();
    displayName = 'Harshith Kumar';
    client = new FakePickupClient();
    queryParams = {};
    decoder = { decode: vi.fn().mockResolvedValue(null) };
    camera = {
      isSupported: vi.fn(() => true),
      prefersCamera: vi.fn(() => false),
      open: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
      grabFrame: vi.fn(() => ({ width: 2, height: 2 }) as unknown as ImageData),
    };
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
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
    it('shows step 2 and a heading that says what this is for', async () => {
      const fixture = await render();
      expect(textOf(fixture, '[aria-current="step"]')).toContain('Flight details');
      expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
      expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
    });

    it('starts with one guest, and offers no way back to earlier details', async () => {
      const fixture = await render();
      expect(value(fixture, '#numOfGuests')).toBe('1');
      expect(buttonLabeled(fixture, /Cancel and keep/)).toBeNull();
    });

    it('puts "or enter your details yourself" between the scanner and the form, so scanning reads as optional', async () => {
      const fixture = await render();
      const root = fixture.nativeElement as HTMLElement;
      const scanner = root.querySelector('app-boarding-pass-scanner')!;
      const divider = root.querySelector('.divider')!;
      const form = root.querySelector('form')!;
      expect(divider.textContent?.trim()).toBe('or enter your details yourself');
      expect(scanner.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(divider.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    it('puts the flight number first, because the guest reads it off their ticket', async () => {
      const fixture = await render();
      const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('label')].map((l) => l.htmlFor);
      expect(labels.indexOf('flightNumber')).toBeLessThan(labels.indexOf('airline'));
    });
  });

  describe('validation', () => {
    it('blocks sending and explains every missing answer', async () => {
      const fixture = await render();
      await submit(fixture);

      expect(submitRequest).not.toHaveBeenCalled();
      expect(textOf(fixture, '#flightNumber-error')).toBe('Enter your flight number, for example UA 1234.');
      expect(textOf(fixture, '#airline-error')).toBe('Tell us which airline you are flying with.');
      expect(textOf(fixture, '#arrivalDate-error')).toBe('Choose the day you land.');
      expect(textOf(fixture, '#arrivalTime-error')).toBe('Choose the time you land.');
    });

    it('moves focus to the first problem', async () => {
      const fixture = await render();
      await submit(fixture);
      await settle(fixture);
      expect(document.activeElement?.id).toBe('flightNumber');
    });

    it('does not shout at a field the guest has not touched yet', async () => {
      const fixture = await render();
      expect(query(fixture, '.error')).toBeNull();
    });

    it('shows a field\'s error once the guest leaves it empty', async () => {
      const fixture = await render();
      await blur(fixture, '#arrivalTime');
      expect(textOf(fixture, '#arrivalTime-error')).toBe('Choose the time you land.');
    });

    it('rejects something that does not look like a flight number', async () => {
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UNITED');
      await blur(fixture, '#flightNumber');
      expect(textOf(fixture, '#flightNumber-error')).toContain("doesn't look like a flight number");
    });

    it('rejects an arrival date that has already passed everywhere', async () => {
      const fixture = await render();
      await fillForm(fixture, { date: daysFromNow(-5) });
      await submit(fixture);
      expect(textOf(fixture, '#arrivalDate-error')).toBe('That date has already passed. Please check the day you land.');
      expect(submitRequest).not.toHaveBeenCalled();
    });

    it('rejects an arrival more than a year away', async () => {
      const fixture = await render();
      await fillForm(fixture, { date: daysFromNow(400) });
      await submit(fixture);
      expect(textOf(fixture, '#arrivalDate-error')).toContain('more than a year away');
    });

    it('rejects too few or too many guests', async () => {
      const fixture = await render();
      await fillForm(fixture, { guests: '0' });
      await submit(fixture);
      expect(textOf(fixture, '#numOfGuests-error')).toBe('You need at least 1 guest.');

      await type(fixture, '#numOfGuests', '21');
      expect(textOf(fixture, '#numOfGuests-error')).toContain('larger than 20');
      expect(query(fixture, '#numOfGuests')?.getAttribute('aria-describedby')).toBe('numOfGuests-error');
    });

    it('asks for shorter notes rather than losing the end of them', async () => {
      const fixture = await render();
      await fillForm(fixture, { comments: 'x'.repeat(501) });
      await submit(fixture);
      expect(textOf(fixture, '#comments-error')).toBe('Please keep notes under 500 characters.');
      expect(submitRequest).not.toHaveBeenCalled();
    });

    it('accepts notes of exactly 500 characters', async () => {
      const fixture = await render();
      await fillForm(fixture, { comments: 'x'.repeat(500) });
      await submit(fixture);
      expect(submitRequest).toHaveBeenCalledTimes(1);
    });

    it('asks for a shorter airline name when it is over 60 characters', async () => {
      const fixture = await render();
      await fillForm(fixture, { airline: 'A'.repeat(61) });
      await submit(fixture);
      expect(textOf(fixture, '#airline-error')).toContain('60 characters');
    });

    it('counts the characters in the notes', async () => {
      const fixture = await render();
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
      const fixture = await render();
      await type(fixture, '#arrivalDate', '2026-12-22');
      expect(textOf(fixture, '#arrivalDate-hint')).toBe('Tuesday, December 22');
    });

    it('adds the year only when the date is not in the current year', async () => {
      const fixture = await render();
      await type(fixture, '#arrivalDate', '2027-01-10');
      expect(textOf(fixture, '#arrivalDate-hint')).toBe('Sunday, January 10, 2027');
    });

    it('goes back to the plain hint when the date is cleared', async () => {
      const fixture = await render();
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
      const fixture = await render();
      await type(fixture, '#arrivalTime', time);
      expect(textOf(fixture, '#arrivalTime-hint')).toBe(expected);
    });

    it('goes back to the plain hint when the time is cleared', async () => {
      const fixture = await render();
      await type(fixture, '#arrivalTime', '14:18');
      await type(fixture, '#arrivalTime', '');
      expect(textOf(fixture, '#arrivalTime-hint')).toBe('Local time at the airport you land in.');
    });

    it('shows a problem instead of a confirmation when the date has already passed', async () => {
      const fixture = await render();
      await type(fixture, '#arrivalDate', '2026-06-01');
      await blur(fixture, '#arrivalDate');
      expect(textOf(fixture, '#arrivalDate-error')).toContain('already passed');
      expect(query(fixture, 'app-field-confirmation[id="arrivalDate-hint"]')).toBeNull();
    });

    it('uses a sparkle for what we filled in and a tick for what we read back', async () => {
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#arrivalDate', '2026-12-22');
      const icons = (id: string) => query(fixture, `#${id} svg path`)?.getAttribute('d');

      expect(icons('airline-hint')).not.toBe(icons('arrivalDate-hint'));
      expect(icons('arrivalDate-hint')).toBe('M3.5 8.5l3 3 6-7');
    });

    it('leaves speaking to the shared announcer, so nothing is read twice', async () => {
      const fixture = await render();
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
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'More guests'));
      await click(fixture, buttonLabeled(fixture, 'More guests'));
      expect(value(fixture, '#numOfGuests')).toBe('3');
      await click(fixture, buttonLabeled(fixture, 'Fewer guests'));
      expect(value(fixture, '#numOfGuests')).toBe('2');
    });

    it('stops at 1 guest', async () => {
      const fixture = await render();
      expect(buttonLabeled(fixture, 'Fewer guests')?.disabled).toBe(true);
    });

    it('stops at 20 guests', async () => {
      const fixture = await render();
      await type(fixture, '#numOfGuests', '20');
      expect(buttonLabeled(fixture, 'More guests')?.disabled).toBe(true);
    });
  });

  describe('sending', () => {
    it('sends exactly what the API expects: trimmed, upper-cased, no spaces in the flight number', async () => {
      const fixture = await render();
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
      const fixture = await render();
      await fillForm(fixture, { guests: '3' });
      await submit(fixture);
      expect(sentPayload().numOfGuests).toBe(3);
    });

    it('leaves comments out entirely when blank or only spaces', async () => {
      const fixture = await render();
      await fillForm(fixture, { comments: '   ' });
      await submit(fixture);
      expect(sentPayload()).not.toHaveProperty('comments');
    });

    it('sends comments, trimmed, when the guest wrote some', async () => {
      const fixture = await render();
      await fillForm(fixture, { comments: '  Child seat please  ' });
      await submit(fixture);
      expect(sentPayload().comments).toBe('Child seat please');
    });

    it('shows progress and locks the form while the request is in flight', async () => {
      const fixture = await render();
      await fillForm(fixture);
      await submit(fixture);

      const button = buttonLabeled(fixture, /Sending your details/);
      expect(button?.disabled).toBe(true);
      expect(query<HTMLFieldSetElement>(fixture, 'fieldset')?.disabled).toBe(true);
    });

    it('ignores a second submit while the first is still going (double tap, Enter key)', async () => {
      const fixture = await render();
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
      const fixture = await render();
      await sendSuccessfully(fixture);

      expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
      expect(textOf(fixture, '.success .lead')).toContain("There's nothing else you need to do");
      expect(textOf(fixture, '[aria-current="step"]')).toContain('All set');
      expect(query(fixture, 'form')).toBeNull();
    });

    it('still congratulates a guest whose account has no name', async () => {
      displayName = null;
      const fixture = await render();
      await sendSuccessfully(fixture);
      expect(textOf(fixture, 'h1')).toBe('See you at arrivals!');
    });

    it('shows what was sent on the boarding pass', async () => {
      const fixture = await render();
      await sendSuccessfully(fixture);

      const pass = textOf(fixture, 'app-boarding-pass');
      expect(pass).toContain('UA1234');
      expect(pass).toContain('United Airlines');
      expect(pass).toContain('2:30 PM');
      expect(pass).toContain('Child seat please');
      expect(pass).toContain('Pickup requested');
    });

    it('moves focus to the new heading, so screen readers announce it', async () => {
      const fixture = await render();
      await sendSuccessfully(fixture);
      expect(document.activeElement?.id).toBe('success-title');
    });

    it('remembers what was sent, and forgets the draft', async () => {
      const fixture = await render();
      await fillForm(fixture);
      await type(fixture, '#comments', 'draft me');
      await new Promise((resolve) => setTimeout(resolve, 350)); // draft is saved after a short pause
      expect(loadFlightDraft()).not.toBeNull();

      await submit(fixture);
      response.next();
      await settle(fixture);

      expect(history().map((pickup) => pickup.payload.flightNumber)).toEqual(['UA1234']);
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
      const fixture = await render();
      await sendAndFail(fixture);

      const alert = textOf(fixture, '[role="alert"]');
      expect(alert).toContain('The booking system is having trouble');
      expect(alert).toContain('try again in a few minutes');
      expect(alert).toContain('Your details were not sent, but everything you entered is still here');
      expect(alert).toContain('Error code: HTTP 503');
    });

    it('leaves out the error code when there is none', async () => {
      const fixture = await render();
      await sendAndFail(fixture, { ...SERVER_ERROR, reference: null });
      expect(query(fixture, '.alert__reference')).toBeNull();
    });

    it('keeps every answer, unlocks the form, and offers "Try again"', async () => {
      const fixture = await render();
      await sendAndFail(fixture);

      expect(value(fixture, '#flightNumber')).toBe('UA 1234');
      expect(value(fixture, '#airline')).toBe('United Airlines');
      expect(value(fixture, '#comments')).toBe('Child seat please');
      expect(query<HTMLFieldSetElement>(fixture, 'fieldset')?.disabled).toBe(false);
      expect(buttonLabeled(fixture, 'Try again')?.disabled).toBe(false);
      expect(history()).toEqual([]); // nothing reached the guest's history, because nothing reached the resort
    });

    it('keeps the alert in view, since a phone keyboard can hide it', async () => {
      const fixture = await render();
      await sendAndFail(fixture);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    });

    it('works on the second attempt, and removes the alert', async () => {
      const fixture = await render();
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
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UA 1234');
      expect(value(fixture, '#airline')).toBe('United Airlines');
      expect(textOf(fixture, '#airline-hint')).toBe('Filled in from UA');
    });

    it('follows the flight number while the guest is still correcting it', async () => {
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#flightNumber', 'DL 55');
      expect(value(fixture, '#airline')).toBe('Delta Air Lines');
    });

    it('clears a fill-in that no longer matches', async () => {
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#flightNumber', 'ZZ 12');
      expect(value(fixture, '#airline')).toBe('');
    });

    it('never replaces an airline the guest typed first', async () => {
      const fixture = await render();
      await type(fixture, '#airline', 'Tiny Island Air');
      await type(fixture, '#flightNumber', 'UA 1234');
      expect(value(fixture, '#airline')).toBe('Tiny Island Air');
    });

    it('never replaces an airline the guest edited after the fill-in', async () => {
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#airline', 'United Express');
      await type(fixture, '#flightNumber', 'DL 55');
      expect(value(fixture, '#airline')).toBe('United Express');
    });
  });

  describe('draft', () => {
    it('saves what the guest typed after a short pause', async () => {
      const fixture = await render();
      await type(fixture, '#flightNumber', 'UA 1234');
      expect(loadFlightDraft()).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 350));
      expect(loadFlightDraft()?.flightNumber).toBe('UA 1234');
    });

    it('brings a half-finished form back after a refresh', async () => {
      saveFlightDraft({
        airline: 'Delta Air Lines',
        flightNumber: 'DL 55',
        arrivalDate: daysFromNow(10),
        arrivalTime: '08:15',
        numOfGuests: 4,
        comments: 'Late connection',
      });
      const fixture = await render();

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

    let earlier: Pickup;

    beforeEach(() => {
      earlier = client.seed(UID, sent);
    });

    it('shows what was sent instead of an empty form that invites a duplicate', async () => {
      const fixture = await render();
      expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
      expect(textOf(fixture, 'app-boarding-pass')).toContain('UA1234');
      expect(query(fixture, 'form')).toBeNull();
    });

    it('does not replay the celebration', async () => {
      expect(query(await render(), '.pass--celebrate')).toBeNull();
    });

    it('goes back to the form if there is an unsaved draft, because the guest was mid-edit', async () => {
      saveFlightDraft({ ...sent, comments: sent.comments ?? '', flightNumber: 'UA 9999' });
      const fixture = await render();
      expect(query(fixture, 'form')).not.toBeNull();
      expect(value(fixture, '#flightNumber')).toBe('UA 9999');
    });

    it('re-opens the form with the sent details to correct them', async () => {
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));

      expect(textOf(fixture, 'h1')).toBe('Update your flight details');
      expect(value(fixture, '#flightNumber')).toBe('UA1234');
      expect(value(fixture, '#airline')).toBe('United Airlines');
      expect(value(fixture, '#comments')).toBe('Child seat please');
      expect(buttonLabeled(fixture, 'Send updated details')).not.toBeNull();
    });

    it('sends the update and shows the new details', async () => {
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
      await type(fixture, '#numOfGuests', '4');
      await submit(fixture);
      response.next();
      await settle(fixture);

      expect(sentPayload().numOfGuests).toBe(4);
      expect(history()).toHaveLength(1); // updated in place, not added again
      expect(history()[0].id).toBe(earlier.id);
      expect(history()[0].payload.numOfGuests).toBe(4);
      expect(textOf(fixture, 'app-boarding-pass')).toContain('4');
    });

    it('lets the guest back out without changing anything', async () => {
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
      await type(fixture, '#numOfGuests', '9');
      await click(fixture, buttonLabeled(fixture, 'Cancel and keep what I sent before'));
      await new Promise((resolve) => setTimeout(resolve, 350));

      expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
      expect(submitRequest).not.toHaveBeenCalled();
      expect(loadFlightDraft()).toBeNull();
      expect(history()[0].payload.numOfGuests).toBe(2);
    });

    describe('the guest\'s name on the confirmation', () => {
      it('is shown after sending, after coming back, and after cancelling an update', async () => {
        // The reported bug: send, update, cancel, and the name had disappeared.
        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');

        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        await click(fixture, buttonLabeled(fixture, 'Cancel and keep what I sent before'));
        expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
      });

      it('uses only the first name', async () => {
        displayName = 'Harshith Kumar Charugulla';
        expect(textOf(await render(), 'h1')).toBe('See you at arrivals, Harshith!');
      });

      it('leaves the name out for an account that only has an email, instead of guessing one from it', async () => {
        displayName = 'harshith@example.com'; // the account's email, which is what the app falls back to
        expect(textOf(await render(), 'h1')).toBe('See you at arrivals!');
      });

      it('leaves the name out when the account has none', async () => {
        displayName = null;
        expect(textOf(await render(), 'h1')).toBe('See you at arrivals!');
      });
    });

    describe('updating without changing anything', () => {
      const openUpdate = async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        return fixture;
      };
      const sendButton = (fixture: Fixture) => buttonLabeled(fixture, 'Send updated details')!;

      it('keeps the button disabled and says why', async () => {
        const fixture = await openUpdate();
        expect(sendButton(fixture).disabled).toBe(true);
        expect(textOf(fixture, '#unchanged-hint')).toBe('Nothing has changed yet. Edit a field, or keep what you sent before.');
        expect(sendButton(fixture).getAttribute('aria-describedby')).toBe('unchanged-hint');
      });

      it('sends nothing, even if the form is submitted another way, such as the Enter key', async () => {
        const fixture = await openUpdate();
        await submit(fixture);
        expect(submitRequest).not.toHaveBeenCalled();
      });

      it('lets the guest keep what they sent before from there', async () => {
        const fixture = await openUpdate();
        expect(buttonLabeled(fixture, 'Cancel and keep what I sent before')?.disabled).toBe(false);
      });

      it('enables the button as soon as one answer differs, and sends normally', async () => {
        const fixture = await openUpdate();
        await type(fixture, '#numOfGuests', '3');

        expect(sendButton(fixture).disabled).toBe(false);
        expect(query(fixture, '#unchanged-hint')).toBeNull();

        await submit(fixture);
        expect(submitRequest).toHaveBeenCalledTimes(1);
        expect(sentPayload().numOfGuests).toBe(3);
      });

      it.each([
        ['the airline', '#airline', 'Delta Air Lines'],
        ['the flight number', '#flightNumber', 'UA 5678'],
        ['the arrival time', '#arrivalTime', '16:45'],
        ['the notes', '#comments', 'Two large suitcases'],
      ])('counts a change to %s', async (_what, selector, newValue) => {
        const fixture = await openUpdate();
        await type(fixture, selector, newValue);
        expect(sendButton(fixture).disabled).toBe(false);
      });

      it('disables the button again when the guest puts the original answer back', async () => {
        const fixture = await openUpdate();
        await type(fixture, '#numOfGuests', '3');
        expect(sendButton(fixture).disabled).toBe(false);

        await type(fixture, '#numOfGuests', '2');
        expect(sendButton(fixture).disabled).toBe(true);
        expect(query(fixture, '#unchanged-hint')).not.toBeNull();
      });

      it('does not count spaces or letter case as a change, since they are cleaned before sending', async () => {
        const fixture = await openUpdate();
        await type(fixture, '#flightNumber', 'ua 1234'); // sent as UA1234, the same as before
        await type(fixture, '#airline', '  United Airlines  ');
        await type(fixture, '#comments', '  Child seat please ');
        expect(sendButton(fixture).disabled).toBe(true);
      });

      it('treats cleared notes as a change, and blank notes as no notes', async () => {
        const fixture = await openUpdate();
        await type(fixture, '#comments', '');
        expect(sendButton(fixture).disabled).toBe(false);
      });

      it('does not apply to a brand new flight, which has nothing to compare with', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
        await fillForm(fixture);
        expect(buttonLabeled(fixture, 'Send my flight details')?.disabled).toBe(false);
        expect(query(fixture, '#unchanged-hint')).toBeNull();
      });

      it('starts again from a clean slate for a second update', async () => {
        const fixture = await openUpdate();
        await type(fixture, '#numOfGuests', '3');
        await submit(fixture);
        response.next();
        await settle(fixture);

        response = new Subject<void>();
        submitRequest.mockReturnValue(response);
        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        expect(sendButton(fixture).disabled).toBe(true); // compared with the 3 guests just sent
        expect(value(fixture, '#numOfGuests')).toBe('3');
      });
    });

    describe('adding the pickup to a calendar', () => {
      const calendarButton = (fixture: Fixture) => buttonLabeled(fixture, 'Add pickup to calendar');

      it('is offered on the confirmation, and not on the form', async () => {
        const fixture = await render();
        expect(calendarButton(fixture)).not.toBeNull();

        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        expect(calendarButton(fixture)).toBeNull();
      });

      it('saves an .ics file named after the flight and day', async () => {
        const fixture = await render();
        await click(fixture, calendarButton(fixture));

        expect(download).toHaveBeenCalledTimes(1);
        const [filename, , mimeType] = download.mock.calls[0];
        expect(filename).toBe(`airport-pickup-UA1234-${sent.arrivalDate}.ics`);
        expect(mimeType).toBe('text/calendar;charset=utf-8');
      });

      it('puts the details the guest sent into the file', async () => {
        const fixture = await render();
        await click(fixture, calendarButton(fixture));

        // Long lines are folded in the file, as RFC 5545 requires, so read it back the way a calendar app does.
        const content = (download.mock.calls[0][1] as string).replace(/\r\n /g, '');
        const day = sent.arrivalDate.replaceAll('-', '');
        expect(content).toContain('SUMMARY:Airport pickup – UA1234\r\n');
        expect(content).toContain(`DTSTART:${day}T143000\r\n`);
        expect(content).toContain(`DTEND:${day}T153000\r\n`);
        expect(content).toContain(
          'DESCRIPTION:Airline: United Airlines\\nGuests: 2\\nNotes: Child seat please\\nYour driver will be waiting at arrivals.\r\n',
        );
      });

      it('uses the updated details after an update', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        await type(fixture, '#arrivalTime', '18:45');
        await type(fixture, '#numOfGuests', '5');
        await submit(fixture);
        response.next();
        await settle(fixture);

        await click(fixture, calendarButton(fixture));
        const content: string = download.mock.calls[0][1];
        expect(content).toContain(`DTSTART:${sent.arrivalDate.replaceAll('-', '')}T184500`);
        expect(content).toContain('Guests: 5');
      });

      it('tells screen reader users the file was downloaded, since a download gives no sign on screen', async () => {
        const fixture = await render();
        await click(fixture, calendarButton(fixture));
        expect(announce).toHaveBeenCalledWith('Calendar file downloaded. Open it to add your pickup to your calendar.', 0);
      });

      it('hides the decorative icon from screen readers', async () => {
        expect(query(await render(), 'button.button--secondary svg')?.getAttribute('aria-hidden')).toBe('true');
      });

      it('works straight after sending, without reloading', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
        await fillForm(fixture, { flightNumber: 'DL 55', airline: 'Delta Air Lines', time: '08:15' });
        await submit(fixture);
        response.next();
        await settle(fixture);

        await click(fixture, calendarButton(fixture));
        expect(download.mock.calls[0][0]).toMatch(/^airport-pickup-DL55-\d{4}-\d{2}-\d{2}\.ics$/);
      });
    });

    it('opens a blank form for another flight', async () => {
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));

      expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
      expect(value(fixture, '#flightNumber')).toBe('');
      expect(value(fixture, '#numOfGuests')).toBe('1');
      expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
    });

    it('does not show one guest\'s flight to another guest on the same device', async () => {
      client.store.clear();
      client.seed('someone-else', sent);
      const fixture = await render();
      expect(query(fixture, 'form')).not.toBeNull();
    });
  });

  describe('the guest\'s pickup history', () => {
    const sent: FlightInfoPayload = {
      airline: 'United Airlines',
      arrivalDate: daysFromNow(30),
      arrivalTime: '14:30',
      flightNumber: 'UA1234',
      numOfGuests: 2,
      comments: 'Child seat please',
    };
    /** "Dec 22", or "Jan 5, 2028" when the year isn't this one: how the repeated-flight question words a date. */
    const shortDate = (iso: string) => {
      const date = parseLocalDate(iso)!;
      const showYear = date.getFullYear() !== new Date().getFullYear();
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(showYear && { year: 'numeric' }) });
    };
    const question = (fixture: Fixture) => textOf(fixture, '#duplicate-question');

    describe('on arrival', () => {
      it('shows the latest pickup from the guest\'s account, on any device', async () => {
        client.seed(UID, { ...sent, flightNumber: 'DL55', airline: 'Delta Air Lines' });
        client.seed(UID, sent); // seeded last, so it is the newest

        const fixture = await render();
        expect(textOf(fixture, 'app-boarding-pass')).toContain('UA1234');
        expect(textOf(fixture, 'app-boarding-pass')).not.toContain('DL55');
        expect(query(fixture, 'form')).toBeNull();
      });

      it('shows the form to a guest with no pickups yet', async () => {
        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
      });

      it('shows that it is loading while the history is fetched, and not an empty form that jumps', async () => {
        let finish!: (pickups: Pickup[]) => void;
        vi.spyOn(client, 'list').mockReturnValue(new Promise((resolve) => (finish = resolve)));
        TestBed.configureTestingModule({});

        const fixture = await renderWithoutWaiting();
        expect(textOf(fixture, '[role="status"]')).toBe('Loading your details…');
        expect(query(fixture, 'form')).toBeNull();
        expect(query(fixture, 'h1')).toBeNull(); // a heading would take focus now, and again when the page is ready

        finish([client.seed(UID, sent)]);
        await settle(fixture);
        expect(query(fixture, 'app-boarding-pass')).not.toBeNull();
      });

      it('shows the form after 5 seconds if the history never answers, instead of "Loading" forever', async () => {
        // The reported bug: with no Firestore database behind it, the SDK retries silently and never fails.
        vi.useFakeTimers();
        try {
          vi.spyOn(client, 'list').mockReturnValue(new Promise(() => undefined));
          const fixture = await renderWithoutWaiting();
          expect(textOf(fixture, '[role="status"]')).toBe('Loading your details…');

          await vi.advanceTimersByTimeAsync(4999);
          fixture.detectChanges();
          expect(textOf(fixture, '[role="status"]')).toBe('Loading your details…');

          await vi.advanceTimersByTimeAsync(1);
          fixture.detectChanges();
          expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
          expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
        } finally {
          vi.useRealTimers();
        }
      });

      it('still lets the guest send their flight if the history cannot be read', async () => {
        client.failing.add('list');
        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
        expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
      });

      it('does not show another guest\'s pickups', async () => {
        client.seed('someone-else', sent);
        expect(query(await render(), 'form')).not.toBeNull();
      });

      it('offers a link to all pickups', async () => {
        client.seed(UID, sent);
        const fixture = await render();
        const link = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a')].find((a) => a.textContent?.includes('See all my pickups'));
        expect(link?.getAttribute('href')).toBe('/my-pickups');
      });
    });

    describe('saving after sending', () => {
      it('adds to the history only after the resort has the details', async () => {
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);

        expect(submitRequest).toHaveBeenCalledTimes(1);
        expect(client.writes).toEqual([]); // sent, but not yet confirmed by the resort

        response.next();
        await settle(fixture);
        expect(client.writes.map((write) => write.type)).toEqual(['create']);
      });

      it('saves nothing when the resort does not accept the details', async () => {
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);
        response.error(SERVER_ERROR);
        await settle(fixture);
        expect(client.writes).toEqual([]);
      });

      it('saves exactly what was sent', async () => {
        const fixture = await render();
        await fillForm(fixture, { flightNumber: 'ua 1234', comments: '  Child seat  ' });
        await submit(fixture);
        response.next();
        await settle(fixture);
        expect(client.writes[0].payload).toEqual(sentPayload());
        expect(client.writes[0].payload?.comments).toBe('Child seat');
      });

      describe('when the history cannot be saved', () => {
        async function sendWhileHistoryIsDown() {
          client.failing.add('create');
          const fixture = await render();
          await fillForm(fixture);
          await submit(fixture);
          response.next();
          await settle(fixture);
          return fixture;
        }

        it('still tells the guest they are done, because the resort has the details', async () => {
          const fixture = await sendWhileHistoryIsDown();
          expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
          expect(textOf(fixture, 'app-boarding-pass')).toContain('UA1234');
        });

        it('adds a small note that the history was not saved', async () => {
          const fixture = await sendWhileHistoryIsDown();
          expect(textOf(fixture, '.notice')).toBe("Sent to the resort. We couldn't save it to your history.");
        });

        it('does not show the note when the history saved fine', async () => {
          const fixture = await render();
          await fillForm(fixture);
          await submit(fixture);
          response.next();
          await settle(fixture);
          expect(query(fixture, '.notice')).toBeNull();
        });

        it('still lets the guest add the pickup to a calendar', async () => {
          const fixture = await sendWhileHistoryIsDown();
          await click(fixture, buttonLabeled(fixture, 'Add pickup to calendar'));
          expect(download).toHaveBeenCalledTimes(1);
        });

        it('does not claim it was saved, and does not retry forever', async () => {
          await sendWhileHistoryIsDown();
          expect(history()).toEqual([]);
          expect(submitRequest).toHaveBeenCalledTimes(1);
        });

        it('lets an update after that go to the resort again, and records it as a new pickup if saving works by then', async () => {
          const fixture = await sendWhileHistoryIsDown();
          client.failing.clear();

          response = new Subject<void>();
          submitRequest.mockReturnValue(response);
          await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
          await type(fixture, '#numOfGuests', '5');
          await submit(fixture);
          response.next();
          await settle(fixture);

          expect(history()).toHaveLength(1);
          expect(history()[0].payload.numOfGuests).toBe(5);
          expect(query(fixture, '.notice')).toBeNull();
        });
      });
    });

    describe('updating and adding', () => {
      it('"Update these details" overwrites the same pickup and keeps when it was first sent', async () => {
        const original = client.seed(UID, sent);
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        await type(fixture, '#numOfGuests', '6');
        await submit(fixture);
        response.next();
        await settle(fixture);

        expect(history()).toHaveLength(1);
        expect(history()[0].id).toBe(original.id);
        expect(history()[0].createdAt).toBe(original.createdAt);
        expect(history()[0].updatedAt > original.updatedAt).toBe(true);
        expect(client.writes.map((write) => write.type)).toEqual(['update']);
      });

      it('"Add another flight" creates a separate pickup', async () => {
        const original = client.seed(UID, sent);
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
        await fillForm(fixture, { flightNumber: 'DL 55', airline: 'Delta Air Lines' });
        await submit(fixture);
        response.next();
        await settle(fixture);

        expect(history()).toHaveLength(2);
        expect(history().map((pickup) => pickup.id)).toContain(original.id);
        expect(history().find((pickup) => pickup.id !== original.id)?.payload.flightNumber).toBe('DL55');
      });

      it('hides "Update" once the plane has landed, and keeps everything else', async () => {
        client.seed(UID, { ...sent, arrivalDate: daysFromNow(-1) });
        const fixture = await render();
        expect(buttonLabeled(fixture, 'Something changed? Update these details')).toBeNull();
        expect(buttonLabeled(fixture, 'Add pickup to calendar')).not.toBeNull();
        expect(buttonLabeled(fixture, 'Traveling on another flight? Add it')).not.toBeNull();
      });
    });

    describe('a flight that looks like a repeat', () => {
      beforeEach(() => {
        client.seed(UID, sent);
      });

      /** Opens a blank form and fills it in as the same flight on the same day, with one thing different. */
      async function enterRepeat(overrides: Parameters<typeof fillForm>[1] = { comments: 'Different notes' }) {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
        await fillForm(fixture, { date: sent.arrivalDate, ...overrides });
        await submit(fixture);
        await settle(fixture);
        return fixture;
      }

      it('asks before sending, in plain words', async () => {
        const fixture = await enterRepeat();
        expect(question(fixture)).toBe(`You already sent UA1234 for ${shortDate(sent.arrivalDate)}. Update that pickup instead?`);
        expect(buttonLabeled(fixture, 'Update')).not.toBeNull();
        expect(buttonLabeled(fixture, 'Add as new')).not.toBeNull();
      });

      it('sends nothing until the guest answers', async () => {
        await enterRepeat();
        expect(submitRequest).not.toHaveBeenCalled();
        expect(client.writes).toEqual([]);
      });

      it('moves focus to the question, so a screen reader reads it', async () => {
        const fixture = await enterRepeat();
        expect(document.activeElement).toBe(query(fixture, '[role="group"]'));
        expect(query(fixture, '[role="group"]')?.getAttribute('aria-labelledby')).toBe('duplicate-question');
      });

      it('"Update" sends the new details and changes the earlier pickup instead of adding one', async () => {
        const fixture = await enterRepeat();
        const earlier = history()[0];
        await click(fixture, buttonLabeled(fixture, 'Update'));
        response.next();
        await settle(fixture);

        expect(submitRequest).toHaveBeenCalledTimes(1);
        expect(history()).toHaveLength(1);
        expect(history()[0].id).toBe(earlier.id);
        expect(history()[0].payload.comments).toBe('Different notes');
        expect(client.writes.map((write) => write.type)).toEqual(['update']);
      });

      it('"Add as new" sends the details and keeps both pickups', async () => {
        const fixture = await enterRepeat();
        await click(fixture, buttonLabeled(fixture, 'Add as new'));
        response.next();
        await settle(fixture);

        expect(submitRequest).toHaveBeenCalledTimes(1);
        expect(history()).toHaveLength(2);
        expect(client.writes.map((write) => write.type)).toEqual(['create']);
      });

      it('does not send the resort the very same details twice', async () => {
        const fixture = await enterRepeat({ comments: sent.comments });
        expect(submitRequest).not.toHaveBeenCalled();
        expect(query(fixture, '#duplicate-question')).toBeNull();
        expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
        expect(announce).toHaveBeenCalledWith('You already sent exactly these details.', 0);
        expect(history()).toHaveLength(1);
      });

      it('withdraws the question when the guest changes an answer, since it may no longer be a repeat', async () => {
        const fixture = await enterRepeat();
        expect(query(fixture, '#duplicate-question')).not.toBeNull();

        await type(fixture, '#flightNumber', 'UA 5678');
        expect(query(fixture, '#duplicate-question')).toBeNull();
        expect(buttonLabeled(fixture, 'Send my flight details')).not.toBeNull();
      });

      it('does not ask for a different flight on the same day', async () => {
        const fixture = await enterRepeat({ flightNumber: 'DL 55', airline: 'Delta Air Lines' });
        expect(query(fixture, '#duplicate-question')).toBeNull();
        expect(submitRequest).toHaveBeenCalledTimes(1);
      });

      it('does not ask for the same flight on another day', async () => {
        const fixture = await enterRepeat({ date: daysFromNow(31) });
        expect(query(fixture, '#duplicate-question')).toBeNull();
        expect(submitRequest).toHaveBeenCalledTimes(1);
      });

      it('does not ask when the guest is already updating that pickup', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        await type(fixture, '#numOfGuests', '9');
        await submit(fixture);
        expect(query(fixture, '#duplicate-question')).toBeNull();
        expect(submitRequest).toHaveBeenCalledTimes(1);
      });

      it('does not get in the way if the earlier pickups cannot be read', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
        await fillForm(fixture, { date: sent.arrivalDate });
        client.failing.add('list');
        await submit(fixture);
        await settle(fixture);

        expect(query(fixture, '#duplicate-question')).toBeNull();
        expect(submitRequest).toHaveBeenCalledTimes(1);
      });

      it('sends after 3 seconds if the check for a repeat gets no answer, rather than leaving the guest waiting', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
        await fillForm(fixture, { date: sent.arrivalDate });

        vi.useFakeTimers();
        try {
          vi.spyOn(client, 'list').mockReturnValue(new Promise(() => undefined));
          // Not the submit() helper: it waits for the page to go idle, which it can't while the clock is stopped.
          query<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
          await vi.advanceTimersByTimeAsync(2999);
          expect(submitRequest).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(1);
          expect(submitRequest).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
      });

      it('lets the guest still go back from the question', async () => {
        const fixture = await enterRepeat();
        expect(buttonLabeled(fixture, 'Cancel')).not.toBeNull();
        expect(buttonLabeled(fixture, 'Cancel and keep what I sent before')).toBeNull();
      });
    });

    describe('opened from My pickups', () => {
      let target: Pickup;

      beforeEach(() => {
        target = client.seed(UID, sent, 'edit-me');
        queryParams = { edit: 'edit-me' };
      });

      it('opens the form filled in with that pickup, as an update', async () => {
        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe('Update your flight details');
        expect(value(fixture, '#flightNumber')).toBe('UA1234');
        expect(value(fixture, '#comments')).toBe('Child seat please');
        expect(buttonLabeled(fixture, 'Send updated details')?.disabled).toBe(true); // nothing has changed yet
      });

      it('updates that pickup in place, then leaves the edit address so a refresh does not reopen it', async () => {
        const fixture = await render();
        await type(fixture, '#numOfGuests', '7');
        await submit(fixture);
        response.next();
        await settle(fixture);

        expect(history()).toHaveLength(1);
        expect(history()[0].id).toBe(target.id);
        expect(history()[0].payload.numOfGuests).toBe(7);
        expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: {}, replaceUrl: true }));
        expect(textOf(fixture, 'h1')).toBe('Pickup updated!');
      });

      describe('the confirmation after an update', () => {
        const updateIt = async () => {
          const fixture = await render();
          await type(fixture, '#numOfGuests', '7');
          await submit(fixture);
          response.next();
          await settle(fixture);
          return fixture;
        };

        it('says the pickup was updated, with the name, and stamps the pass', async () => {
          const fixture = await updateIt();
          expect(textOf(fixture, 'h1')).toBe('Pickup updated!');
          expect(textOf(fixture, '.success .lead')).toBe('See you at arrivals, Harshith. The resort team has your new details.');
          expect(textOf(fixture, '.stamp')).toContain('Pickup updated');
          expect(textOf(fixture, '.stamp')).not.toContain('requested');
        });

        it('leaves the name out when the account has none', async () => {
          displayName = null;
          const fixture = await updateIt();
          expect(textOf(fixture, 'h1')).toBe('Pickup updated!');
          expect(textOf(fixture, '.success .lead')).toBe('See you at arrivals. The resort team has your new details.');
        });

        it('announces it to screen readers once the page has settled', async () => {
          await updateIt();
          expect(announce).toHaveBeenLastCalledWith('Pickup updated.', 0);
        });

        it('does not announce an update after a first submission', async () => {
          queryParams = {};
          client.store.clear();
          const fixture = await render();
          await fillForm(fixture);
          await submit(fixture);
          response.next();
          await settle(fixture);
          expect(announce).not.toHaveBeenCalledWith('Pickup updated.', 0);
        });

        it('shows the regular confirmation again after "Cancel and keep what I sent before"', async () => {
          const fixture = await updateIt();
          await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
          await click(fixture, buttonLabeled(fixture, 'Cancel and keep what I sent before'));
          expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
          expect(textOf(fixture, '.success .lead')).toContain("There's nothing else you need to do");
          expect(textOf(fixture, '.stamp')).toContain('Pickup requested');
        });

        it('shows the regular confirmation when the guest opens the pickup again later', async () => {
          // A fresh visit, as when the guest opens the page again or picks the flight in My pickups.
          queryParams = {};
          const fixture = await render();
          expect(textOf(fixture, 'h1')).toBe('See you at arrivals, Harshith!');
          expect(textOf(fixture, '.stamp')).toContain('Pickup requested');
        });
      });

      it('goes back to My pickups when the guest cancels', async () => {
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Cancel and keep what I sent before'));
        expect(router.navigateByUrl).toHaveBeenCalledWith('/my-pickups');
        expect(submitRequest).not.toHaveBeenCalled();
      });

      it('sends the guest to My pickups instead when the pickup does not exist', async () => {
        queryParams = { edit: 'no-such-pickup' };
        await render();
        expect(router.navigateByUrl).toHaveBeenCalledWith('/my-pickups', { replaceUrl: true });
      });

      it("will not open another guest's pickup, even with its id", async () => {
        client.seed('someone-else', sent, 'theirs');
        queryParams = { edit: 'theirs' };
        const fixture = await render();
        expect(router.navigateByUrl).toHaveBeenCalledWith('/my-pickups', { replaceUrl: true });
        expect(query(fixture, 'form')).toBeNull();
      });

      it('will not open a pickup whose plane has already landed', async () => {
        client.seed(UID, { ...sent, arrivalDate: daysFromNow(-3) }, 'landed');
        queryParams = { edit: 'landed' };
        await render();
        expect(router.navigateByUrl).toHaveBeenCalledWith('/my-pickups', { replaceUrl: true });
      });

      it('restores a half-finished edit of that same pickup after a refresh', async () => {
        saveFlightDraft({ ...toDraft(sent), numOfGuests: 8, pickupId: 'edit-me' });
        const fixture = await render();
        expect(value(fixture, '#numOfGuests')).toBe('8');
        expect(buttonLabeled(fixture, 'Send updated details')?.disabled).toBe(false);
      });

      it('ignores a draft that belonged to a different pickup', async () => {
        saveFlightDraft({ ...toDraft(sent), numOfGuests: 8, pickupId: 'some-other-pickup' });
        const fixture = await render();
        expect(value(fixture, '#numOfGuests')).toBe('2'); // the pickup's own value
      });
    });

    describe('a refresh in the middle of an update', () => {
      it('stays an update of that pickup, even though the address has no edit in it', async () => {
        const original = client.seed(UID, sent);
        saveFlightDraft({ ...toDraft(sent), numOfGuests: 5, pickupId: original.id });

        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe('Update your flight details');
        await submit(fixture);
        response.next();
        await settle(fixture);

        expect(history()).toHaveLength(1);
        expect(history()[0].id).toBe(original.id);
      });

      it('keeps what was typed, as a new flight, if the pickup it belonged to is gone', async () => {
        saveFlightDraft({ ...toDraft(sent), numOfGuests: 5, pickupId: 'deleted-meanwhile' });
        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
        expect(value(fixture, '#numOfGuests')).toBe('5');
      });

      it('saves the pickup being updated in the draft', async () => {
        const original = client.seed(UID, sent);
        const fixture = await render();
        await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
        await type(fixture, '#numOfGuests', '3');
        await new Promise((resolve) => setTimeout(resolve, 350));
        expect(loadFlightDraft()?.pickupId).toBe(original.id);
      });
    });

    describe('opened with "Add a flight"', () => {
      beforeEach(() => {
        queryParams = { new: '1' };
      });

      it('shows a blank form even though there are earlier pickups', async () => {
        client.seed(UID, sent);
        const fixture = await render();
        expect(textOf(fixture, 'h1')).toBe("Let's plan your airport pickup");
        expect(value(fixture, '#flightNumber')).toBe('');
      });

      it('ignores a draft that was an update to another pickup', async () => {
        saveFlightDraft({ ...toDraft(sent), pickupId: 'someone-elses-edit' });
        const fixture = await render();
        expect(value(fixture, '#flightNumber')).toBe('');
      });

      it('lets the guest go back to My pickups, where they came from', async () => {
        client.seed(UID, sent);
        const fixture = await render();
        expect(buttonLabeled(fixture, 'Cancel and keep what I sent before')).toBeNull();
        await click(fixture, buttonLabeled(fixture, 'Cancel'));
        expect(router.navigateByUrl).toHaveBeenCalledWith('/my-pickups');
      });

      it('leaves the address after sending, so a refresh does not reopen a blank form', async () => {
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);
        response.next();
        await settle(fixture);
        expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: {}, replaceUrl: true }));
      });
    });
  });

  describe('scanning a boarding pass', () => {
    /** The pickup that was already sent, and the boarding pass for exactly that flight. */
    const day = daysFromNow(8);
    const stored: FlightInfoPayload = { airline: 'IndiGo Airlines', arrivalDate: day, arrivalTime: '20:20', flightNumber: '6E2016', numOfGuests: 2 };
    const samePass = passFor('6E', '2016', day);
    const dayLabel = () => {
      const date = parseLocalDate(day)!;
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
    };
    const sendButton = (fixture: Fixture) => buttonLabeled(fixture, 'Send updated details')!;
    const notice = (fixture: Fixture) => textOf(fixture, '.scan-notice');

    /** Reads the pass from a photo or screenshot the guest chose. */
    async function byUpload(fixture: Fixture) {
      buttonLabeled(fixture, 'Scan boarding pass')!.click();
      await fixture.whenStable();
      const input = query<HTMLInputElement>(fixture, 'input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'pass.jpg', { type: 'image/jpeg' })], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);
    }

    /** Reads the pass from the phone's camera, which looks at the picture a few times a second. */
    async function byCamera(fixture: Fixture) {
      camera.prefersCamera.mockReturnValue(true);
      buttonLabeled(fixture, 'Scan boarding pass')!.click();
      // Real, short waits: a fake clock would also stop the page's own change detection from ever running.
      await vi.waitFor(() => expect(decoder.decode).toHaveBeenCalled(), { timeout: 2000, interval: 20 });
      await settle(fixture);
    }

    const methods = [
      ['a photo upload', byUpload],
      ['the camera', byCamera],
    ] as const;

    describe.each(methods)('read from %s', (_how, scan) => {
      /** The reported case: open an update to a pickup, then scan the pass for that same flight. */
      async function updateThenScan(pass: string) {
        client.seed(UID, stored, 'p1');
        queryParams = { edit: 'p1' };
        decoder.decode.mockResolvedValue(pass);
        const fixture = await render();
        await scan(fixture);
        return fixture;
      }

      describe('the same flight that was already sent', () => {
        it('leaves every answer exactly as it was sent', async () => {
          const fixture = await updateThenScan(samePass);
          expect(value(fixture, '#flightNumber')).toBe('6E2016');
          expect(value(fixture, '#airline')).toBe('IndiGo Airlines');
          expect(value(fixture, '#arrivalDate')).toBe(day);
          expect(value(fixture, '#arrivalTime')).toBe('20:20');
          expect(value(fixture, '#numOfGuests')).toBe('2');
        });

        it('says it is the flight already sent, instead of claiming to have filled something in', async () => {
          const fixture = await updateThenScan(samePass);
          expect(notice(fixture)).toContain(`That's the flight you already sent: 6E 2016, ${dayLabel()}`);
          expect(notice(fixture)).toContain('Nothing is different yet.');
          expect(notice(fixture)).not.toContain('Filled from your boarding pass');
          expect(notice(fixture)).not.toContain('the day your flight leaves'); // the date matches, so there is nothing to check
          expect(notice(fixture)).not.toContain('Add your landing time'); // the time is already there
        });

        it('agrees with the form: still nothing to send, with the same explanation under the button', async () => {
          const fixture = await updateThenScan(samePass);
          expect(sendButton(fixture).disabled).toBe(true);
          expect(textOf(fixture, '#unchanged-hint')).toBe('Nothing has changed yet. Edit a field, or keep what you sent before.');
        });

        it('sends nothing to the resort, even if the form is submitted another way', async () => {
          const fixture = await updateThenScan(samePass);
          await submit(fixture);
          expect(submitRequest).not.toHaveBeenCalled();
          expect(client.writes).toEqual([]);
        });

        it('says so to a screen reader too', async () => {
          await updateThenScan(samePass);
          expect(announce).toHaveBeenCalledWith(expect.stringContaining("That's the flight you already sent: 6E 2016"), 0);
        });

        it('lets the guest go on to change the landing time, and then send', async () => {
          const fixture = await updateThenScan(samePass);
          await type(fixture, '#arrivalTime', '21:05');
          expect(sendButton(fixture).disabled).toBe(false);

          await submit(fixture);
          response.next();
          await settle(fixture);
          expect(sentPayload()).toMatchObject({ flightNumber: '6E2016', arrivalTime: '21:05', numOfGuests: 2 });
          expect(history()).toHaveLength(1); // the same pickup, updated
          expect(history()[0].id).toBe('p1');
        });

        it('keeps changes the guest made before scanning, and says so', async () => {
          client.seed(UID, stored, 'p1');
          queryParams = { edit: 'p1' };
          decoder.decode.mockResolvedValue(samePass);
          const fixture = await render();
          await type(fixture, '#numOfGuests', '3');
          await scan(fixture);

          expect(value(fixture, '#numOfGuests')).toBe('3');
          expect(sendButton(fixture).disabled).toBe(false);
          expect(notice(fixture)).toContain('Your other changes are still there.');
          expect(notice(fixture)).not.toContain('Nothing is different yet.');
        });

        it('puts the flight back if the guest had changed it, so the pass wins', async () => {
          client.seed(UID, stored, 'p1');
          queryParams = { edit: 'p1' };
          decoder.decode.mockResolvedValue(samePass);
          const fixture = await render();
          await type(fixture, '#flightNumber', 'UA 9999');
          expect(sendButton(fixture).disabled).toBe(false);

          await scan(fixture);
          expect(value(fixture, '#flightNumber')).toBe('6E2016');
          expect(value(fixture, '#airline')).toBe('IndiGo Airlines');
          expect(sendButton(fixture).disabled).toBe(true);
        });

        it('works from "Update these details" on the confirmation too, not just from My pickups', async () => {
          client.seed(UID, stored, 'p1');
          decoder.decode.mockResolvedValue(samePass);
          const fixture = await render();
          await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
          await scan(fixture);

          expect(notice(fixture)).toContain("That's the flight you already sent");
          expect(sendButton(fixture).disabled).toBe(true);
          expect(value(fixture, '#arrivalTime')).toBe('20:20');
        });
      });

      describe('a different flight', () => {
        it('fills it in and offers to send the update', async () => {
          const fixture = await updateThenScan(passFor('UA', '1234', day));
          expect(value(fixture, '#flightNumber')).toBe('UA 1234');
          expect(value(fixture, '#airline')).toBe('United Airlines');
          expect(sendButton(fixture).disabled).toBe(false);
          expect(query(fixture, '#unchanged-hint')).toBeNull();
          expect(notice(fixture)).toContain(`Filled from your boarding pass: UA 1234, ${dayLabel()}`);
        });

        it('keeps the landing time and guests, which a pass does not carry', async () => {
          const fixture = await updateThenScan(passFor('UA', '1234', day));
          expect(value(fixture, '#arrivalTime')).toBe('20:20');
          expect(value(fixture, '#numOfGuests')).toBe('2');
          expect(notice(fixture)).not.toContain('Add your landing time');
        });

        it('updates the same pickup when sent', async () => {
          const fixture = await updateThenScan(passFor('UA', '1234', day));
          await submit(fixture);
          response.next();
          await settle(fixture);

          expect(sentPayload()).toMatchObject({ flightNumber: 'UA1234', airline: 'United Airlines' });
          expect(history()).toHaveLength(1);
          expect(history()[0].id).toBe('p1');
        });
      });

      describe('the same flight on another day', () => {
        it('is treated as a change, because the day is different', async () => {
          const fixture = await updateThenScan(passFor('6E', '2016', daysFromNow(9)));
          expect(value(fixture, '#arrivalDate')).toBe(daysFromNow(9));
          expect(sendButton(fixture).disabled).toBe(false);
          expect(notice(fixture)).toContain('Filled from your boarding pass: 6E 2016');
          expect(notice(fixture)).toContain('The date is the day your flight leaves.');
        });
      });

      describe('on a new flight, not an update', () => {
        async function scanOnNewForm() {
          decoder.decode.mockResolvedValue(samePass);
          const fixture = await render();
          await scan(fixture);
          return fixture;
        }

        it('fills in the flight, the airline and the date, and leaves the time', async () => {
          const fixture = await scanOnNewForm();
          expect(value(fixture, '#flightNumber')).toBe('6E 2016');
          expect(value(fixture, '#airline')).toBe('IndiGo Airlines');
          expect(value(fixture, '#arrivalDate')).toBe(day);
          expect(value(fixture, '#arrivalTime')).toBe('');
        });

        it('says what it filled, that the date is the day the flight leaves, and to add the landing time', async () => {
          const fixture = await scanOnNewForm();
          expect(notice(fixture)).toContain(`Filled from your boarding pass: 6E 2016, ${dayLabel()}`);
          expect(notice(fixture)).toContain('The date is the day your flight leaves. If you land on a different day, change it.');
          expect(notice(fixture)).toContain('Add your landing time from your ticket.');
        });

        it('moves focus to the landing time, the one thing left to do', async () => {
          const fixture = await scanOnNewForm();
          expect(document.activeElement?.id).toBe('arrivalTime');
        });

        it('says it to a screen reader, once, without also reading out the date separately', async () => {
          await scanOnNewForm();
          const spoken = announce.mock.calls.map(([text]) => text as string);
          expect(spoken.filter((text) => text.startsWith('Filled from your boarding pass'))).toHaveLength(1);
          expect(spoken.some((text) => text.startsWith('Arrival date:'))).toBe(false);
        });

        it('does not fill in the airline for a carrier that is not in the list, and still fills the rest', async () => {
          decoder.decode.mockResolvedValue(passFor('ZZ', '12', day));
          const fixture = await render();
          await scan(fixture);
          expect(value(fixture, '#flightNumber')).toBe('ZZ 12');
          expect(value(fixture, '#airline')).toBe('');
          expect(value(fixture, '#arrivalDate')).toBe(day);
        });

        it('replaces what the guest had typed, because they asked for the scan', async () => {
          decoder.decode.mockResolvedValue(samePass);
          const fixture = await render();
          await type(fixture, '#flightNumber', 'DL 55');
          await type(fixture, '#airline', 'Delta Air Lines');
          await scan(fixture);
          expect(value(fixture, '#flightNumber')).toBe('6E 2016');
          expect(value(fixture, '#airline')).toBe('IndiGo Airlines');
        });

        it('keeps a landing time the guest already entered, and does not ask for it again', async () => {
          decoder.decode.mockResolvedValue(samePass);
          const fixture = await render();
          await type(fixture, '#arrivalTime', '20:20');
          await scan(fixture);
          expect(value(fixture, '#arrivalTime')).toBe('20:20');
          expect(notice(fixture)).not.toContain('Add your landing time');
        });

        it('sends the scanned flight', async () => {
          const fixture = await scanOnNewForm();
          await type(fixture, '#arrivalTime', '20:20');
          await type(fixture, '#numOfGuests', '2');
          await submit(fixture);
          expect(sentPayload()).toEqual({ airline: 'IndiGo Airlines', arrivalDate: day, arrivalTime: '20:20', flightNumber: '6E2016', numOfGuests: 2 });
        });
      });

      it('shows nothing about a scan if the barcode could not be read', async () => {
        decoder.decode.mockResolvedValue(null);
        client.seed(UID, stored, 'p1');
        queryParams = { edit: 'p1' };
        const fixture = await render();
        // The camera keeps looking, so only the photo path ends here. Either way, the form must be untouched.
        if (scan === byUpload) {
          await scan(fixture);
        }
        expect(query(fixture, '.scan-notice')).toBeNull();
        expect(value(fixture, '#flightNumber')).toBe('6E2016');
        expect(sendButton(fixture).disabled).toBe(true);
      });
    });

    it('reads the same flight the same way from the camera as from a photo', async () => {
      // The form cannot tell how the pass was read, so both must leave it in exactly the same state.
      const states: string[] = [];
      for (const scan of [byUpload, byCamera]) {
        TestBed.resetTestingModule();
        client = new FakePickupClient();
        client.seed(UID, stored, 'p1');
        queryParams = { edit: 'p1' };
        decoder.decode.mockClear(); // so the camera run waits for its own read, not the photo run's
        decoder.decode.mockResolvedValue(samePass);
        const fixture = await render();
        await scan(fixture);
        states.push(JSON.stringify({ notice: notice(fixture), disabled: sendButton(fixture).disabled, f: value(fixture, '#flightNumber'), t: value(fixture, '#arrivalTime') }));
        fixture.destroy();
      }
      expect(states[0]).toBe(states[1]);
    });
  });

  describe('accessibility', () => {
    describe('required fields', () => {
      it.each(['#flightNumber', '#airline', '#arrivalDate', '#arrivalTime', '#numOfGuests'])(
        'tells screen readers %s is required',
        async (selector) => {
          expect(query(await render(), selector)?.getAttribute('aria-required')).toBe('true');
        },
      );

      it('does not mark the optional notes as required', async () => {
        expect(query(await render(), '#comments')?.hasAttribute('aria-required')).toBe(false);
      });
    });

    describe('reading answers back aloud', () => {
      it('says the date in words once the guest picks it', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 5, 15, 9, 0));
        const fixture = await render();
        await type(fixture, '#arrivalDate', '2026-12-22');
        expect(announce).toHaveBeenCalledWith('Arrival date: Tuesday, December 22.');
        vi.useRealTimers();
      });

      it('says the time in 12-hour form', async () => {
        const fixture = await render();
        await type(fixture, '#arrivalTime', '14:18');
        expect(announce).toHaveBeenCalledWith('Arrival time: Lands 2:18 PM local.');
      });

      it('stays quiet while the date or time is incomplete or wrong', async () => {
        const fixture = await render();
        await type(fixture, '#arrivalDate', daysFromNow(-5));
        await type(fixture, '#arrivalTime', '');
        expect(announce).not.toHaveBeenCalled();
      });

      it('does not announce answers the app filled in itself, such as a restored draft', async () => {
        saveFlightDraft({
          airline: 'Delta Air Lines', flightNumber: 'DL 55', arrivalDate: daysFromNow(10),
          arrivalTime: '08:15', numOfGuests: 1, comments: '',
        });
        const fixture = await render();
        await fixture.whenStable();
        expect(announce).not.toHaveBeenCalled();
      });

      it('says when the airline was filled in from the flight number', async () => {
        const fixture = await render();
        await type(fixture, '#flightNumber', 'UA 1234');
        expect(announce).toHaveBeenCalledWith('Airline filled in as United Airlines, from your flight number.');
      });

      it('does not announce a fill-in for an airline the guest typed', async () => {
        const fixture = await render();
        await type(fixture, '#airline', 'Tiny Island Air');
        await type(fixture, '#flightNumber', 'UA 1234');
        expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('filled in'));
      });
    });

    describe('when the form has problems', () => {
      it('says how many, and which, while focus goes to the first one', async () => {
        const fixture = await render();
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith(
          '4 answers need fixing before you can send: Flight number, Airline, Arrival date, Arrival time.',
          400,
        );
      });

      it('uses the singular for one problem', async () => {
        const fixture = await render();
        await fillForm(fixture, { flightNumber: '' });
        await type(fixture, '#airline', 'Tiny Island Air');
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith('1 answer needs fixing before you can send: Flight number.', 400);
      });

      it('names the notes field when they are too long', async () => {
        const fixture = await render();
        await fillForm(fixture, { comments: 'x'.repeat(501) });
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith('1 answer needs fixing before you can send: Notes.', 400);
      });

      it('says nothing extra when everything is fine', async () => {
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);
        expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('fixing'), expect.anything());
      });
    });

    describe('sending', () => {
      it('says it is sending, since the button is disabled while it happens', async () => {
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);
        expect(announce).toHaveBeenCalledWith('Sending your details…', 0);
      });

      it('puts focus on "Try again" after a failure, instead of dropping it to the top of the page', async () => {
        const fixture = await render();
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
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);
        response.error(SERVER_ERROR);
        await settle(fixture);
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
      });

      it('scrolls without animation when the guest prefers reduced motion', async () => {
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
        const fixture = await render();
        await fillForm(fixture);
        await submit(fixture);
        response.error(SERVER_ERROR);
        await settle(fixture);
        expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
      });
    });
  });
});
