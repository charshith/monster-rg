import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { authGuard, guestGuard } from './core/auth/auth.guard';
import { AuthService } from './core/auth/auth.service';

/**
 * The guards have their own tests. These check the route table itself: that the guards are
 * actually attached, so the flight form can't be reached by typing its address.
 */
describe('routes', () => {
  let signedIn: boolean;
  let router: Router;

  async function goTo(url: string): Promise<string> {
    await router.navigateByUrl(url);
    return router.url;
  }

  beforeEach(() => {
    signedIn = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: { whenReady: () => Promise.resolve(), isSignedIn: () => signedIn } },
      ],
    });
    router = TestBed.inject(Router);
  });

  describe('the flight form', () => {
    it('is protected by the auth guard in the route table', () => {
      expect(routes.find((route) => route.path === 'flight-details')?.canActivate).toEqual([authGuard]);
    });

    it('cannot be reached while signed out', async () => {
      expect(await goTo('/flight-details')).toBe('/sign-in');
    });

    it('can be reached once signed in', async () => {
      signedIn = true;
      expect(await goTo('/flight-details')).toBe('/flight-details');
    });
  });

  describe('the sign-in page', () => {
    it('uses the guest guard, so signed-in guests skip it', () => {
      expect(routes.find((route) => route.path === 'sign-in')?.canActivate).toEqual([guestGuard]);
    });

    it('is shown to signed-out guests', async () => {
      expect(await goTo('/sign-in')).toBe('/sign-in');
    });

    it('sends signed-in guests straight to the form', async () => {
      signedIn = true;
      expect(await goTo('/sign-in')).toBe('/flight-details');
    });
  });

  describe('everything else', () => {
    it.each([
      ['the home page', '/'],
      ['an address that does not exist', '/nope/not-a-page'],
    ])('sends %s to the form when signed in', async (_name, url) => {
      signedIn = true;
      expect(await goTo(url)).toBe('/flight-details');
    });

    it.each([
      ['the home page', '/'],
      ['an address that does not exist', '/nope/not-a-page'],
    ])('sends %s to sign-in when signed out, instead of a blank or broken page', async (_name, url) => {
      expect(await goTo(url)).toBe('/sign-in');
    });

    it('has no other way into the form: every route either redirects or is guarded', () => {
      for (const route of routes) {
        const redirects = route.redirectTo !== undefined;
        expect(redirects || (route.canActivate?.length ?? 0) > 0, `route "${route.path}" is open to everyone`).toBe(true);
      }
    });
  });

  describe('page titles', () => {
    it.each([
      ['/sign-in', false, 'Sign in · Monster Reservations Group'],
      ['/flight-details', true, 'Your flight details · Monster Reservations Group'],
    ])('%s is titled for the browser tab and history', async (url, needsSignIn, title) => {
      signedIn = needsSignIn;
      await goTo(url);
      expect(document.title).toBe(title);
    });
  });
});
