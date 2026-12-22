import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Blocks a route unless the guest is signed in. */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.whenReady();
  return auth.isSignedIn() || router.createUrlTree(['/sign-in']);
};

/** Keeps signed-in guests away from the sign-in page. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.whenReady();
  return !auth.isSignedIn() || router.createUrlTree(['/flight-details']);
};
