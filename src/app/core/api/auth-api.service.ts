import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { LoginRequest, LogoutRequest, RefreshTokenRequest, TokenResponse } from './models';

/**
 * Direct 1:1 wrapper over sso-backend's login/refresh/logout endpoints.
 * Page components must never call HttpClient directly — this is the only
 * place that knows the real endpoint paths and request shapes.
 */
@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  /** POST /api/v1/login — clientId/clientSecret come from build config, not
   * the login form (see AegisEnvironment). */
  login(email: string, password: string): Observable<TokenResponse> {
    const body: LoginRequest = {
      clientId: this.config.clientId,
      clientSecret: this.config.clientSecret,
      email,
      password,
    };
    return this.http.post<TokenResponse>(`${this.config.apiBaseUrl}/api/v1/login`, body);
  }

  /** POST /api/v1/token/refresh — no Authorization header required; the
   * refresh token in the body is the credential. */
  refresh(refreshToken: string): Observable<TokenResponse> {
    const body: RefreshTokenRequest = { refreshToken };
    return this.http.post<TokenResponse>(`${this.config.apiBaseUrl}/api/v1/token/refresh`, body);
  }

  /** POST /api/v1/logout — backend always responds 204, valid token or not. */
  logout(refreshToken: string): Observable<void> {
    const body: LogoutRequest = { refreshToken };
    return this.http.post<void>(`${this.config.apiBaseUrl}/api/v1/logout`, body);
  }
}
