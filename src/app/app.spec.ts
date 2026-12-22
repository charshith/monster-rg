import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { Announcer } from './core/a11y/announcer.service';
import { AuthService } from './core/auth/auth.service';
import { saveFlightDraft, saveFlightSubmission, loadFlightDraft, loadFlightSubmission } from './features/flight-details/flight-storage';
import { buttonLabeled, click, keydown, query, queryAll, textOf } from '../testing/dom-helpers';

interface FakeUser {
  uid: string;
  name: string | null;
  email: string | null;
}

describe('App shell', () => {
  const user = signal<FakeUser | null>(null);
  let signOut: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.spyOn>;

  const signIn = (overrides: Partial<FakeUser> = {}) =>
    user.set({ uid: 'user-1', name: 'Harshith Kumar', email: 'harshith@example.com', ...overrides });

  async function render() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        {
          provide: AuthService,
          useValue: {
            uid: computed(() => user()?.uid ?? null),
            email: computed(() => user()?.email ?? null),
            displayName: computed(() => user()?.name ?? user()?.email ?? null),
            signOut,
          },
        },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  /** Lets effects and queued navigations run. */
  const flush = async (fixture: Awaited<ReturnType<typeof render>>) => {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  beforeEach(() => {
    user.set(null);
    signOut = vi.fn().mockResolvedValue(undefined);
    sessionStorage.clear();
    localStorage.clear();
  });

  describe('header', () => {
    it('shows the company name', async () => {
      const fixture = await render();
      expect(textOf(fixture, '.brand')).toBe('Monster Reservations Group');
    });

    it('shows no account controls to someone who is signed out', async () => {
      const fixture = await render();
      expect(query(fixture, '.avatar')).toBeNull();
      expect(buttonLabeled(fixture, 'Sign out')).toBeNull();
    });

    it('shows a circle with the first letter of the name, not the email', async () => {
      signIn();
      const fixture = await render();

      expect(textOf(fixture, '.avatar [aria-hidden="true"]')).toBe('H');
      // The email only appears in the hover tooltip, not in the visible header.
      const header = query(fixture, '.header')!.cloneNode(true) as HTMLElement;
      header.querySelector('#account-tooltip')?.remove();
      expect(header.textContent).not.toContain('harshith@');
      expect(textOf(fixture, '#account-tooltip')).toContain('harshith@example.com');
    });

    it('uses the first letter of the email when the account has no name', async () => {
      signIn({ name: null, email: 'zoe@example.com' });
      expect(textOf(await render(), '.avatar [aria-hidden="true"]')).toBe('Z');
    });

    it('keeps accented letters whole and upper-cases them', async () => {
      signIn({ name: 'émile Durand' });
      expect(textOf(await render(), '.avatar [aria-hidden="true"]')).toBe('É');
    });

    it('handles names that do not start with a Latin letter', async () => {
      signIn({ name: '李雷' });
      expect(textOf(await render(), '.avatar [aria-hidden="true"]')).toBe('李');
    });

    it('shows the name in the tooltip when there is no email', async () => {
      signIn({ email: null });
      expect(textOf(await render(), '.tooltip__email')).toBe('Harshith Kumar');
    });

    it('names the avatar button and ties the tooltip to it for assistive technology', async () => {
      signIn();
      const fixture = await render();
      const avatar = query(fixture, '.avatar')!;
      expect(avatar.textContent).toContain('Account');
      expect(query(fixture, `#${avatar.getAttribute('aria-describedby')}`)?.getAttribute('role')).toBe('tooltip');
    });
  });

  describe('tooltip on touch screens, which have no hover', () => {
    it('opens when the avatar is tapped and closes on a second tap', async () => {
      signIn();
      const fixture = await render();
      const identity = () => query(fixture, '.account__identity')!;

      await click(fixture, '.avatar');
      expect(identity().classList.contains('account__identity--open')).toBe(true);
      await click(fixture, '.avatar');
      expect(identity().classList.contains('account__identity--open')).toBe(false);
    });

    it('closes on Escape', async () => {
      signIn();
      const fixture = await render();
      await click(fixture, '.avatar');
      keydown(fixture, '.avatar', 'Escape');
      await fixture.whenStable();
      expect(query(fixture, '.account__identity--open')).toBeNull();
    });

    it('closes when the guest taps anywhere else', async () => {
      signIn();
      const fixture = await render();
      await click(fixture, '.avatar');
      await click(fixture, '.brand');
      expect(query(fixture, '.account__identity--open')).toBeNull();
    });

    it('stays open when the tooltip itself is tapped, so the email can be selected', async () => {
      signIn();
      const fixture = await render();
      await click(fixture, '.avatar');
      await click(fixture, '.tooltip');
      expect(query(fixture, '.account__identity--open')).not.toBeNull();
    });
  });

  describe('signing out', () => {
    it('signs out when the button is pressed', async () => {
      signIn();
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Sign out'));
      expect(signOut).toHaveBeenCalledTimes(1);
    });

    it('sends the guest to sign-in and wipes their saved details, however they signed out', async () => {
      signIn();
      saveFlightDraft({ airline: 'A', flightNumber: 'UA1', arrivalDate: '', arrivalTime: '', numOfGuests: 1, comments: '' });
      saveFlightSubmission('user-1', {
        payload: { airline: 'A', arrivalDate: '2027-01-10', arrivalTime: '10:00', flightNumber: 'UA1', numOfGuests: 1 },
        submittedAt: new Date().toISOString(),
      });
      const fixture = await render();
      await flush(fixture);
      navigate.mockClear();

      user.set(null); // e.g. signed out in another tab
      await flush(fixture);

      expect(navigate).toHaveBeenCalledWith('/sign-in');
      expect(loadFlightDraft()).toBeNull();
      expect(loadFlightSubmission('user-1')).toBeNull();
    });

    it('does not touch another guest\'s saved details', async () => {
      signIn();
      saveFlightSubmission('someone-else', {
        payload: { airline: 'A', arrivalDate: '2027-01-10', arrivalTime: '10:00', flightNumber: 'UA1', numOfGuests: 1 },
        submittedAt: new Date().toISOString(),
      });
      const fixture = await render();
      await flush(fixture);
      user.set(null);
      await flush(fixture);

      expect(loadFlightSubmission('someone-else')).not.toBeNull();
    });

    it('does not redirect someone who was never signed in', async () => {
      const fixture = await render();
      await flush(fixture);
      expect(navigate).not.toHaveBeenCalledWith('/sign-in');
    });
  });

  describe('loading bar', () => {
    it('shows while the first page is still being worked out, and hides once it is ready', async () => {
      const fixture = await render();
      expect(query(fixture, '.loading-bar')).not.toBeNull();
      expect(query(fixture, '.loading-bar')?.getAttribute('role')).toBe('progressbar');

      await TestBed.inject(Router).navigateByUrl('/');
      await flush(fixture);
      fixture.detectChanges();
      expect(query(fixture, '.loading-bar')).toBeNull();
    });
  });
});

@Component({ template: `<h1 tabindex="-1" id="page-a">Page A</h1><button>Something</button>` })
class PageA {}

@Component({ template: `<h1 tabindex="-1" id="page-b">Page B</h1>` })
class PageB {}

describe('App shell accessibility', () => {
  const user = signal<FakeUser | null>(null);

  async function render() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'a', component: PageA },
          { path: 'b', component: PageB },
        ]),
        {
          provide: AuthService,
          useValue: {
            uid: computed(() => user()?.uid ?? null),
            email: computed(() => user()?.email ?? null),
            displayName: computed(() => user()?.name ?? user()?.email ?? null),
            signOut: vi.fn(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  const settle = async (fixture: Awaited<ReturnType<typeof render>>) => {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  beforeEach(() => user.set({ uid: 'user-1', name: 'Harshith Kumar', email: 'harshith@example.com' }));

  describe('landmarks', () => {
    it('has one banner and one main region, so screen reader users can jump between them', async () => {
      const fixture = await render();
      expect(queryAll(fixture, 'header')).toHaveLength(1);
      expect(queryAll(fixture, 'main')).toHaveLength(1);
    });
  });

  describe('skip link', () => {
    it('is the first thing in the page, so it is the first stop for the Tab key', async () => {
      const fixture = await render();
      const first = (fixture.nativeElement as HTMLElement).querySelector('a, button, input, [tabindex]');
      expect(first?.textContent?.trim()).toBe('Skip to main content');
    });

    it('moves focus into the main content', async () => {
      const fixture = await render();
      await click(fixture, '.skip-link');
      expect(document.activeElement).toBe(query(fixture, 'main'));
    });

    it('does not send the router to "/#main", which would leave the page', async () => {
      const fixture = await render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      query(fixture, '.skip-link')!.dispatchEvent(click);
      expect(click.defaultPrevented).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('lands on something that can take focus without joining the Tab order', async () => {
      const fixture = await render();
      expect(query(fixture, 'main')?.getAttribute('id')).toBe('main');
      expect(query(fixture, 'main')?.getAttribute('tabindex')).toBe('-1');
      expect(query(fixture, '.skip-link')?.getAttribute('href')).toBe('#main');
    });
  });

  describe('announcements', () => {
    it('keeps one polite status region in the page from the start', async () => {
      const fixture = await render();
      const regions = queryAll(fixture, '[role="status"][aria-live="polite"]');
      expect(regions).toHaveLength(1);
      expect(regions[0].classList.contains('visually-hidden')).toBe(true);
    });

    it('speaks what the announcer is given', async () => {
      const fixture = await render();
      TestBed.inject(Announcer).announce('Lands 2:18 PM local', 0);
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      expect(textOf(fixture, '[role="status"][aria-live="polite"]')).toBe('Lands 2:18 PM local');
    });
  });

  describe('moving between pages', () => {
    it('does not grab focus on the first load', async () => {
      const fixture = await render();
      await TestBed.inject(Router).navigateByUrl('/a');
      await settle(fixture);
      expect(document.activeElement?.id).not.toBe('page-a');
    });

    it('moves focus to the new heading afterwards, so a screen reader reads the page', async () => {
      const fixture = await render();
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/a');
      await settle(fixture);

      await router.navigateByUrl('/b');
      await settle(fixture);
      expect(document.activeElement?.id).toBe('page-b');
    });

    it('drops an announcement meant for the page the guest just left', async () => {
      const fixture = await render();
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/a');
      await settle(fixture);

      TestBed.inject(Announcer).announce('About the old page', 200);
      await router.navigateByUrl('/b');
      await settle(fixture);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await fixture.whenStable();
      expect(textOf(fixture, '[role="status"][aria-live="polite"]')).toBe('');
    });
  });

  describe('account tooltip', () => {
    it('hides on Escape even while the pointer is still over it, then returns on the next hover', async () => {
      const fixture = await render();
      const identity = () => query(fixture, '.account__identity')!;

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();
      expect(identity().classList.contains('account__identity--dismissed')).toBe(true);

      identity().dispatchEvent(new MouseEvent('mouseleave'));
      await fixture.whenStable();
      expect(identity().classList.contains('account__identity--dismissed')).toBe(false);
    });
  });
});
