import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Renders a single top-level error/status message (backend ApiError
 * message, or a generic network-failure message) as an accessible,
 * live-announced alert. Never renders via innerHTML. */
@Component({
  selector: 'app-error-summary',
  templateUrl: './error-summary.html',
  styleUrl: './error-summary.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppErrorSummary {
  readonly message = input<string | null>(null);
}
