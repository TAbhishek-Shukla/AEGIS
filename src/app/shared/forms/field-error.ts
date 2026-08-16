import { AbstractControl } from '@angular/forms';

/**
 * Single place that turns a Reactive Forms control's validation state into
 * user-facing text — used by every auth form so client-side messages stay
 * consistent, and so a server-side violation (set via
 * control.setErrors({ server: message })) is displayed the same way as a
 * client-side one. Returns null while the control hasn't been
 * touched/dirtied yet, so errors don't appear before the user has
 * interacted with the field.
 */
export function fieldErrorMessage(control: AbstractControl, fieldLabel: string): string | null {
  if (!control || (!control.touched && !control.dirty)) {
    return null;
  }
  if (control.hasError('server')) {
    return control.getError('server') as string;
  }
  if (control.hasError('required')) {
    return `${fieldLabel} is required.`;
  }
  if (control.hasError('email')) {
    return 'Enter a valid email address.';
  }
  if (control.hasError('minlength')) {
    const requiredLength = control.getError('minlength').requiredLength as number;
    return `${fieldLabel} must be at least ${requiredLength} characters.`;
  }
  return null;
}
