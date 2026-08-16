import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, shareReplay, tap, throwError } from 'rxjs';
import { AuthApiService } from '../api/auth-api.service';
import { TokenResponse } from '../api/models';
import { AegisJwtClaims, decodeJwtClaims } from './jwt-claims';

/**
 * Centralized authentication state and token lifecycle. Page components and
 * guards read this service — none of them call AuthApiService or reason
 * about tokens directly.
 *
 * Tokens live in memory only (signals), by deliberate decision: sso-backend
 * returns the refresh token as a plain JSON field with no cookie mechanism,
 * so localStorage/sessionStorage would be the only persistent option and
 * both are fully readable by any script on the page. The consequence is
 * accepted: a full page reload or closed tab always ends the session.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly authApi = inject(AuthApiService);

  private readonly accessTokenSignal = signal<string | null>(null);
  private readonly refreshTokenSignal = signal<string | null>(null);
  private readonly claimsSignal = signal<AegisJwtClaims | null>(null);

  readonly accessToken = this.accessTokenSignal.asReadonly();
  readonly claims = this.claimsSignal.asReadonly();
  readonly isAuthenticated = computed(() => this.accessTokenSignal() !== null);

  /** The single in-flight /token/refresh call, if any. Concurrent callers
   * (e.g. several requests failing with 401 at once) share this exact
   * Observable instead of each firing their own refresh — required because
   * sso-backend rotates the refresh token on every use and treats a second
   * concurrent use of the same token as replay, revoking the whole token
   * family. */
  private refreshInFlight$: Observable<TokenResponse> | null = null;

  login(email: string, password: string): Observable<TokenResponse> {
    return this.authApi.login(email, password).pipe(tap((tokens) => this.applyTokens(tokens)));
  }

  refreshAccessToken(): Observable<TokenResponse> {
    if (this.refreshInFlight$) {
      return this.refreshInFlight$;
    }

    const currentRefreshToken = this.refreshTokenSignal();
    if (!currentRefreshToken) {
      this.clearSession();
      return throwError(() => new Error('No refresh token available'));
    }

    this.refreshInFlight$ = this.authApi.refresh(currentRefreshToken).pipe(
      tap((tokens) => this.applyTokens(tokens)),
      catchError((error: unknown) => {
        this.clearSession();
        return throwError(() => error);
      }),
      finalize(() => {
        this.refreshInFlight$ = null;
      }),
      shareReplay(1),
    );

    return this.refreshInFlight$;
  }

  /** Best-effort backend logout, then unconditional local cleanup — mirrors
   * the backend's own logout contract (204 whether or not the token was
   * still valid), so a failed logout call never leaves stale tokens behind
   * client-side. */
  logout(): Observable<void> {
    const currentRefreshToken = this.refreshTokenSignal();
    this.clearSession();

    if (!currentRefreshToken) {
      return new Observable<void>((subscriber) => {
        subscriber.next();
        subscriber.complete();
      });
    }

    return this.authApi.logout(currentRefreshToken).pipe(catchError(() => throwError(() => null)));
  }

  clearSession(): void {
    this.accessTokenSignal.set(null);
    this.refreshTokenSignal.set(null);
    this.claimsSignal.set(null);
  }

  private applyTokens(tokens: TokenResponse): void {
    this.accessTokenSignal.set(tokens.access_token);
    this.refreshTokenSignal.set(tokens.refresh_token);
    this.claimsSignal.set(decodeJwtClaims(tokens.access_token));
  }
}
