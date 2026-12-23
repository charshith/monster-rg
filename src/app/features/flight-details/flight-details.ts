import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { debounceTime, filter, map, startWith } from 'rxjs';
import { Announcer } from '../../core/a11y/announcer.service';
import { DISPLAY_LOCALE, PASS_DATE, SENT_DATE, SENT_TIME, SHORT_TIME } from '../../core/dates/display-format';
import { buildPickupCalendar, pickupCalendarFilename } from '../../core/calendar/pickup-calendar';
import { FileDownloader } from '../../core/files/file-downloader';
import { Airline, AirlineDirectory } from '../../core/airlines/airline-directory.service';
import { AuthService } from '../../core/auth/auth.service';
import { FlightInfoPayload, SubmissionFailure } from '../../core/flight/flight-info.model';
import { Pickup, isPickupEditable } from '../../core/pickups/pickup.model';
import { PickupService } from '../../core/pickups/pickup.service';
import { FlightInfoService } from '../../core/flight/flight-info.service';
import { FieldConfirmation } from '../../shared/field-confirmation/field-confirmation';
import { ProgressSteps } from '../../shared/progress-steps/progress-steps';
import { FlightAnswers, samePayload, toAnswers, toPayload } from './flight-answers';
import { AirlinePicker } from './airline-picker/airline-picker';
import { BoardingPass, BoardingPassDetails } from './boarding-pass/boarding-pass';
import { BoardingPassScanner, ScannedFlight } from './boarding-pass-scanner/boarding-pass-scanner';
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
import { FlightDraft, clearFlightDraft, loadFlightDraft, saveFlightDraft } from './flight-storage';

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

const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
const CONFIRMED_DATE: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' };

