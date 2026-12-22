import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type ConfirmationIcon = 'check' | 'sparkle';

/**
 * A short line under a field that reflects an answer back in plain words ("Tuesday, December 22"),
 * so a slip like AM/PM or day/month gets noticed before sending. The icon is decorative.
 */
@Component({
  selector: 'app-field-confirmation',
  templateUrl: './field-confirmation.html',
  styleUrl: './field-confirmation.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldConfirmation {
  /** Check for "we read this correctly", sparkle for "we filled this in for you". */
  readonly icon = input<ConfirmationIcon>('check');
}
