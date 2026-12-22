import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Airline, AirlineDirectory } from '../../../core/airlines/airline-directory.service';

/**
 * Text input with airline suggestions, following the WAI-ARIA combobox pattern
 * (list autocomplete, manual selection). Suggestions only help: any typed name is accepted.
 *
 * The parent owns the label, hint and error text, so it passes the control and ARIA wiring in.
 */
@Component({
  selector: 'app-airline-picker',
  imports: [ReactiveFormsModule],
  templateUrl: './airline-picker.html',
  styleUrl: './airline-picker.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AirlinePicker {
  private readonly directory = inject(AirlineDirectory);

  readonly control = input.required<FormControl<string>>();
  readonly inputId = input.required<string>();
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);
  /** Tells screen readers the field is required. The parent decides, since it owns the form rules. */
  readonly required = input(false);

  /** What the guest has typed. Only updated by typing, so programmatic changes never open the list. */
  private readonly query = signal('');
  protected readonly isOpen = signal(false);
  protected readonly activeIndex = signal(-1);

  protected readonly suggestions = computed(() => this.directory.search(this.query()));
  protected readonly listboxId = computed(() => `${this.inputId()}-listbox`);
  protected readonly activeOptionId = computed(() =>
    this.isOpen() && this.activeIndex() >= 0 ? this.optionId(this.activeIndex()) : null,
  );
  protected readonly showNoMatches = computed(
    () => this.isOpen() && this.suggestions().length === 0 && this.query().trim().length >= 2,
  );

  protected readonly statusMessage = computed(() => {
    if (!this.isOpen()) {
      return '';
    }
    const count = this.suggestions().length;
    if (count > 0) {
      return `${count} ${count === 1 ? 'suggestion' : 'suggestions'}. Use the up and down arrows to choose.`;
    }
    return this.showNoMatches() ? 'No suggestions. You can type the full airline name.' : '';
  });

  protected optionId(index: number): string {
    return `${this.inputId()}-option-${index}`;
  }

  protected onInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.activeIndex.set(-1);
    this.isOpen.set(true);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.suggestions().length;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (count === 0) {
          return;
        }
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.isOpen.set(true);
        this.activeIndex.update((index) => (index < 0 && step < 0 ? count - 1 : (index + step + count) % count));
        return;
      }
      case 'Enter': {
        const active = this.suggestions()[this.activeIndex()];
        if (this.isOpen() && active) {
          // Choose the suggestion instead of submitting the form.
          event.preventDefault();
          this.select(active);
        }
        return;
      }
      case 'Escape':
        if (this.isOpen()) {
          event.preventDefault();
          this.close();
        }
        return;
    }
  }

  protected select(airline: Airline): void {
    const control = this.control();
    control.setValue(airline.name);
    control.markAsDirty();
    this.query.set(airline.name);
    this.close();
  }

  protected close(): void {
    this.isOpen.set(false);
    this.activeIndex.set(-1);
  }
}
