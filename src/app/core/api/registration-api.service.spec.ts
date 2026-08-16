import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APP_CONFIG } from '../config/app-config';
import { RegistrationApiService } from './registration-api.service';

const CONFIG = {
  production: false,
  apiBaseUrl: 'http://localhost:8080',
  clientId: 'test-client',
  clientSecret: 'test-secret',
};

describe('RegistrationApiService', () => {
  let service: RegistrationApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: APP_CONFIG, useValue: CONFIG }],
    });
    service = TestBed.inject(RegistrationApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('posts exactly email/password/name to /api/v1/registrations', () => {
    service.register('user@example.com', 'password123', 'Ada Lovelace').subscribe();

    const req = httpMock.expectOne('http://localhost:8080/api/v1/registrations');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'user@example.com', password: 'password123', name: 'Ada Lovelace' });
    req.flush({ message: 'If the provided details are valid, your registration has been received.' });
  });
});
