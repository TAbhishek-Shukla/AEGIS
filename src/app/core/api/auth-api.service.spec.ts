import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG } from '../config/app-config';
import { AuthApiService } from './auth-api.service';

const CONFIG = {
  production: false,
  apiBaseUrl: 'http://localhost:8080',
  clientId: 'test-client',
  clientSecret: 'test-secret',
};

describe('AuthApiService', () => {
  let service: AuthApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: APP_CONFIG, useValue: CONFIG }],
    });
    service = TestBed.inject(AuthApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sends clientId/clientSecret from config plus the entered email/password on login', () => {
    service.login('user@example.com', 'password123').subscribe();

    const req = httpMock.expectOne('http://localhost:8080/api/v1/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      clientId: 'test-client',
      clientSecret: 'test-secret',
      email: 'user@example.com',
      password: 'password123',
    });
    req.flush({ access_token: 'a', token_type: 'Bearer', expires_in: 900, refresh_token: 'r' });
  });

  it('sends only refreshToken on refresh, matching the backend contract exactly', () => {
    service.refresh('refresh-abc').subscribe();

    const req = httpMock.expectOne('http://localhost:8080/api/v1/token/refresh');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-abc' });
    req.flush({ access_token: 'a', token_type: 'Bearer', expires_in: 900, refresh_token: 'r2' });
  });

  it('sends only refreshToken on logout and tolerates a 204 empty body', () => {
    service.logout('refresh-abc').subscribe();

    const req = httpMock.expectOne('http://localhost:8080/api/v1/logout');
    expect(req.request.body).toEqual({ refreshToken: 'refresh-abc' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });
});
