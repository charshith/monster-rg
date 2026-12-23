import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  {
    path: 'sign-in',
    title: 'Sign in · Monster Reservations Group',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/sign-in/sign-in').then((m) => m.SignIn),
  },
  {
    path: 'flight-details',
    title: 'Your flight details · Monster Reservations Group',
    canActivate: [authGuard],
    loadComponent: () => import('./features/flight-details/flight-details').then((m) => m.FlightDetails),
  },
  {
    path: 'my-pickups',
    title: 'My pickups · Monster Reservations Group',
    canActivate: [authGuard],
    loadComponent: () => import('./features/my-pickups/my-pickups').then((m) => m.MyPickups),
  },
  { path: '', pathMatch: 'full', redirectTo: 'flight-details' },
  { path: '**', redirectTo: 'flight-details' },
];
