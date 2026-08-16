import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { guestGuard } from './core/auth/guest.guard';

/**
 * '/' and any unknown path redirect to /login, which then lets guestGuard
 * bounce an already-authenticated visitor on to /session — reusing the
 * guards rather than a separate conditional-redirect route.
 */
export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/login/login-page').then((m) => m.LoginPage),
    canActivate: [guestGuard],
  },
  {
    path: 'register',
    loadComponent: () => import('./features/register/register-page').then((m) => m.RegisterPage),
    canActivate: [guestGuard],
  },
  {
    path: 'session',
    loadComponent: () => import('./features/session/session-landing').then((m) => m.SessionLanding),
    canActivate: [authGuard],
  },
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: '**', redirectTo: 'login' },
];
