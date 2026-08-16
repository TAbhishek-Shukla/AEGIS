import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AppButton } from '../../shared/components/button/button';
import { AppClaimsCard } from '../../shared/components/claims-card/claims-card';

/**
 * Placeholder post-login landing area. sso-backend has no GET /api/v1/me,
 * so only what the access token's claims carry is shown — see
 * AppClaimsCard for the "not independently verified by Angular" caveat.
 */
@Component({
  selector: 'app-session-landing',
  imports: [AppButton, AppClaimsCard],
  templateUrl: './session-landing.html',
  styleUrl: './session-landing.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SessionLanding {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly claims = this.authService.claims;
  protected readonly loggingOut = signal(false);

  protected onLogout(): void {
    if (this.loggingOut()) {
      return;
    }
    this.loggingOut.set(true);
    this.authService.logout().subscribe({
      error: () => this.finishLogout(),
      complete: () => this.finishLogout(),
    });
  }

  private finishLogout(): void {
    this.loggingOut.set(false);
    void this.router.navigateByUrl('/login');
  }
}
