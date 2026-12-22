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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { debounceTime, filter } from 'rxjs';
import { Announcer } from '../../core/a11y/announcer.service';
import { Airline, AirlineDirectory } from '../../core/airlines/airline-directory.service';
import { AuthService } from '../../core/auth/auth.service';
import { FlightInfoPayload, SubmissionFailure } from '../../core/flight/flight-info.model';
import { FlightInfoService } from '../../core/flight/flight-info.service';
import { FieldConfirmation } from '../../shared/field-confirmation/field-confirmation';
import { ProgressSteps } from '../../shared/progress-steps/progress-steps';
import { AirlinePicker } from './airline-picker/airline-picker';
import { BoardingPass, BoardingPassDetails } from './boarding-pass/boarding-pass';
import {
  MAX_DAYS_AHEAD,
  addDays,
  arrivalDateValidator,
  arrivalNotInPastValidator,
  earliestArrivalDate,
  flightNumberValidator,
  parseLocalDate,
  parseLocalDateTime,
  toLocalIsoDate,
  wholeNumberValidator,
} from './flight-details.validators';
import {
  FlightDraft,
  FlightSubmission,
  clearFlightDraft,
  loadFlightDraft,
  loadFlightSubmission,
  saveFlightDraft,
  saveFlightSubmission,
} from './flight-storage';

type FieldName = 'airline' | 'flightNumber' | 'arrivalDate' | 'arrivalTime' | 'numOfGuests' | 'comments';

/** In the order they appear on the page, so a summary reads top to bottom. */
const FIELD_LABELS: readonly (readonly [FieldName, string])[] = [
  ['flightNumber', 'Flight number'],
  ['airline', 'Airline'],
  ['arrivalDate', 'Arrival date'],
  ['arrivalTime', 'Arrival time'],
  ['numOfGuests', 'Number of guests'],
  ['comments', 'Notes'],
];

const MIN_GUESTS = 1;
const MAX_GUESTS = 20;
const MAX_COMMENT_LENGTH = 500;
const DRAFT_SAVE_DELAY_MS = 300;

/**
 * The resort team is US based, so dates and times read the US way for everyone
 * ("Sunday, January 10, 2027 at 2:30 PM"), whatever the guest's browser language.
 */
const DISPLAY_LOCALE = 'en-US';
const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
/** Fits a half-width cell on the boarding pass: "Sun, Jan 10, 2027". */
const PASS_DATE: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
const CONFIRMED_DATE: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' };
const SHORT_TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const SENT_DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
/**
 * No timeZone option, so the device's own time zone is used. The zone name is shown
 * ("12:50 AM GMT+5:30") because the guest may be far from the resort, and it says whose clock this is.
 */
const SENT_TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };

