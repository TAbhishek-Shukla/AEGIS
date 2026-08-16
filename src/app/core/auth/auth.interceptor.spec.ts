import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { APP_CONFIG } from '../config/app-config';
import { authInterceptor } from './auth.interceptor';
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

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let authService: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: APP_CONFIG, useValue: CONFIG },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    authService = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => httpMock.verify());

  function seedSession(): void {
    authService.login('user@example.com', 'password123').subscribe();
    const req = httpMock.expectOne('http://localhost:8080/api/v1/login');
    req.flush({
      access_token: makeToken('user-1'),
      token_type: 'Bearer',
      expires_in: 900,
      refresh_token: 'refresh-abc',
    });
  }

  it('attaches the bearer token to an authenticated API request', () => {
    seedSession();
    const token = authService.accessToken();

    http.get('http://localhost:8080/api/v1/protected-example').subscribe();
    const req = httpMock.expectOne('http://localhost:8080/api/v1/protected-example');

    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    req.flush({});
  });

  it('does not attach the bearer token to login or registrations', () => {
    http.post('http://localhost:8080/api/v1/login', {}).subscribe();
    const loginReq = httpMock.expectOne('http://localhost:8080/api/v1/login');
    expect(loginReq.request.headers.has('Authorization')).toBe(false);
    loginReq.flush({});

    http.post('http://localhost:8080/api/v1/registrations', {}).subscribe();
    const registerReq = httpMock.expectOne('http://localhost:8080/api/v1/registrations');
    expect(registerReq.request.headers.has('Authorization')).toBe(false);
    registerReq.flush({});
  });

  it('does not attach the bearer token to token refresh or logout', () => {
    seedSession();

    http.post('http://localhost:8080/api/v1/token/refresh', {}).subscribe();
    const refreshReq = httpMock.expectOne('http://localhost:8080/api/v1/token/refresh');
    expect(refreshReq.request.headers.has('Authorization')).toBe(false);
    refreshReq.flush({});

    http.post('http://localhost:8080/api/v1/logout', {}).subscribe();
    const logoutReq = httpMock.expectOne('http://localhost:8080/api/v1/logout');
    expect(logoutReq.request.headers.has('Authorization')).toBe(false);
    logoutReq.flush({});
  });

  it('does not touch requests to a different origin', () => {
    seedSession();

    http.get('https://third-party.example.com/data').subscribe();
    const req = httpMock.expectOne('https://third-party.example.com/data');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('refreshes once and retries the original request on a 401', () => {
    seedSession();

    let result: unknown;
    http.get('http://localhost:8080/api/v1/protected-example').subscribe((r) => (result = r));

    const firstAttempt = httpMock.expectOne('http://localhost:8080/api/v1/protected-example');
    firstAttempt.flush({ message: 'Authentication required' }, { status: 401, statusText: 'Unauthorized' });

    const refreshReq = httpMock.expectOne('http://localhost:8080/api/v1/token/refresh');
    const newToken = makeToken('user-1');
    refreshReq.flush({ access_token: newToken, token_type: 'Bearer', expires_in: 900, refresh_token: 'refresh-def' });

    const retry = httpMock.expectOne('http://localhost:8080/api/v1/protected-example');
    expect(retry.request.headers.get('Authorization')).toBe(`Bearer ${newToken}`);
    retry.flush({ ok: true });

    expect(result).toEqual({ ok: true });
  });

  it('redirects to /login and does not retry again when refresh itself fails (no infinite loop)', () => {
    seedSession();
    const navigateSpy = vi.spyOn(router, 'navigateByUrl');

    let errored = false;
    http.get('http://localhost:8080/api/v1/protected-example').subscribe({ error: () => (errored = true) });

    const firstAttempt = httpMock.expectOne('http://localhost:8080/api/v1/protected-example');
    firstAttempt.flush({ message: 'Authentication required' }, { status: 401, statusText: 'Unauthorized' });

    const refreshReq = httpMock.expectOne('http://localhost:8080/api/v1/token/refresh');
    refreshReq.flush({ message: 'Invalid refresh token' }, { status: 401, statusText: 'Unauthorized' });

    expect(errored).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith('/login');
    httpMock.expectNone('http://localhost:8080/api/v1/protected-example');
    httpMock.expectNone('http://localhost:8080/api/v1/token/refresh');
  });

  it('coordinates two concurrent 401s into a single refresh call and retries both', () => {
    seedSession();

    const results: unknown[] = [];
    http.get('http://localhost:8080/api/v1/one').subscribe((r) => results.push(r));
    http.get('http://localhost:8080/api/v1/two').subscribe((r) => results.push(r));

    httpMock.expectOne('http://localhost:8080/api/v1/one').flush({}, { status: 401, statusText: 'Unauthorized' });
    httpMock.expectOne('http://localhost:8080/api/v1/two').flush({}, { status: 401, statusText: 'Unauthorized' });

    const refreshRequests = httpMock.match('http://localhost:8080/api/v1/token/refresh');
    expect(refreshRequests.length).toBe(1);

    const newToken = makeToken('user-1');
    refreshRequests[0].flush({
      access_token: newToken,
      token_type: 'Bearer',
      expires_in: 900,
      refresh_token: 'refresh-def',
    });

    httpMock.expectOne('http://localhost:8080/api/v1/one').flush({ done: 1 });
    httpMock.expectOne('http://localhost:8080/api/v1/two').flush({ done: 2 });

    expect(results.length).toBe(2);
  });
});

describe('authInterceptor with a relative apiBaseUrl (dev-server proxy mode)', () => {
  const PROXY_CONFIG = { ...CONFIG, apiBaseUrl: '' };

  let http: HttpClient;
  let httpMock: HttpTestingController;
  let authService: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: APP_CONFIG, useValue: PROXY_CONFIG },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    authService = TestBed.inject(AuthService);
  });

  afterEach(() => httpMock.verify());

  function seedSession(): void {
    authService.login('user@example.com', 'password123').subscribe();
    const req = httpMock.expectOne('/api/v1/login');
    req.flush({
      access_token: makeToken('user-1'),
      token_type: 'Bearer',
      expires_in: 900,
      refresh_token: 'refresh-abc',
    });
  }

  it('attaches the bearer token to a relative same-origin request', () => {
    seedSession();
    const token = authService.accessToken();

    http.get('/api/v1/protected-example').subscribe();
    const req = httpMock.expectOne('/api/v1/protected-example');

    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${token}`);
    req.flush({});
  });

  it('still never attaches the bearer token to an absolute third-party URL', () => {
    seedSession();

    http.get('https://third-party.example.com/data').subscribe();
    const req = httpMock.expectOne('https://third-party.example.com/data');

    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });
});
