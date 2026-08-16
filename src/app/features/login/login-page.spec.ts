import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  let authServiceStub: { login: ReturnType<typeof vi.fn> };
  let router: Router;

  beforeEach(async () => {
    authServiceStub = { login: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [provideRouter([]), { provide: AuthService, useValue: authServiceStub }],
    }).compileComponents();

    router = TestBed.inject(Router);
  });

  function create() {
    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    return fixture;
  }

  function setInput(fixture: ReturnType<typeof create>, id: string, value: string): void {
    const input: HTMLInputElement = fixture.nativeElement.querySelector(`#${id}`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  }

  function submit(fixture: ReturnType<typeof create>): void {
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
  }

  it('shows accessible required-field errors when submitted empty, and does not call the API', () => {
    const fixture = create();
    submit(fixture);

    const emailInput: HTMLInputElement = fixture.nativeElement.querySelector('#login-email');
    expect(emailInput.getAttribute('aria-invalid')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('Email is required.');
    expect(fixture.nativeElement.textContent).toContain('Password is required.');
    expect(authServiceStub.login).not.toHaveBeenCalled();
  });

  it('flags an invalid email format client-side', () => {
    const fixture = create();
    setInput(fixture, 'login-email', 'not-an-email');

    expect(fixture.nativeElement.textContent).toContain('Enter a valid email address.');
  });

  it('logs in with exactly the entered email/password and navigates to /session', () => {
    authServiceStub.login.mockReturnValue(
      of({ access_token: 'a', token_type: 'Bearer', expires_in: 900, refresh_token: 'r' }),
    );
    const navigateSpy = vi.spyOn(router, 'navigateByUrl');

    const fixture = create();
    setInput(fixture, 'login-email', 'user@example.com');
    setInput(fixture, 'login-password', 'password123');
    submit(fixture);

    expect(authServiceStub.login).toHaveBeenCalledWith('user@example.com', 'password123');
    expect(navigateSpy).toHaveBeenCalledWith('/session');
  });

  it('shows the backend generic message on invalid credentials without blaming a specific field', () => {
    authServiceStub.login.mockReturnValue(
      throwError(() => ({
        status: 401,
        error: {
          timestamp: new Date().toISOString(),
          status: 401,
          error: 'Unauthorized',
          message: 'Invalid email or password',
          path: '/api/v1/login',
          violations: [],
        },
      })),
    );

    const fixture = create();
    setInput(fixture, 'login-email', 'user@example.com');
    setInput(fixture, 'login-password', 'wrong-password');
    submit(fixture);

    expect(fixture.nativeElement.textContent).toContain('Invalid email or password');
  });

  it('shows a generic message on a network failure', () => {
    authServiceStub.login.mockReturnValue(throwError(() => ({ status: 0, error: null })));

    const fixture = create();
    setInput(fixture, 'login-email', 'user@example.com');
    setInput(fixture, 'login-password', 'password123');
    submit(fixture);

    expect(fixture.nativeElement.textContent).toContain("couldn't reach the server");
  });
});
