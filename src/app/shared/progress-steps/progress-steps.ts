import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type JourneyStep = 1 | 2 | 3;

const STEP_LABELS = ['Sign in', 'Flight details', 'All set'] as const;

/** Shows the guest where they are in the three-step journey. */
@Component({
  selector: 'app-progress-steps',
  templateUrl: './progress-steps.html',
  styleUrl: './progress-steps.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProgressSteps {
  readonly current = input.required<JourneyStep>();

  protected readonly steps = STEP_LABELS.map((label, index) => ({ label, number: index + 1 }));

  /** Earlier steps are done. The last step also shows as done, because reaching it means finishing. */
  protected isDone(stepNumber: number): boolean {
    const current = this.current();
    return stepNumber < current || (stepNumber === current && current === STEP_LABELS.length);
  }
}
