import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG } from '../config/app-config';
import { TokenResponse } from '../api/models';
import { AuthService } from './auth.service';

const CONFIG = {
  production: false,
  apiBaseUrl: 'http://localhost:8080',
  clientId: 'test-client',
  clientSecret: 'test-secret',
};

function encodeSegment(obj: unknown): string {
  return btoa(JSON.stringify(obj))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeToken(sub: string): string {
  const payload = {
    sub,
    iss: 'sso-backend',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 900,
    client_id: 'test-client',
    roles: ['USER'],
  };
  return `${encodeSegment({ alg: 'RS256', typ: 'JWT' })}.${encodeSegment(payload)}.signature`;
}

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: APP_CONFIG, useValue: CONFIG }],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function loginSuccessfully(): void {
    service.login('user@example.com', 'password123').subscribe();
    const req = httpMock.expectOne('http://localhost:8080/api/v1/login');
    req.flush({
      access_token: makeToken('user-1'),
      token_type: 'Bearer',
      expires_in: 900,
      refresh_token: 'refresh-abc',
    });
  }

  it('stores tokens only in memory on successful login', () => {
    let result: TokenResponse | undefined;
    service.login('user@example.com', 'password123').subscribe((r) => (result = r));

    const req = httpMock.expectOne('http://localhost:8080/api/v1/login');
    const token = makeToken('user-1');
    req.flush({ access_token: token, token_type: 'Bearer', expires_in: 900, refresh_token: 'refresh-abc' });

    expect(result?.access_token).toBe(token);
    expect(service.isAuthenticated()).toBe(true);
    expect(service.accessToken()).toBe(token);
    expect(service.claims()?.sub).toBe('user-1');
  });

  it('propagates an error and stays unauthenticated on invalid credentials', () => {
    let errored = false;
    service.login('user@example.com', 'wrong').subscribe({ error: () => (errored = true) });

    const req = httpMock.expectOne('http://localhost:8080/api/v1/login');
    req.flush(
      {
        timestamp: new Date().toISOString(),
        status: 401,
        error: 'Unauthorized',
        message: 'Invalid email or password',
        path: '/api/v1/login',
        violations: [],
      },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(errored).toBe(true);
    expect(service.isAuthenticated()).toBe(false);
  });

  it('clears state and calls the backend on logout, even before the response arrives', () => {
    loginSuccessfully();

    let completed = false;
    service.logout().subscribe({ complete: () => (completed = true) });

    // State is cleared synchronously — logout does not wait on the network
    // to end the local session.
    expect(service.isAuthenticated()).toBe(false);

    const req = httpMock.expectOne('http://localhost:8080/api/v1/logout');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-abc' });
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(completed).toBe(true);
  });

  it('updates tokens on successful refresh', () => {
    loginSuccessfully();

    let result: TokenResponse | undefined;
    service.refreshAccessToken().subscribe((r) => (result = r));

    const req = httpMock.expectOne('http://localhost:8080/api/v1/token/refresh');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-abc' });

    const newToken = makeToken('user-1');
    req.flush({ access_token: newToken, token_type: 'Bearer', expires_in: 900, refresh_token: 'refresh-def' });

    expect(result?.access_token).toBe(newToken);
    expect(service.accessToken()).toBe(newToken);
  });

  it('clears the session when refresh fails', () => {
    loginSuccessfully();

    let errored = false;
    service.refreshAccessToken().subscribe({ error: () => (errored = true) });

    const req = httpMock.expectOne('http://localhost:8080/api/v1/token/refresh');
    req.flush(
      {
        timestamp: new Date().toISOString(),
        status: 401,
        error: 'Unauthorized',
        message: 'Invalid refresh token',
        path: '/api/v1/token/refresh',
        violations: [],
      },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(errored).toBe(true);
    expect(service.isAuthenticated()).toBe(false);
  });

  it('coordinates concurrent refresh calls into exactly one HTTP request (single-flight)', () => {
    loginSuccessfully();

    const results: TokenResponse[] = [];
    service.refreshAccessToken().subscribe((r) => results.push(r));
    service.refreshAccessToken().subscribe((r) => results.push(r));
    service.refreshAccessToken().subscribe((r) => results.push(r));

    const requests = httpMock.match('http://localhost:8080/api/v1/token/refresh');
    expect(requests.length).toBe(1);

    const newToken = makeToken('user-1');
    requests[0].flush({ access_token: newToken, token_type: 'Bearer', expires_in: 900, refresh_token: 'refresh-def' });

    expect(results.length).toBe(3);
    expect(results.every((r) => r.access_token === newToken)).toBe(true);
  });

  it('fails immediately without an HTTP call when there is no refresh token', () => {
    let errored = false;
    service.refreshAccessToken().subscribe({ error: () => (errored = true) });

    httpMock.expectNone('http://localhost:8080/api/v1/token/refresh');
    expect(errored).toBe(true);
  });
});
