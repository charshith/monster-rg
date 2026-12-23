import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Already formatted for display. The pass only lays things out. */
export interface BoardingPassDetails {
  flightNumber: string;
  airline: string;
  arrivalDate: string;
  arrivalTime: string;
  guests: number;
  comments: string | null;
  sentDate: string;
  sentTime: string;
}

/** The confirmation summary, styled as a boarding pass with a tear-off stub. */
@Component({
  selector: 'app-boarding-pass',
  templateUrl: './boarding-pass.html',
  styleUrl: './boarding-pass.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BoardingPass {
  readonly details = input.required<BoardingPassDetails>();
  /** Plays the stamp animation. Only for the moment of sending, not on return visits. */
  readonly celebrate = input(false);
  /** Stamps "Pickup updated" instead of "Pickup requested". Only right after the guest changed a pickup. */
  readonly updated = input(false);
}
