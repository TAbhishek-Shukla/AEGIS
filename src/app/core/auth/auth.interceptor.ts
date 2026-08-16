import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { AuthService } from './auth.service';

/**
 * sso-backend endpoints that authenticate via something other than a
 * bearer access token (no auth at all, or the refresh token in the body) —
 * the access token must never be attached to these.
 */
const UNAUTHENTICATED_PATHS = [
  '/api/v1/login',
  '/api/v1/registrations',
  '/api/v1/token/refresh',
  '/api/v1/logout',
  '/api/v1/ping',
];

function attachBearer(req: HttpRequest<unknown>, accessToken: string | null): HttpRequest<unknown> {
  if (!accessToken) {
    return req;
  }
  return req.clone({ setHeaders: { Authorization: `Bearer ${accessToken}` } });
}

/** True if `url` targets the configured API. When apiBaseUrl is a real
 * origin, this is a simple prefix check. When apiBaseUrl is empty (dev-mode
 * proxy setups — see environment.development.ts), an empty prefix would
 * trivially match every URL via startsWith(''), so that case instead
 * requires the request to be relative (no scheme, no leading `//`) — i.e.
 * genuinely same-origin — so the bearer token still never reaches a
 * third-party absolute URL. */
function isApiRequest(url: string, apiBaseUrl: string): boolean {
  if (apiBaseUrl) {
    return url.startsWith(apiBaseUrl);
  }
  return !/^([a-z][a-z0-9+.-]*:)?\/\//i.test(url);
}

/**
 * Functional interceptor: attaches the bearer access token to authenticated
 * calls against the configured API origin only (never to any other origin),
 * and on a 401 performs exactly one refresh-and-replay via
 * AuthService.refreshAccessToken() (which itself coordinates concurrent
 * callers into a single /token/refresh call — see auth.service.ts). A 401
 * on the *retried* request is not retried again: it is passed straight
 * through to the caller, which is what prevents an infinite loop.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const config = inject(APP_CONFIG);
  const router = inject(Router);

  if (!isApiRequest(req.url, config.apiBaseUrl)) {
    return next(req);
  }

  const path = req.url.slice(config.apiBaseUrl.length);
  if (UNAUTHENTICATED_PATHS.some((unauthenticated) => path.startsWith(unauthenticated))) {
    return next(req);
  }

  const authorizedReq = attachBearer(req, authService.accessToken());

  return next(authorizedReq).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        return throwError(() => error);
      }

      return authService.refreshAccessToken().pipe(
        switchMap((tokens) => next(attachBearer(req, tokens.access_token))),
        catchError((refreshError: unknown) => {
          router.navigateByUrl('/login');
          return throwError(() => refreshError);
        }),
      );
    }),
  );
};
