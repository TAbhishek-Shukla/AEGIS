import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * UX/navigation convenience only — sso-backend's SecurityConfig currently
 * has `anyRequest().permitAll()` at the URL level, so there is no
 * backend-enforced protected resource behind this guard yet. It exists to
 * keep an unauthenticated user out of the session view in the UI; it is
 * NOT a security boundary, and must never be treated as one.
 */
export const authGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (authService.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};
