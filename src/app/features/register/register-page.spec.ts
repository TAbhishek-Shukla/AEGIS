import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { RegistrationApiService } from '../../core/api/registration-api.service';
import { RegisterPage } from './register-page';

describe('RegisterPage', () => {
  let registrationApiStub: { register: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    registrationApiStub = { register: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [provideRouter([]), { provide: RegistrationApiService, useValue: registrationApiStub }],
    }).compileComponents();
  });

  function create() {
    const fixture = TestBed.createComponent(RegisterPage);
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

  it('shows required errors for all three fields when submitted empty', () => {
    const fixture = create();
    submit(fixture);

    expect(fixture.nativeElement.textContent).toContain('Name is required.');
    expect(fixture.nativeElement.textContent).toContain('Email is required.');
    expect(fixture.nativeElement.textContent).toContain('Password is required.');
  });

  it('enforces the 8-character password minimum client-side, mirroring the backend constraint', () => {
    const fixture = create();
    setInput(fixture, 'register-password', 'short');

    expect(fixture.nativeElement.textContent).toContain('Password must be at least 8 characters.');
  });

  it('submits name/email/password and shows the generic accepted message on success', () => {
    registrationApiStub.register.mockReturnValue(
      of({ message: 'If the provided details are valid, your registration has been received.' }),
    );

    const fixture = create();
    setInput(fixture, 'register-name', 'Ada Lovelace');
    setInput(fixture, 'register-email', 'ada@example.com');
    setInput(fixture, 'register-password', 'password123');
    submit(fixture);

    expect(registrationApiStub.register).toHaveBeenCalledWith('ada@example.com', 'password123', 'Ada Lovelace');
    expect(fixture.nativeElement.textContent).toContain('registration has been received');
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });

  it('maps a backend field violation onto the matching form field', () => {
    registrationApiStub.register.mockReturnValue(
      throwError(() => ({
        status: 400,
        error: {
          timestamp: new Date().toISOString(),
          status: 400,
          error: 'Bad Request',
          message: 'Validation failed',
          path: '/api/v1/registrations',
          violations: [{ field: 'email', message: 'must be a well-formed email address' }],
        },
      })),
    );

    const fixture = create();
    setInput(fixture, 'register-name', 'Ada Lovelace');
    setInput(fixture, 'register-email', 'ada@example.com');
    setInput(fixture, 'register-password', 'password123');
    submit(fixture);

    expect(fixture.nativeElement.textContent).toContain('must be a well-formed email address');
  });
});