@Component({
  selector: 'app-flight-details',
  imports: [ReactiveFormsModule, ProgressSteps, AirlinePicker, BoardingPass, FieldConfirmation],
  templateUrl: './flight-details.html',
  styleUrl: './flight-details.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlightDetails {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly flightInfo = inject(FlightInfoService);
  private readonly airlineDirectory = inject(AirlineDirectory);
  private readonly announcer = inject(Announcer);
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  /** The route guard guarantees a signed-in user. */
  private readonly uid = this.auth.uid() as string;

  protected readonly minGuests = MIN_GUESTS;
  protected readonly maxGuests = MAX_GUESTS;
  protected readonly maxCommentLength = MAX_COMMENT_LENGTH;
  protected readonly earliestDate = earliestArrivalDate();
  protected readonly latestDate = toLocalIsoDate(addDays(new Date(), MAX_DAYS_AHEAD));

  protected readonly form = this.formBuilder.group(
    {
      airline: ['', [Validators.required, Validators.maxLength(60)]],
      flightNumber: ['', [Validators.required, flightNumberValidator]],
      arrivalDate: ['', [Validators.required, arrivalDateValidator()]],
      arrivalTime: ['', Validators.required],
      numOfGuests: this.formBuilder.control<number | null>(1, [
        Validators.required,
        Validators.min(MIN_GUESTS),
        Validators.max(MAX_GUESTS),
        wholeNumberValidator,
      ]),
      comments: ['', Validators.maxLength(MAX_COMMENT_LENGTH)],
    },
    { validators: arrivalNotInPastValidator() },
  );

  private readonly draft = loadFlightDraft();

  /** The details the guest last sent successfully, restored on return visits. */
  protected readonly lastSubmission = signal<FlightSubmission | null>(loadFlightSubmission(this.uid));
  /** A saved draft means the guest refreshed mid-edit, so take them back to the form. */
  protected readonly view = signal<'form' | 'done'>(this.lastSubmission() && !this.draft ? 'done' : 'form');
  /** True when the form is pre-filled with details that were already sent. */
  protected readonly isUpdating = signal(false);
  /** Distinguishes "you just finished" from "you finished on an earlier visit". */
  protected readonly justSent = signal(false);
  protected readonly isSubmitting = signal(false);
  protected readonly failure = signal<SubmissionFailure | null>(null);
  private readonly submitAttempted = signal(false);
  /** The airline we filled in from the flight number, so we never overwrite one the guest typed. */
  private readonly autoFilled = signal<Airline | null>(null);

  protected readonly firstName = computed(() => this.auth.displayName()?.split(/[\s@]/)[0] ?? null);

  protected readonly boardingPass = computed<BoardingPassDetails | null>(() => {
    const submission = this.lastSubmission();
    if (!submission) {
      return null;
    }
    const { payload, submittedAt } = submission;
    const arrival = parseLocalDateTime(payload.arrivalDate, payload.arrivalTime);
    const sent = new Date(submittedAt);
    return {
      flightNumber: payload.flightNumber,
      airline: payload.airline,
      // Arrival is the airport's local time, so no time zone is added or converted.
      arrivalDate: arrival ? arrival.toLocaleDateString(DISPLAY_LOCALE, PASS_DATE) : payload.arrivalDate,
      arrivalTime: arrival ? arrival.toLocaleTimeString(DISPLAY_LOCALE, SHORT_TIME) : payload.arrivalTime,
      guests: payload.numOfGuests,
      comments: payload.comments ?? null,
      sentDate: sent.toLocaleDateString(DISPLAY_LOCALE, SENT_DATE),
      sentTime: sent.toLocaleTimeString(DISPLAY_LOCALE, SENT_TIME),
    };
  });

  private readonly successHeading = viewChild<ElementRef<HTMLElement>>('successHeading');
  private readonly formHeading = viewChild<ElementRef<HTMLElement>>('formHeading');
  private readonly failureAlert = viewChild<ElementRef<HTMLElement>>('failureAlert');
  private readonly submitButton = viewChild<ElementRef<HTMLButtonElement>>('submitButton');

  constructor() {
    if (this.draft) {
      this.form.patchValue(this.draft);
    }

    // Only the guest's own edits count as a draft (dirty), not values the app filled in.
    this.form.valueChanges
      .pipe(
        debounceTime(DRAFT_SAVE_DELAY_MS),
        filter(() => this.form.dirty),
        takeUntilDestroyed(),
      )
      .subscribe(() => saveFlightDraft(this.form.getRawValue()));

    this.form.controls.flightNumber.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((flightNumber) => this.fillAirlineFromFlightNumber(flightNumber));

    // The read-backs under the date and time are visual, so say them aloud too. Only for the
    // guest's own edits (dirty), not when the app fills the form in.
    this.form.controls.arrivalDate.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const label = this.arrivalDateLabel();
      if (label && this.form.controls.arrivalDate.dirty) {
        this.announcer.announce(`Arrival date: ${label}.`);
      }
    });
    this.form.controls.arrivalTime.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const label = this.arrivalTimeLabel();
      if (label && this.form.controls.arrivalTime.dirty) {
        this.announcer.announce(`Arrival time: ${label}.`);
      }
    });
  }

  /** The airline code the field was filled in from ("UA"), or null if the guest chose the airline themselves. */
  protected airlineFilledFrom(): string | null {
    const filled = this.autoFilled();
    return filled && filled.name === this.form.controls.airline.value ? filled.code : null;
  }

  protected submit(): void {
    if (this.isSubmitting()) {
      return;
    }

    this.submitAttempted.set(true);
    if (this.form.invalid) {
      this.focusFirstInvalidField();
      this.announceProblems();
      return;
    }

    const payload = this.buildPayload();
    this.failure.set(null);
    this.isSubmitting.set(true);
    // The button is disabled while sending, so say what's happening instead of leaving silence.
    this.announcer.announce('Sending your details…', 0);

    this.flightInfo
      .submit(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          const submission = { payload, submittedAt: new Date().toISOString() };
          saveFlightSubmission(this.uid, submission);
          this.form.markAsPristine();
          clearFlightDraft();
          this.lastSubmission.set(submission);
          this.isSubmitting.set(false);
          this.justSent.set(true);
          this.showView('done');
        },
        error: (failure: SubmissionFailure) => {
          this.isSubmitting.set(false);
          this.failure.set(failure);
          // role="alert" announces the problem. Meanwhile the disabled button lost focus, so put it
          // back on "Try again", the next thing the guest will want. The alert can sit off screen
          // on a phone, so bring it into view (without animation if the guest prefers less motion).
          afterNextRender(
            () => {
              this.failureAlert()?.nativeElement.scrollIntoView({
                block: 'nearest',
                behavior: prefersReducedMotion() ? 'auto' : 'smooth',
              });
              this.submitButton()?.nativeElement.focus({ preventScroll: true });
            },
            { injector: this.injector },
          );
        },
      });
  }

  /** Re-opens the form with what was sent, for fixing a mistake or a changed flight. */
  protected updateDetails(): void {
    const sent = this.lastSubmission()?.payload;
    if (!sent) {
      return;
    }
    this.resetForm({ ...sent, comments: sent.comments ?? '' });
    this.isUpdating.set(true);
    this.showView('form');
  }

  protected addAnotherFlight(): void {
    this.resetForm({ numOfGuests: MIN_GUESTS });
    this.isUpdating.set(false);
    this.showView('form');
  }

  /** Leaves the form without sending anything, back to what was already sent. */
  protected keepSentDetails(): void {
    // Pristine stops a pending debounced save from bringing the draft back.
    this.form.markAsPristine();
    clearFlightDraft();
    this.justSent.set(false);
    this.showView('done');
  }

  protected changeGuests(delta: number): void {
    const control = this.form.controls.numOfGuests;
    const next = Math.min(MAX_GUESTS, Math.max(MIN_GUESTS, (control.value ?? MIN_GUESTS) + delta));
    control.setValue(next);
    control.markAsDirty();
  }

  protected commentLength(): number {
    return this.form.controls.comments.value.length;
  }

  /** Spells the chosen date out ("Tuesday, December 22"), so a day/month mix-up is easy to spot. */
  protected arrivalDateLabel(): string | null {
    const control = this.form.controls.arrivalDate;
    const date = control.valid ? parseLocalDate(control.value) : null;
    if (!date) {
      return null;
    }
    // The year is only worth showing when it isn't the current one.
    const showYear = date.getFullYear() !== new Date().getFullYear();
    return date.toLocaleDateString(DISPLAY_LOCALE, { ...CONFIRMED_DATE, ...(showYear && { year: 'numeric' }) });
  }

  /** Repeats the time in 12-hour form ("Lands 2:18 PM local"), the classic place for an AM/PM slip. */
  protected arrivalTimeLabel(): string | null {
    const control = this.form.controls.arrivalTime;
    const time = control.valid ? parseLocalDateTime('2000-01-01', control.value) : null;
    return time ? `Lands ${time.toLocaleTimeString(DISPLAY_LOCALE, SHORT_TIME)} local` : null;
  }

  /** The message to show under a field, or null while it's valid or still untouched. */
  protected errorFor(field: FieldName): string | null {
    const control = this.form.controls[field];
    const shouldShow = control.touched || this.submitAttempted();

    if (!shouldShow) {
      return null;
    }

    if (field === 'arrivalTime' && !control.errors && this.form.hasError('arrivalInPast')) {
      return 'That time has already passed. Please check the day and time you land.';
    }

    const errors = control.errors;
    return errors ? (this.messageFor(field, errors) ?? null) : null;
  }

  private messageFor(field: FieldName, errors: Record<string, unknown>): string | undefined {
    const messages: Record<FieldName, Record<string, string>> = {
      airline: {
        required: 'Tell us which airline you are flying with.',
        maxlength: 'That name is a little long. Please shorten it to 60 characters.',
      },
      flightNumber: {
        required: 'Enter your flight number, for example UA 1234.',
        flightNumber: "That doesn't look like a flight number. It usually looks like UA 1234.",
      },
      arrivalDate: {
        required: 'Choose the day you land.',
        pastDate: 'That date has already passed. Please check the day you land.',
        tooFarAhead: 'That is more than a year away. Please check the date.',
      },
      arrivalTime: {
        required: 'Choose the time you land.',
      },
      numOfGuests: {
        required: 'Tell us how many people are traveling.',
        min: `You need at least ${MIN_GUESTS} guest.`,
        max: `For groups larger than ${MAX_GUESTS}, please mention it in the notes below.`,
        wholeNumber: 'Please enter a whole number of guests.',
      },
      comments: {
        maxlength: `Please keep notes under ${MAX_COMMENT_LENGTH} characters.`,
      },
    };

    const firstKey = Object.keys(errors).find((key) => key in messages[field]);
    return firstKey ? messages[field][firstKey] : undefined;
  }

  private buildPayload(): FlightInfoPayload {
    const value = this.form.getRawValue();
    const comments = value.comments.trim();

    return {
      airline: value.airline.trim(),
      arrivalDate: value.arrivalDate,
      arrivalTime: value.arrivalTime,
      flightNumber: value.flightNumber.replace(/\s+/g, '').toUpperCase(),
      numOfGuests: value.numOfGuests as number,
      ...(comments && { comments }),
    };
  }

  /**
   * "UA 1234" starts with United's code, so fill in the airline for the guest. Only
   * replaces an empty airline or one we filled in earlier, never one the guest typed.
   */
  private fillAirlineFromFlightNumber(flightNumber: string): void {
    const airlineControl = this.form.controls.airline;
    const current = airlineControl.value;
    if (current !== '' && current !== this.autoFilled()?.name) {
      return;
    }

    const code = /^([A-Z0-9]{2})\s?\d/i.exec(flightNumber.trim())?.[1];
    const match = code ? this.airlineDirectory.findByCode(code) : null;
    const next = match?.name ?? '';

    this.autoFilled.set(match);
    if (next !== current) {
      airlineControl.setValue(next);
      if (match) {
        this.announcer.announce(`Airline filled in as ${match.name}, from your flight number.`);
      }
    }
  }

  private resetForm(value: Partial<FlightDraft>): void {
    // Cleared first, so the reset's own flight number change doesn't count as a fill-in.
    this.autoFilled.set(null);
    this.form.reset(value);
    this.submitAttempted.set(false);
    this.failure.set(null);
  }

  /** Switches screens and moves focus to the new heading, so screen readers announce the change. */
  private showView(view: 'form' | 'done'): void {
    this.view.set(view);
    afterNextRender(
      () => (view === 'done' ? this.successHeading() : this.formHeading())?.nativeElement.focus(),
      { injector: this.injector },
    );
    window.scrollTo({ top: 0 });
  }

  /** Focus goes to the first problem. This tells screen reader users how many there are, and where. */
  private announceProblems(): void {
    const problems = FIELD_LABELS.filter(([field]) => this.errorFor(field) !== null).map(([, label]) => label);
    if (problems.length === 0) {
      return;
    }
    const count = problems.length;
    this.announcer.announce(
      `${count} ${count === 1 ? 'answer needs' : 'answers need'} fixing before you can send: ${problems.join(', ')}.`,
      400,
    );
  }

  private focusFirstInvalidField(): void {
    // Wait for the render that adds aria-invalid before looking for the field.
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      { injector: this.injector },
    );
  }
}

/** Guests who ask their device for less motion shouldn't get smooth scrolling either. */
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
