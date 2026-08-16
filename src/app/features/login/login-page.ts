import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { mapHttpError, violationFor } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';
import { AppAuthCard } from '../../shared/components/auth-card/auth-card';
import { AppButton } from '../../shared/components/button/button';
import { AppErrorSummary } from '../../shared/components/error-summary/error-summary';
import { AppFormField } from '../../shared/components/form-field/form-field';
import { fieldErrorMessage } from '../../shared/forms/field-error';

/**
 * Login intentionally never distinguishes "no such user" from "wrong
 * password" — sso-backend's LoginService returns one generic message per
 * failure category by design (enumeration resistance), and the UI must not
 * claim more specificity than that.
 */
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, AppAuthCard, AppButton, AppErrorSummary, AppFormField],
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly fieldErrorMessage = fieldErrorMessage;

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

    const { email, password } = this.form.getRawValue();

    this.authService.login(email, password).subscribe({
      next: () => {
        this.submitting.set(false);
        this.form.reset();
        void this.router.navigateByUrl('/session');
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

    const emailViolation = violationFor(mapped.error, 'email');
    const passwordViolation = violationFor(mapped.error, 'password');

    if (emailViolation) {
      this.email.setErrors({ server: emailViolation });
    }
    if (passwordViolation) {
      this.password.setErrors({ server: passwordViolation });
    }
    if (!emailViolation && !passwordViolation) {
      this.errorMessage.set(mapped.error.message);
    }
  }
}
