import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { mapHttpError, violationFor } from '../../core/api/api-error';
import { RegistrationApiService } from '../../core/api/registration-api.service';
import { AppAuthCard } from '../../shared/components/auth-card/auth-card';
import { AppButton } from '../../shared/components/button/button';
import { AppErrorSummary } from '../../shared/components/error-summary/error-summary';
import { AppFormField } from '../../shared/components/form-field/form-field';
import { fieldErrorMessage } from '../../shared/forms/field-error';

/**
 * sso-backend returns the identical 202 message whether the email was new
 * or already registered (enumeration resistance, requirements.md §3) — the
 * success state below must never imply "account created" specifically, and
 * there must be no "email already taken" branch, because the backend will
 * never send one.
 */
@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink, AppAuthCard, AppButton, AppErrorSummary, AppFormField],
  templateUrl: './register-page.html',
  styleUrl: './register-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterPage {
  private readonly fb = inject(FormBuilder);
  private readonly registrationApi = inject(RegistrationApiService);

  protected readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected readonly submitting = signal(false);
  protected readonly submitted = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrorMessage = fieldErrorMessage;

  protected get name() {
    return this.form.controls.name;
  }

  protected get email() {
    return this.form.controls.email;
  }

  protected get password() {
    return this.form.controls.password;
  }

  protected onSubmit(): void {
    if (this.form.invalid || this.submitting()) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);

    const { name, email, password } = this.form.getRawValue();

    this.registrationApi.register(email, password, name).subscribe({
      next: () => {
        this.submitting.set(false);
        this.submitted.set(true);
        this.form.reset();
      },
      error: (err: unknown) => {
        this.submitting.set(false);
        this.form.controls.password.reset();
        this.applyError(err);
      },
    });
  }

  private applyError(err: unknown): void {
    const mapped = mapHttpError(err);
    if (mapped.kind === 'network') {
      this.errorMessage.set(mapped.message);
      return;
    }

    const nameViolation = violationFor(mapped.error, 'name');
    const emailViolation = violationFor(mapped.error, 'email');
    const passwordViolation = violationFor(mapped.error, 'password');

    if (nameViolation) {
      this.name.setErrors({ server: nameViolation });
    }
    if (emailViolation) {
      this.email.setErrors({ server: emailViolation });
    }
    if (passwordViolation) {
      this.password.setErrors({ server: passwordViolation });
    }
    if (!nameViolation && !emailViolation && !passwordViolation) {
      this.errorMessage.set(mapped.error.message);
    }
  }
}
