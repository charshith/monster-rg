import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Announcer } from '../../core/a11y/announcer.service';
import { DISPLAY_LOCALE, PASS_DATE, SENT_DATE, SHORT_TIME } from '../../core/dates/display-format';
import { parseLocalDateTime } from '../../core/dates/local-dates';
import { Pickup, isPickupEditable } from '../../core/pickups/pickup.model';
import { PickupService } from '../../core/pickups/pickup.service';

/** One pickup, ready to show: nothing here needs formatting in the template. */
interface PickupRow {
  id: string;
  flightNumber: string;
  airline: string;
  arrivalDate: string;
  arrivalTime: string;
  guests: number;
  comments: string | null;
  /** "Sent Dec 20, 2026" or "Updated Dec 21, 2026". */
  sentLabel: string;
  /** False once the plane has landed. The details can no longer be changed. */
  editable: boolean;
}

@Component({
  selector: 'app-my-pickups',
  imports: [RouterLink],
  templateUrl: './my-pickups.html',
  styleUrl: './my-pickups.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyPickups {
  private readonly pickupService = inject(PickupService);
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly pickups = signal<Pickup[]>([]);
  /** The pickup the guest has asked to remove and not yet confirmed. */
  protected readonly confirmingId = signal<string | null>(null);
  protected readonly removingId = signal<string | null>(null);
  protected readonly removalFailed = signal(false);

  protected readonly rows = computed<PickupRow[]>(() => this.pickups().map(toRow));

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.status.set('loading');
    try {
      const pickups = await this.pickupService.list();
      if (this.destroyRef.destroyed) {
        return;
      }
      this.pickups.set(pickups);
      this.status.set('ready');
    } catch {
      if (!this.destroyRef.destroyed) {
        this.status.set('error');
      }
    }
  }

  protected askToRemove(id: string): void {
    this.removalFailed.set(false);
    this.confirmingId.set(id);
  }

  protected keep(): void {
    this.confirmingId.set(null);
  }

  /**
   * Takes the pickup off the guest's list. The resort already has the details, so this does not cancel anything,
   * and the page says so before the guest confirms.
   */
  protected async remove(row: PickupRow): Promise<void> {
    this.removingId.set(row.id);
    this.removalFailed.set(false);
    try {
      await this.pickupService.remove(row.id);
      if (this.destroyRef.destroyed) {
        return;
      }
      this.pickups.update((all) => all.filter((pickup) => pickup.id !== row.id));
      this.confirmingId.set(null);
      this.announcer.announce(`${row.flightNumber} removed from your list.`, 0);
      // The button that was pressed is gone, so keep focus on the page instead of dropping it to the top.
      afterNextRender(() => this.heading()?.nativeElement.focus(), { injector: this.injector });
    } catch {
      if (!this.destroyRef.destroyed) {
        this.removalFailed.set(true);
      }
    } finally {
      if (!this.destroyRef.destroyed) {
        this.removingId.set(null);
      }
    }
  }
}

function toRow(pickup: Pickup): PickupRow {
  const { payload } = pickup;
  const arrival = parseLocalDateTime(payload.arrivalDate, payload.arrivalTime);
  const wasChanged = pickup.updatedAt !== pickup.createdAt;
  const when = new Date(pickup.updatedAt).toLocaleDateString(DISPLAY_LOCALE, SENT_DATE);

  return {
    id: pickup.id,
    flightNumber: payload.flightNumber,
    airline: payload.airline,
    arrivalDate: arrival ? arrival.toLocaleDateString(DISPLAY_LOCALE, PASS_DATE) : payload.arrivalDate,
    arrivalTime: arrival ? arrival.toLocaleTimeString(DISPLAY_LOCALE, SHORT_TIME) : payload.arrivalTime,
    guests: payload.numOfGuests,
    comments: payload.comments ?? null,
    sentLabel: `${wasChanged ? 'Updated' : 'Sent'} ${when}`,
    editable: isPickupEditable(pickup),
  };
}
