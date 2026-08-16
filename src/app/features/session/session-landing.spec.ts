import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { AegisJwtClaims } from '../../core/auth/jwt-claims';
import { SessionLanding } from './session-landing';

describe('SessionLanding', () => {
  const claims: AegisJwtClaims = {
    sub: 'user-1',
    iss: 'sso-backend',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 900,
    client_id: 'aegis-web',
    roles: ['USER'],
  };

  let authServiceStub: { claims: () => AegisJwtClaims | null; logout: ReturnType<typeof vi.fn> };
  let router: Router;

  beforeEach(async () => {
    authServiceStub = {
      claims: () => claims,
      logout: vi.fn(() => new Observable<void>((subscriber) => subscriber.complete())),
    };

    await TestBed.configureTestingModule({
      imports: [SessionLanding],
      providers: [provideRouter([]), { provide: AuthService, useValue: authServiceStub }],
    }).compileComponents();

    router = TestBed.inject(Router);
  });

  it('displays claims decoded from the current access token only — no /me call', () => {
    const fixture = TestBed.createComponent(SessionLanding);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('user-1');
    expect(fixture.nativeElement.textContent).toContain('aegis-web');
    expect(fixture.nativeElement.textContent).toContain('USER');
  });

  it('logs out and navigates to /login', () => {
    const navigateSpy = vi.spyOn(router, 'navigateByUrl');
    const fixture = TestBed.createComponent(SessionLanding);
    fixture.detectChanges();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    button.click();

    expect(authServiceStub.logout).toHaveBeenCalled();
    expect(navigateSpy).toHaveBeenCalledWith('/login');
  });
});
