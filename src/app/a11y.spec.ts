import { Component, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import axe from 'axe-core';
import { Observable, Subject } from 'rxjs';
import { App } from './app';
import { Airline, AirlineDirectory } from './core/airlines/airline-directory.service';
import { AuthService } from './core/auth/auth.service';
import { FlightInfoPayload } from './core/flight/flight-info.model';
import { FlightInfoService } from './core/flight/flight-info.service';
import { FirestorePickupClient } from './core/pickups/firestore-pickup-client';
import { MyPickups } from './features/my-pickups/my-pickups';
import { FakePickupClient } from '../testing/fake-pickup-client';
import { FlightDetails } from './features/flight-details/flight-details';
import { addDays, toLocalIsoDate } from './features/flight-details/flight-details.validators';
import { SignIn } from './features/sign-in/sign-in';
import { buttonLabeled, click, query, submit, type } from '../testing/dom-helpers';

/**
 * Runs the axe accessibility engine over every state of every page, against WCAG 2.0, 2.1 and 2.2 level A and AA.
 *
 * Color contrast is checked separately (npm run a11y:contrast), because it needs real page layout
 * and this test environment has none.
 */
async function violationsIn(fixture: ComponentFixture<unknown>): Promise<string[]> {
  const results = await axe.run(fixture.nativeElement as HTMLElement, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${violation.help} -> ${node.target.join(' ')}`),
  );
}

const AIRLINES: Airline[] = [
  { name: 'United Airlines', code: 'UA' },
  { name: 'United Airways', code: '4H' },
];

const SENT: FlightInfoPayload = {
  airline: 'United Airlines',
  arrivalDate: toLocalIsoDate(addDays(new Date(), 30)),
  arrivalTime: '14:30',
  flightNumber: 'UA1234',
  numOfGuests: 2,
  comments: 'Child seat please',
};

/** Lets the guest's history finish loading, and the page react to it. */
const settle = async (fixture: { whenStable(): Promise<unknown> }) => {
  await new Promise((resolve) => setTimeout(resolve));
  await fixture.whenStable();
};

const guestAuth = {
  uid: computed(() => 'user-1'),
  email: computed(() => 'harshith@example.com'),
  displayName: computed(() => 'Harshith Kumar'),
  whenReady: () => Promise.resolve(),
  isSignedIn: () => true,
  signOut: vi.fn(),
};

describe('accessibility (axe, WCAG 2.2 AA)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.stubGlobal('scrollTo', vi.fn());
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('can actually find problems, so a clean result means something', async () => {
    @Component({ template: `<img src="beach.png" /><input /><button></button>` })
    class Broken {}
    const fixture = TestBed.createComponent(Broken);
    fixture.detectChanges();

    const found = await violationsIn(fixture);
    expect(found.map((line) => line.split(':')[0])).toEqual(expect.arrayContaining(['image-alt', 'label', 'button-name']));
  });

  describe('sign-in page', () => {
    let signIn: ReturnType<typeof vi.fn>;

    function render() {
      signIn = vi.fn().mockResolvedValue(undefined);
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: AuthService, useValue: { ...guestAuth, isSignedIn: () => false, signInWithEmail: signIn, signInWithGoogle: vi.fn(), sendPasswordReset: vi.fn().mockResolvedValue(undefined) } },
        ],
      });
      const fixture = TestBed.createComponent(SignIn);
      fixture.detectChanges();
      return fixture;
    }

    it('has no problems when it first opens', async () => {
      expect(await violationsIn(render())).toEqual([]);
    });

    it('has no problems with errors showing', async () => {
      const fixture = render();
      await submit(fixture);
      expect(query(fixture, '.error')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with a sign-in failure showing', async () => {
      const fixture = render();
      signIn.mockRejectedValue(new Error("That email and password don't match."));
      await type(fixture, '#email', 'guest@example.com');
      await type(fixture, '#password', 'wrong');
      await submit(fixture);
      expect(query(fixture, '[role="alert"]')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems after asking for a password reset', async () => {
      const fixture = render();
      await type(fixture, '#email', 'guest@example.com');
      await click(fixture, buttonLabeled(fixture, 'Forgot password?'));
      expect(query(fixture, '.notice')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with the password showing', async () => {
      const fixture = render();
      await click(fixture, '.password__toggle');
      expect(await violationsIn(fixture)).toEqual([]);
    });
  });

  describe('flight form', () => {
    let response: Subject<void>;
    let client: FakePickupClient;

    beforeEach(() => {
      client = new FakePickupClient();
    });

    async function render() {
      response = new Subject<void>();
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: FirestorePickupClient, useValue: client },
          { provide: AuthService, useValue: guestAuth },
          { provide: FlightInfoService, useValue: { submit: vi.fn((): Observable<void> => response) } },
          {
            provide: AirlineDirectory,
            useValue: {
              search: (text: string) => AIRLINES.filter((a) => a.name.toLowerCase().includes(text.trim().toLowerCase())),
              findByCode: (code: string) => AIRLINES.find((a) => a.code === code.toUpperCase()) ?? null,
            },
          },
        ],
      });
      const fixture = TestBed.createComponent(FlightDetails);
      fixture.detectChanges();
      await settle(fixture); // the guest's history loads before the page decides what to show
      return fixture;
    }

    const fillValid = async (fixture: ComponentFixture<unknown>) => {
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#arrivalDate', toLocalIsoDate(addDays(new Date(), 30)));
      await type(fixture, '#arrivalTime', '14:30');
    };

    it('has no problems when it first opens', async () => {
      expect(await violationsIn(await render())).toEqual([]);
    });

    it('has no problems with every error showing', async () => {
      const fixture = await render();
      await submit(fixture);
      expect(fixture.nativeElement.querySelectorAll('.error').length).toBeGreaterThan(3);
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with the read-backs under the fields showing', async () => {
      const fixture = await render();
      await fillValid(fixture);
      expect(fixture.nativeElement.querySelectorAll('app-field-confirmation').length).toBe(3);
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with the airline suggestions open', async () => {
      const fixture = await render();
      await type(fixture, '#airline', 'united');
      expect(fixture.nativeElement.querySelectorAll('[role="option"]').length).toBe(2);
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems while sending', async () => {
      const fixture = await render();
      await fillValid(fixture);
      await submit(fixture);
      expect(buttonLabeled(fixture, /Sending your details/)).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with a failure showing', async () => {
      const fixture = await render();
      await fillValid(fixture);
      await submit(fixture);
      response.error({ kind: 'server', title: 'The booking system is having trouble', message: 'Please try again.', reference: 'HTTP 503' });
      await fixture.whenStable();
      expect(query(fixture, '[role="alert"]')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems on the confirmation', async () => {
      client.seed('user-1', SENT);
      const fixture = await render();
      expect(query(fixture, 'app-boarding-pass')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems when updating details already sent', async () => {
      client.seed('user-1', SENT);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
      expect(await violationsIn(fixture)).toEqual([]);
    });
  
    it('has no problems with the "update that pickup instead?" question showing', async () => {
      client.seed('user-1', SENT);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Traveling on another flight? Add it'));
      await type(fixture, '#flightNumber', 'UA 1234');
      await type(fixture, '#arrivalDate', SENT.arrivalDate);
      await type(fixture, '#arrivalTime', '09:00');
      await submit(fixture);
      await settle(fixture);
      expect(query(fixture, '#duplicate-question')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with an update that has not changed yet, and its hint', async () => {
      client.seed('user-1', SENT);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Something changed? Update these details'));
      expect(query(fixture, '#unchanged-hint')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems on the confirmation when the history could not be saved', async () => {
      client.failing.add('create');
      const fixture = await render();
      await fillValid(fixture);
      await type(fixture, '#airline', 'United Airlines');
      await submit(fixture);
      response.next();
      await settle(fixture);
      expect(query(fixture, '.notice')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems while the history is loading', async () => {
      vi.spyOn(client, 'list').mockReturnValue(new Promise(() => undefined));
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: FirestorePickupClient, useValue: client },
          { provide: AuthService, useValue: guestAuth },
        ],
      });
      const fixture = TestBed.createComponent(FlightDetails);
      fixture.detectChanges();
      expect(query(fixture, '[role="status"]')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });
  });

  describe('my pickups', () => {
    let client: FakePickupClient;

    beforeEach(() => {
      client = new FakePickupClient();
    });

    async function render() {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: FirestorePickupClient, useValue: client },
          { provide: AuthService, useValue: guestAuth },
        ],
      });
      const fixture = TestBed.createComponent(MyPickups);
      fixture.detectChanges();
      await settle(fixture);
      return fixture;
    }

    it('has no problems with a list of pickups', async () => {
      client.seed('user-1', SENT);
      client.seed('user-1', { ...SENT, flightNumber: 'DL55', airline: 'Delta Air Lines', arrivalDate: toLocalIsoDate(addDays(new Date(), -2)) });
      const fixture = await render();
      expect(fixture.nativeElement.querySelectorAll('.pickup')).toHaveLength(2);
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems when empty', async () => {
      const fixture = await render();
      expect(query(fixture, '.empty')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems when it could not load', async () => {
      client.failing.add('list');
      const fixture = await render();
      expect(query(fixture, '[role="alert"]')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems while asking whether to cancel a pickup', async () => {
      client.seed('user-1', SENT);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));
      expect(query(fixture, '.confirm')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems when cancelling failed', async () => {
      client.seed('user-1', SENT);
      client.failing.add('remove');
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup'));
      await settle(fixture);
      expect(query(fixture, '.confirm [role="alert"]')).not.toBeNull();
      expect(await violationsIn(fixture)).toEqual([]);
    });
  });

  describe('page frame', () => {
    async function render() {
      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: '**', children: [] }]), { provide: AuthService, useValue: guestAuth }],
      });
      const fixture = TestBed.createComponent(App);
      fixture.detectChanges();
      await TestBed.inject(Router).navigateByUrl('/');
      await fixture.whenStable();
      return fixture;
    }

    it('has no problems: skip link, header, main region and account button', async () => {
      const fixture = await render();
      expect(await violationsIn(fixture)).toEqual([]);
    });

    it('has no problems with the account menu open', async () => {
      const fixture = await render();
      await click(fixture, '.avatar');
      expect(await violationsIn(fixture)).toEqual([]);
    });
  });
});
