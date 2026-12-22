import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, CanActivateFn, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { authGuard, guestGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('route guards', () => {
  let signedIn: boolean;
  let whenReady: ReturnType<typeof vi.fn>;
  let router: Router;

  const run = (guard: CanActivateFn) =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    ) as Promise<boolean | UrlTree>;

  beforeEach(() => {
    signedIn = false;
    whenReady = vi.fn().mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { whenReady, isSignedIn: () => signedIn } },
      ],
    });
    router = TestBed.inject(Router);
  });

  describe('authGuard', () => {
    it('lets a signed-in guest reach the form', async () => {
      signedIn = true;
      expect(await run(authGuard)).toBe(true);
    });

    it('sends a signed-out guest to sign-in', async () => {
      const result = await run(authGuard);
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/sign-in');
    });

    it('waits for the saved session to be restored before deciding', async () => {
      let resolveReady!: () => void;
      whenReady.mockReturnValue(new Promise<void>((resolve) => (resolveReady = resolve)));
      signedIn = true;

      let settled = false;
      const pending = run(authGuard).then((result) => ((settled = true), result));
      await Promise.resolve();
      expect(settled).toBe(false);

      resolveReady();
      expect(await pending).toBe(true);
    });
  });

  describe('guestGuard', () => {
    it('lets a signed-out guest see the sign-in page', async () => {
      expect(await run(guestGuard)).toBe(true);
    });

    it('sends a signed-in guest straight to the form', async () => {
      signedIn = true;
      const result = await run(guestGuard);
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/flight-details');
    });
  });
});
