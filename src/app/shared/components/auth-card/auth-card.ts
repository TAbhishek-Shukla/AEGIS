import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Shared centered-card shell for the login/register screens — the one
 * place their layout, brand mark, and responsive padding live, so both
 * pages stay visually consistent without duplicating layout CSS. */
@Component({
  selector: 'app-auth-card',
  templateUrl: './auth-card.html',
  styleUrl: './auth-card.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppAuthCard {
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
}
