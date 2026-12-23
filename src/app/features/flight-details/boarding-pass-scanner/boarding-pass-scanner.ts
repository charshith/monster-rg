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
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { BarcodeDecoder } from '../../../core/boarding-pass/barcode-decoder';
import { BcbpLeg, parseBcbp, resolveFlightDate } from '../../../core/boarding-pass/bcbp-parser';
import { CameraError, CameraService } from '../../../core/boarding-pass/camera.service';
import { DISPLAY_LOCALE } from '../../../core/dates/display-format';
import { parseLocalDate } from '../../../core/dates/local-dates';

/** A flight read from a boarding pass, ready to put in the form. */
export interface ScannedFlight {
  /** Two-character airline code. */
  carrier: string;
  /** Without the airline code, e.g. "1234". */
  flightNumber: string;
  /** The day the flight leaves, as YYYY-MM-DD. A boarding pass carries no arrival date. Null if the day can't be placed. */
  date: string | null;
  from: string;
  to: string;
}

/** How often the camera picture is checked for a barcode. Each check takes a moment, so they never overlap. */
const FRAME_INTERVAL_MS = 250;

const NOT_A_PASS = "That barcode isn't a boarding pass. Look for the barcode on the pass itself, or enter your flight below.";
const UNREADABLE = "That looks like a boarding pass, but we couldn't read the flight from it. Please enter it below.";
const NOTHING_FOUND = "We couldn't find a barcode in that photo. Try a clearer photo with the whole barcode in view, or enter your flight below.";
const CANNOT_SCAN = "Scanning isn't available right now. You can enter your flight below.";

type Mode = 'closed' | 'camera' | 'upload' | 'choose';

/**
 * Reads a boarding pass barcode with the camera, or from a photo or screenshot, and hands back the flight on it.
 * Everything happens in the browser. The picture is never sent anywhere.
 */
@Component({
  selector: 'app-boarding-pass-scanner',
  templateUrl: './boarding-pass-scanner.html',
  styleUrl: './boarding-pass-scanner.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BoardingPassScanner {
  private readonly decoder = inject(BarcodeDecoder);
  private readonly camera = inject(CameraService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  /** Switches the button off, for example while the form is being sent. */
  readonly disabled = input(false);
  readonly scanned = output<ScannedFlight>();

  protected readonly mode = signal<Mode>('closed');
  /** Something the guest should know, e.g. no barcode was found. Cleared by the next attempt. */
  protected readonly problem = signal<string | null>(null);
  protected readonly isReading = signal(false);
  /** The flights on a pass that has more than one, for the guest to choose from. */
  protected readonly legs = signal<ScannedFlight[]>([]);
  protected readonly canUseCamera = computed(() => this.camera.isSupported());

  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private stream: MediaStream | undefined;
  private frameTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopCamera());

    // Show the camera's picture once the <video> exists on screen.
    effect(() => {
      const element = this.video()?.nativeElement;
      if (element && this.stream) {
        element.srcObject = this.stream;
        void element.play?.()?.catch(() => undefined);
        this.scheduleFrameCheck();
      }
    });
  }

  protected toggle(): void {
    if (this.mode() !== 'closed') {
      this.close();
      return;
    }
    this.problem.set(null);
    // A phone has a camera and a hand to hold it. A laptop usually has neither a pass in front of it nor a way to aim.
    void (this.camera.prefersCamera() ? this.startCamera() : this.showUpload());
  }

  protected close(): void {
    this.stopCamera();
    this.mode.set('closed');
    this.legs.set([]);
    this.problem.set(null);
  }

  protected showUpload(): void {
    this.stopCamera();
    this.mode.set('upload');
    this.focusPanel();
  }

  protected async startCamera(): Promise<void> {
    this.problem.set(null);
    this.stopCamera();
    try {
      this.stream = await this.camera.open();
      if (this.destroyRef.destroyed) {
        this.stopCamera();
        return;
      }
      this.mode.set('camera');
      this.focusPanel();
    } catch (error) {
      // Whether the guest said no or there is no camera, uploading a photo still works.
      this.mode.set('upload');
      this.problem.set(
        error instanceof CameraError && error.problem === 'denied'
          ? "The camera is blocked, so upload a photo of your boarding pass instead. You can allow the camera in your browser's settings."
          : "We couldn't open a camera, so upload a photo of your boarding pass instead.",
      );
      this.focusPanel();
    }
  }

  /** A photo or screenshot chosen from the device. */
  protected async onFileChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again still counts
    if (!file) {
      return;
    }
    this.problem.set(null);
    this.isReading.set(true);
    try {
      const text = await this.decoder.decode(file);
      if (text === null) {
        this.problem.set(NOTHING_FOUND);
        return;
      }
      this.handleBarcode(text);
    } catch {
      this.problem.set(CANNOT_SCAN);
    } finally {
      this.isReading.set(false);
    }
  }

  protected choose(flight: ScannedFlight): void {
    this.finish(flight);
  }

  protected describe(flight: ScannedFlight): string {
    const date = flight.date && parseLocalDate(flight.date);
    const when = date ? `, ${date.toLocaleDateString(DISPLAY_LOCALE, { month: 'short', day: 'numeric' })}` : '';
    return `${flight.carrier} ${flight.flightNumber}: ${flight.from} to ${flight.to}${when}`;
  }

  /** Looks at the camera picture now and then, until a boarding pass barcode turns up. */
  private scheduleFrameCheck(): void {
    clearTimeout(this.frameTimer);
    this.frameTimer = setTimeout(() => void this.checkFrame(), FRAME_INTERVAL_MS);
  }

  private async checkFrame(): Promise<void> {
    const video = this.video()?.nativeElement;
    if (!video || !this.stream || this.mode() !== 'camera') {
      return;
    }

    try {
      const frame = this.camera.grabFrame(video);
      const text = frame ? await this.decoder.decode(frame) : null;
      if (this.mode() !== 'camera') {
        return; // the guest closed it while that was being read
      }
      if (text !== null && this.handleBarcode(text)) {
        return;
      }
    } catch {
      this.stopCamera();
      this.mode.set('upload');
      this.problem.set(CANNOT_SCAN);
      return;
    }
    this.scheduleFrameCheck();
  }

  /** Returns true when the barcode was a boarding pass and the scanner has finished with it (or is asking which flight). */
  private handleBarcode(text: string): boolean {
    const result = parseBcbp(text);
    if (!result.ok) {
      // Keep looking with the camera: it may be pointing at the wrong barcode. For a photo, there is nothing more to try.
      this.problem.set(result.reason === 'not-a-pass' ? NOT_A_PASS : UNREADABLE);
      return false;
    }

    const flights = result.legs.map(toScannedFlight);
    if (flights.length === 1) {
      this.finish(flights[0]);
    } else {
      this.stopCamera();
      this.legs.set(flights);
      this.problem.set(null);
      this.mode.set('choose');
      this.focusPanel();
    }
    return true;
  }

  private finish(flight: ScannedFlight): void {
    this.close();
    this.scanned.emit(flight);
  }

  private stopCamera(): void {
    clearTimeout(this.frameTimer);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
  }

  /** Moves focus into the panel when it opens or changes, so keyboard and screen reader users land on it. */
  private focusPanel(): void {
    afterNextRender(() => this.panel()?.nativeElement.focus(), { injector: this.injector });
  }
}

function toScannedFlight(leg: BcbpLeg): ScannedFlight {
  return {
    carrier: leg.carrier,
    flightNumber: leg.flightNumber,
    date: resolveFlightDate(leg.flightDay),
    from: leg.from,
    to: leg.to,
  };
}
