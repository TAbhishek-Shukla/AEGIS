import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Visual layout only — label above, projected input, hint/error below.
 * Does not wrap or clone the projected control, so the page template
 * remains responsible for binding [id], [attr.aria-invalid] and
 * [attr.aria-describedby] on its own <input> to match inputId()/errorId().
 * That keeps Reactive Forms bindings on the real control explicit and
 * testable rather than implicit "magic" through content projection.
 */
@Component({
  selector: 'app-form-field',
  templateUrl: './form-field.html',
  styleUrl: './form-field.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppFormField {
  readonly label = input.required<string>();
  readonly inputId = input.required<string>();
  readonly errorMessage = input<string | null>(null);
  readonly hint = input<string | null>(null);
}