@Component({
  selector: 'app-flight-details',
  imports: [ReactiveFormsModule, RouterLink, ProgressSteps, AirlinePicker, BoardingPass, BoardingPassScanner, FieldConfirmation],
  templateUrl: './flight-details.html',
  styleUrl: './flight-details.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlightDetails {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly flightInfo = inject(FlightInfoService);
  private readonly airlineDirectory = inject(AirlineDirectory);
  private readonly announcer = inject(Announcer);
  private readonly downloader = inject(FileDownloader);
  private readonly pickups = inject(PickupService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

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

  /** What is on screen: still loading the guest's history, the form, or the confirmation. */
  protected readonly view = signal<'loading' | 'form' | 'done'>('loading');
  /** The pickup the confirmation shows: the latest one on arrival, or the one just sent. */
  protected readonly current = signal<Pickup | null>(null);
  /** The pickup the form is updating. Null for a new flight. */
  protected readonly editing = signal<Pickup | null>(null);
  protected readonly isUpdating = computed(() => this.editing() !== null);
  /** Set when the guest opened this from My pickups, so cancelling goes back there. */
  protected readonly cameFromList = signal(false);
  /** An earlier pickup for the same flight and day, waiting for the guest to choose Update or Add as new. */
  protected readonly duplicate = signal<Pickup | null>(null);
  /** Distinguishes "you just finished" from "you finished on an earlier visit". */
  protected readonly justSent = signal(false);
  /**
   * True only on the confirmation straight after an update was sent. Going back into the form (including
   * "Cancel and keep what I sent before") or coming back on a later visit shows the regular confirmation.
   */
  protected readonly justUpdated = signal(false);
  protected readonly isSubmitting = signal(false);
  protected readonly failure = signal<SubmissionFailure | null>(null);
  /** Shown when the resort has the details but they couldn't be added to the guest's history. */
  protected readonly historyNote = signal<string | null>(null);
  private readonly submitAttempted = signal(false);
  /** What a boarding pass scan filled in, shown so the guest can check it. */
  protected readonly scanNotice = signal<{ summary: string; dateNote: string; timeNote: string | null } | null>(null);
  /** The airline we filled in from the flight number, so we never overwrite one the guest typed. */
  private readonly autoFilled = signal<Airline | null>(null);

  protected readonly firstName = computed(() => {
    const name = this.auth.displayName();
    return name && name !== this.auth.email() ? (name.trim().split(/\s+/)[0] ?? null) : null;
  });

  /** The form as it stands now, as a signal, so things that depend on it update as the guest types. */
  private readonly answers = toSignal(
    this.form.valueChanges.pipe(
      map(() => this.form.getRawValue()),
      startWith(this.form.getRawValue()),
    ),
    { requireSync: true },
  );

  /**
   * While updating details that were already sent: true until at least one answer differs.
   * Sending the same thing again would only put a duplicate in the resort's system.
   */
  protected readonly isUnchanged = computed(() => {
    const sent = this.editing()?.payload;
    return sent !== undefined && samePayload(toPayload(this.answers()), sent);
  });

  protected readonly boardingPass = computed<BoardingPassDetails | null>(() => {
    const pickup = this.current();
    if (!pickup) {
      return null;
    }
    const { payload } = pickup;
    const arrival = parseLocalDateTime(payload.arrivalDate, payload.arrivalTime);
    const sent = new Date(pickup.updatedAt);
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

  /** The confirmation offers "Update" only while the plane hasn't landed. */
  protected readonly canUpdateCurrent = computed(() => {
    const pickup = this.current();
    return pickup !== null && isPickupEditable(pickup);
  });

  /** "Dec 22", for the question about a repeated flight. The year is added only when it isn't this year. */
  protected readonly duplicateDate = computed(() => shortDate(this.duplicate()?.payload.arrivalDate ?? ''));

  private readonly successHeading = viewChild<ElementRef<HTMLElement>>('successHeading');
  private readonly formHeading = viewChild<ElementRef<HTMLElement>>('formHeading');
  private readonly failureAlert = viewChild<ElementRef<HTMLElement>>('failureAlert');
  private readonly submitButton = viewChild<ElementRef<HTMLButtonElement>>('submitButton');
  private readonly duplicatePrompt = viewChild<ElementRef<HTMLElement>>('duplicatePrompt');

  constructor() {
    // Changing an answer withdraws the question about a repeated flight, since it may no longer be one.
    effect(() => {
      this.answers();
      untracked(() => this.duplicate.set(null));
    });

    // Only the guest's own edits count as a draft (dirty), not values the app filled in.
    this.form.valueChanges
      .pipe(
        debounceTime(DRAFT_SAVE_DELAY_MS),
        filter(() => this.form.dirty),
        takeUntilDestroyed(),
      )
      .subscribe(() => saveFlightDraft({ ...this.form.getRawValue(), pickupId: this.editing()?.id || null }));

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

    void this.start();
  }

  /** The airline code the field was filled in from ("UA"), or null if the guest chose the airline themselves. */
  protected airlineFilledFrom(): string | null {
    const filled = this.autoFilled();
    return filled && filled.name === this.form.controls.airline.value ? filled.code : null;
  }

  /**
   * Decides what to show first. The guest's history lives in Firestore, so this works on any device.
   *
   *  - ?edit=<id>   the form, filled in with that pickup (from My pickups)
   *  - ?new         a blank form (from "Add a flight")
   *  - a draft      the form, because the guest refreshed halfway through
   *  - otherwise    the latest pickup's confirmation, or the form if there is none yet
   */
  private async start(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const draft = loadFlightDraft();
    const wantsNew = params.has('new');
    const editId = params.get('edit') ?? (wantsNew ? null : (draft?.pickupId ?? null));

    try {
      if (editId) {
        const target = await this.pickups.get(editId);
        if (this.destroyRef.destroyed) {
          return;
        }
        if (target && isPickupEditable(target)) {
          this.cameFromList.set(params.has('edit'));
          this.beginForm(target, draft?.pickupId === editId ? draft : null);
          return;
        }
        if (params.has('edit')) {
          // A link to a pickup that is gone, someone else's, or already landed.
          await this.router.navigateByUrl('/my-pickups', { replaceUrl: true });
          return;
        }
        // The draft belonged to a pickup that no longer exists. Keep what was typed, as a new flight.
        this.beginForm(null, draft);
        return;
      }

      if (wantsNew || draft) {
        // "Add a flight" is a link from My pickups, so cancelling goes back there.
        this.cameFromList.set(wantsNew);
        this.beginForm(null, draft && !draft.pickupId ? draft : null);
        return;
      }

      const latest = await this.pickups.latest();
      if (this.destroyRef.destroyed) {
        return;
      }
      if (latest) {
        this.current.set(latest);
        this.showView('done');
      } else {
        this.beginForm(null, null);
      }
    } catch {
      // The history couldn't be read. That must not stop the guest from sending their flight.
      if (!this.destroyRef.destroyed) {
        this.beginForm(null, draft && !draft.pickupId ? draft : null);
      }
    }
  }

  /** Shows the form, either blank, filled in from a pickup being updated, or restored from a draft. */
  private beginForm(target: Pickup | null, draft: Partial<FlightDraft> | null): void {
    this.editing.set(target);
    if (draft) {
      this.form.patchValue(draft);
    } else if (target) {
      this.form.reset(toAnswers(target.payload));
    }
    this.showView('form');
  }

  protected submit(): void {
    if (this.isSubmitting() || this.isUnchanged()) {
      return;
    }

    this.submitAttempted.set(true);
    if (this.form.invalid) {
      this.focusFirstInvalidField();
      this.announceProblems();
      return;
    }

    void this.checkThenSend(toPayload(this.form.getRawValue()));
  }

  /**
   * A new flight that matches one already sent (same flight number, same day) is probably a repeat.
   * Ask first, so the resort isn't sent the same pickup twice by accident.
   */
  private async checkThenSend(payload: FlightInfoPayload): Promise<void> {
    if (!this.isUpdating()) {
      this.isSubmitting.set(true);
      const earlier = await this.findEarlierPickup(payload);
      if (this.destroyRef.destroyed) {
        return;
      }

      if (earlier && samePayload(earlier.payload, payload)) {
        // Exactly what was sent before. There is nothing new to tell the resort.
        this.isSubmitting.set(false);
        this.current.set(earlier);
        this.historyNote.set(null);
        this.justSent.set(false);
        this.announcer.announce('You already sent exactly these details.', 0);
        this.showView('done');
        return;
      }

      if (earlier) {
        this.isSubmitting.set(false);
        this.duplicate.set(earlier);
        afterNextRender(() => this.duplicatePrompt()?.nativeElement.focus(), { injector: this.injector });
        return;
      }
    }

    this.send(payload);
  }

  /** A failed lookup is not a reason to block the guest, so it counts as "no earlier pickup". */
  private async findEarlierPickup(payload: FlightInfoPayload): Promise<Pickup | null> {
    try {
      return await this.pickups.findDuplicate(payload);
    } catch {
      return null;
    }
  }

  /** The guest's answer to "Update that pickup instead?". */
  protected resolveDuplicate(choice: 'update' | 'new'): void {
    const earlier = this.duplicate();
    if (!earlier) {
      return;
    }
    this.duplicate.set(null);
    if (choice === 'update') {
      this.editing.set(earlier);
    }
    this.send(toPayload(this.form.getRawValue()));
  }

  /** Sends the details to the resort's system. Only once that succeeds are they added to the guest's history. */
  private send(payload: FlightInfoPayload): void {
    this.failure.set(null);
    this.isSubmitting.set(true);
    // The button is disabled while sending, so say what's happening instead of leaving silence.
    this.announcer.announce('Sending your details…', 0);

    this.flightInfo
      .submit(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => void this.recordSent(payload),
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

  /**
   * The resort has the details, so the guest is done, whatever happens next. The history is a convenience:
   * if it can't be saved, say so quietly and carry on. Not the other way round.
   */
  private async recordSent(payload: FlightInfoPayload): Promise<void> {
    const earlier = this.editing();
    let pickup: Pickup;
    try {
      pickup = await this.pickups.save(payload, earlier);
      this.historyNote.set(null);
    } catch {
      const now = new Date().toISOString();
      pickup = { id: '', payload, createdAt: earlier?.createdAt ?? now, updatedAt: now };
      this.historyNote.set("Sent to the resort. We couldn't save it to your history.");
    }
    if (this.destroyRef.destroyed) {
      return;
    }

    this.form.markAsPristine();
    clearFlightDraft();
    this.current.set(pickup);
    this.editing.set(null);
    this.isSubmitting.set(false);
    this.justSent.set(true);
    this.justUpdated.set(earlier !== null);
    this.showView('done');
    // Leaving the edit address is a navigation, and every navigation clears the announcer. Announce after it.
    await this.leaveEditAddress();
    if (earlier !== null && !this.destroyRef.destroyed) {
      this.announcer.announce('Pickup updated.', 0);
    }
  }

  /** After sending from /flight-details?edit=…, a refresh must not drop the guest back into editing. */
  private async leaveEditAddress(): Promise<void> {
    if (this.cameFromList() || this.route.snapshot.queryParamMap.keys.length > 0) {
      this.cameFromList.set(false);
      await this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  /**
   * Puts a flight read from a boarding pass into the form. The guest asked for this, so it replaces what is there,
   * and it says what it did so they can check. A boarding pass has no landing time, so that is left for them.
   *
   * While updating, a pass for the flight that was already sent changes nothing, and says so, instead of
   * announcing that it "filled in" details that were already there.
   */
  protected applyScan(flight: ScannedFlight): void {
    const controls = this.form.controls;
    const flightNumber = `${flight.carrier} ${flight.flightNumber}`;
    const shortDay = flight.date ? shortDate(flight.date) : '';
    const day = flight.date ? `, ${shortDay}` : '';

    const sent = this.editing()?.payload;
    const isSentFlight = sent !== undefined && sent.flightNumber === `${flight.carrier}${flight.flightNumber}` && flight.date === sent.arrivalDate;

    let notice: { summary: string; dateNote: string; timeNote: string | null };

    if (sent && isSentFlight) {
      // Put back what was sent, in case the guest had changed these since. Landing time and guests are not on a pass,
      // so they stay as they are.
      controls.flightNumber.setValue(sent.flightNumber);
      controls.airline.setValue(sent.airline);
      controls.arrivalDate.setValue(sent.arrivalDate);

      notice = {
        summary: `That's the flight you already sent: ${flightNumber}${day}`,
        // Read after the values are back, so it tells the truth about the rest of the form.
        dateNote: this.isUnchanged()
          ? 'Nothing is different yet. Change the landing time or guests if they have changed, or keep what you sent before.'
          : 'Your other changes are still there.',
        timeNote: null,
      };
    } else {
      const airline = this.airlineDirectory.findByCode(flight.carrier);
      controls.flightNumber.setValue(flightNumber);
      if (airline) {
        this.autoFilled.set(airline);
        controls.airline.setValue(airline.name);
      }
      if (flight.date) {
        controls.arrivalDate.setValue(flight.date);
      }
      // Marked as the guest's own only now, so filling them in does not trigger the spoken read-backs a second time.
      [controls.flightNumber, controls.airline, controls.arrivalDate].forEach((control) => control.markAsDirty());

      const needsTime = controls.arrivalTime.value === '';
      notice = {
        summary: `Filled from your boarding pass: ${flightNumber}${day}`,
        // A pass has the day the flight leaves. A long flight can land on the next day, so the guest should look.
        dateNote: flight.date
          ? 'The date is the day your flight leaves. If you land on a different day, change it.'
          : "We couldn't tell the date from your boarding pass, so please choose it.",
        timeNote: needsTime ? 'Add your landing time from your ticket.' : null,
      };
    }

    this.scanNotice.set(notice);
    this.announcer.announce([notice.summary, notice.dateNote, notice.timeNote].filter(Boolean).join('. ') + '.', 0);

    if (notice.timeNote) {
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('#arrivalTime')?.focus(), { injector: this.injector });
    }
  }

  /** Saves the pickup as a calendar file. It is built here in the browser, so nothing is uploaded. */
  protected addToCalendar(): void {
    const pickup = this.current()?.payload;
    if (!pickup) {
      return;
    }
    this.downloader.download(
      pickupCalendarFilename(pickup),
      buildPickupCalendar(pickup),
      'text/calendar;charset=utf-8',
    );
    // A download gives no sign on screen in some browsers, so say it happened.
    this.announcer.announce('Calendar file downloaded. Open it to add your pickup to your calendar.', 0);
  }

  /** Re-opens the form with what was sent, for fixing a mistake or a changed flight. */
  protected updateDetails(): void {
    const pickup = this.current();
    if (!pickup) {
      return;
    }
    this.editing.set(pickup);
    this.resetForm(toAnswers(pickup.payload));
    this.showView('form');
  }

  protected addAnotherFlight(): void {
    this.editing.set(null);
    this.resetForm({ numOfGuests: MIN_GUESTS });
    this.showView('form');
  }

  /** Leaves the form without sending anything: back to My pickups, or to what was already sent. */
  protected keepSentDetails(): void {
    // Pristine stops a pending debounced save from bringing the draft back.
    this.form.markAsPristine();
    clearFlightDraft();
    this.editing.set(null);

    if (this.cameFromList() || !this.current()) {
      void this.router.navigateByUrl('/my-pickups');
      return;
    }
    this.showView('done');
  }

  /** The guest's answer to the repeated-flight question, as a short sentence for the buttons' group label. */
  protected duplicateQuestion(): string {
    const earlier = this.duplicate();
    return earlier ? `You already sent ${earlier.payload.flightNumber} for ${this.duplicateDate()}. Update that pickup instead?` : '';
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

  private resetForm(value: Partial<FlightAnswers>): void {
    // Cleared first, so the reset's own flight number change doesn't count as a fill-in.
    this.autoFilled.set(null);
    this.scanNotice.set(null);
    this.form.reset(value);
    this.submitAttempted.set(false);
    this.failure.set(null);
  }

  /** Switches screens and moves focus to the new heading, so screen readers announce the change. */
  private showView(view: 'form' | 'done'): void {
    if (this.destroyRef.destroyed) {
      return;
    }
    this.view.set(view);
    if (view === 'form') {
      this.justUpdated.set(false);
    }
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

/** "Dec 22". The year is added only when it isn't this year. */
function shortDate(iso: string): string {
  const date = parseLocalDate(iso);
  if (!date) {
    return '';
  }
  const showYear = date.getFullYear() !== new Date().getFullYear();
  return date.toLocaleDateString(DISPLAY_LOCALE, { month: 'short', day: 'numeric', ...(showYear && { year: 'numeric' }) });
}

/** Guests who ask their device for less motion shouldn't get smooth scrolling either. */
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
