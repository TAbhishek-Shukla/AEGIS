import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AegisJwtClaims } from '../../../core/auth/jwt-claims';

/**
 * Displays claims decoded (not verified) from the current access token.
 * sso-backend has no GET /api/v1/me, so this is the only "who am I" view
 * available — it must never be presented as independently verified by
 * Angular; the backend is the sole authority on whether the token is real.
 */
@Component({
  selector: 'app-claims-card',
  templateUrl: './claims-card.html',
  styleUrl: './claims-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppClaimsCard {
  readonly claims = input<AegisJwtClaims | null>(null);

  protected expiresAtLabel(claims: AegisJwtClaims): string {
    return new Date(claims.exp * 1000).toLocaleString();
  }
}
