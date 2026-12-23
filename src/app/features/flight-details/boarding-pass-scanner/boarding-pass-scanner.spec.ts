import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BarcodeDecoder } from '../../../core/boarding-pass/barcode-decoder';
import { resolveFlightDate } from '../../../core/boarding-pass/bcbp-parser';
import { CameraError, CameraService } from '../../../core/boarding-pass/camera.service';
import { addDays, toLocalIsoDate } from '../../../core/dates/local-dates';
import { bcbpLeg, bcbpPass, julianDay, passFor } from '../../../../testing/bcbp-builder';
import { buttonLabeled, click, keydown, query, textOf } from '../../../../testing/dom-helpers';
import { BoardingPassScanner, ScannedFlight } from './boarding-pass-scanner';

const FLIGHT_DAY = toLocalIsoDate(addDays(new Date(), 8));
const INDIGO_PASS = passFor('6E', '2016', FLIGHT_DAY);
const EXPECTED: ScannedFlight = { carrier: '6E', flightNumber: '2016', date: FLIGHT_DAY, from: 'BLR', to: 'DEL' };

@Component({
  imports: [BoardingPassScanner],
  template: `<app-boarding-pass-scanner [disabled]="disabled()" (scanned)="flights.push($event)" />`,
})
class Host {
  readonly disabled = signal(false);
  readonly flights: ScannedFlight[] = [];
}

describe('BoardingPassScanner', () => {
  let decoder: { decode: ReturnType<typeof vi.fn> };
  let camera: {
    isSupported: ReturnType<typeof vi.fn>;
    prefersCamera: ReturnType<typeof vi.fn>;
    open: ReturnType<typeof vi.fn>;
    grabFrame: ReturnType<typeof vi.fn>;
  };
  let track: { stop: ReturnType<typeof vi.fn> };

  function render({ phone = false, cameraWorks = true } = {}) {
    track = { stop: vi.fn() };
    camera = {
      isSupported: vi.fn(() => cameraWorks),
      prefersCamera: vi.fn(() => phone && cameraWorks),
      open: vi.fn().mockResolvedValue({ getTracks: () => [track] }),
      grabFrame: vi.fn(() => ({ width: 2, height: 2 }) as unknown as ImageData),
    };
    decoder = { decode: vi.fn().mockResolvedValue(null) };
    TestBed.configureTestingModule({
      providers: [
        { provide: BarcodeDecoder, useValue: decoder },
        { provide: CameraService, useValue: camera },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  type Fixture = ReturnType<typeof render>;

  const scanButton = (fixture: Fixture) => buttonLabeled(fixture, 'Scan boarding pass')!;
  const panelText = (fixture: Fixture) => textOf(fixture, '#scan-panel');
  const flush = async (fixture: Fixture) => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  /** Chooses a photo the way a guest does: the file input reports a file. */
  async function choosePhoto(fixture: Fixture, name = 'boarding-pass.jpg') {
    const input = query<HTMLInputElement>(fixture, 'input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], name, { type: 'image/jpeg' })], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush(fixture);
  }

  beforeEach(() => {
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  });

  describe('opening', () => {
    it('is closed to start with, and says so to assistive technology', () => {
      const fixture = render();
      expect(query(fixture, '#scan-panel')).toBeNull();
      expect(scanButton(fixture).getAttribute('aria-expanded')).toBe('false');
      expect(scanButton(fixture).getAttribute('aria-controls')).toBe('scan-panel');
    });

    it('can be switched off, for example while the form is being sent', () => {
      const fixture = render();
      fixture.componentInstance.disabled.set(true);
      fixture.detectChanges();
      expect(scanButton(fixture).disabled).toBe(true);
    });

    it('asks for a photo on a computer', async () => {
      const fixture = render({ phone: false });
      await click(fixture, scanButton(fixture));
      expect(camera.open).not.toHaveBeenCalled();
      expect(panelText(fixture)).toContain('Upload a photo or screenshot of your boarding pass.');
      expect(query(fixture, 'input[type="file"]')?.getAttribute('accept')).toBe('image/*');
    });

    it('opens the camera straight away on a phone', async () => {
      const fixture = render({ phone: true });
      await click(fixture, scanButton(fixture));
      await flush(fixture);
      expect(camera.open).toHaveBeenCalledTimes(1);
      expect(panelText(fixture)).toContain('Point your camera at the barcode on your boarding pass.');
      expect(query(fixture, 'video')).not.toBeNull();
    });

    it('promises the picture never leaves the device', async () => {
      const fixture = render();
      await click(fixture, scanButton(fixture));
      expect(panelText(fixture)).toContain('Your photo stays on your device. Nothing is uploaded.');
    });

    it('moves focus into the panel, so keyboard and screen reader users land on it', async () => {
      const fixture = render();
      await click(fixture, scanButton(fixture));
      await flush(fixture);
      expect(document.activeElement).toBe(query(fixture, '#scan-panel'));
    });

    it('offers the camera on a computer that has one, but not where there is none', async () => {
      const withCamera = render({ phone: false });
      await click(withCamera, scanButton(withCamera));
      expect(buttonLabeled(withCamera, 'Use the camera instead')).not.toBeNull();
      TestBed.resetTestingModule();

      const without = render({ cameraWorks: false });
      await click(without, scanButton(without));
      expect(buttonLabeled(without, 'Use the camera instead')).toBeNull();
    });

    it('closes when the button is pressed again, or on Cancel, or on Escape', async () => {
      const fixture = render();
      await click(fixture, scanButton(fixture));
      await click(fixture, scanButton(fixture));
      expect(query(fixture, '#scan-panel')).toBeNull();

      await click(fixture, scanButton(fixture));
      await click(fixture, buttonLabeled(fixture, 'Cancel'));
      expect(query(fixture, '#scan-panel')).toBeNull();

      await click(fixture, scanButton(fixture));
      // The page has its own Escape handling (for the account menu), which must not also fire.
      const pageHandler = vi.fn();
      document.addEventListener('keydown', pageHandler);
      try {
        keydown(fixture, '#scan-panel', 'Escape');
        await fixture.whenStable();
      } finally {
        document.removeEventListener('keydown', pageHandler);
      }
      expect(query(fixture, '#scan-panel')).toBeNull();
      expect(pageHandler).not.toHaveBeenCalled();
    });
  });

  describe('an uploaded photo', () => {
    async function upload(fixture: Fixture) {
      await click(fixture, scanButton(fixture));
      await choosePhoto(fixture);
    }

    it('hands back the flight on the pass and closes', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(INDIGO_PASS);
      await upload(fixture);

      expect(fixture.componentInstance.flights).toEqual([EXPECTED]);
      expect(query(fixture, '#scan-panel')).toBeNull();
    });

    it('gives the decoder the very file that was chosen', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(INDIGO_PASS);
      await upload(fixture);
      expect(decoder.decode.mock.calls[0][0]).toBeInstanceOf(File);
      expect((decoder.decode.mock.calls[0][0] as File).name).toBe('boarding-pass.jpg');
    });

    it('places the date from the day of the year on the pass', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(INDIGO_PASS);
      await upload(fixture);
      expect(fixture.componentInstance.flights[0].date).toBe(resolveFlightDate(Number(julianDay(FLIGHT_DAY))));
    });

    it('says it is reading while the decoder works', async () => {
      const fixture = render();
      let finish!: (text: string) => void;
      decoder.decode.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      await click(fixture, scanButton(fixture));
      await choosePhoto(fixture);
      expect(textOf(fixture, '[role="status"]')).toBe('Reading your boarding pass…');
      expect(query<HTMLInputElement>(fixture, 'input[type="file"]')?.disabled).toBe(true);

      finish(INDIGO_PASS);
      await flush(fixture);
      expect(fixture.componentInstance.flights).toHaveLength(1);
    });

    it('says so when there is no barcode in the photo, and leaves the panel open to try again', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(null);
      await upload(fixture);

      expect(textOf(fixture, '[role="alert"]')).toContain("We couldn't find a barcode in that photo.");
      expect(fixture.componentInstance.flights).toEqual([]);
      expect(query(fixture, 'input[type="file"]')).not.toBeNull();
    });

    it('says so when the barcode is not a boarding pass', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue('https://example.com/ticket/1');
      await upload(fixture);
      expect(textOf(fixture, '[role="alert"]')).toContain("That barcode isn't a boarding pass.");
      expect(fixture.componentInstance.flights).toEqual([]);
    });

    it('says so when it is a boarding pass the flight cannot be read from', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(bcbpPass([bcbpLeg({ from: '???' })]));
      await upload(fixture);
      expect(textOf(fixture, '[role="alert"]')).toContain("couldn't read the flight from it");
      expect(fixture.componentInstance.flights).toEqual([]);
    });

    it('says scanning is unavailable, and keeps the form usable, when the decoder fails', async () => {
      const fixture = render();
      decoder.decode.mockRejectedValue(new Error('wasm blocked'));
      await upload(fixture);
      expect(textOf(fixture, '[role="alert"]')).toBe("Scanning isn't available right now. You can enter your flight below.");
      expect(fixture.componentInstance.flights).toEqual([]);
    });

    it('lets the guest try another photo after a failure', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValueOnce(null).mockResolvedValueOnce(INDIGO_PASS);
      await upload(fixture);
      await choosePhoto(fixture, 'better-photo.jpg');

      expect(fixture.componentInstance.flights).toEqual([EXPECTED]);
      expect(query(fixture, '[role="alert"]')).toBeNull();
    });

    it('does nothing if the file picker is closed without choosing', async () => {
      const fixture = render();
      await click(fixture, scanButton(fixture));
      const input = query<HTMLInputElement>(fixture, 'input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await flush(fixture);
      expect(decoder.decode).not.toHaveBeenCalled();
    });
  });

  describe('a pass with more than one flight', () => {
    const TWO_FLIGHTS = bcbpPass([
      bcbpLeg({ from: 'ORD', to: 'DEN', flight: '1234', day: julianDay(FLIGHT_DAY) }),
      bcbpLeg({ from: 'DEN', to: 'MYR', flight: '567', day: julianDay(FLIGHT_DAY) }),
    ]);

    it('asks which flight lands where the guest wants to be collected', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(TWO_FLIGHTS);
      await click(fixture, scanButton(fixture));
      await choosePhoto(fixture);

      expect(panelText(fixture)).toContain('Your boarding pass has more than one flight.');
      expect(fixture.componentInstance.flights).toEqual([]); // nothing chosen yet
      const choices = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.panel__legs button')].map((b) => b.textContent?.trim());
      expect(choices).toHaveLength(2);
      expect(choices[0]).toContain('UA 1234: ORD to DEN');
      expect(choices[1]).toContain('UA 567: DEN to MYR');
    });

    it('hands back the one the guest picks', async () => {
      const fixture = render();
      decoder.decode.mockResolvedValue(TWO_FLIGHTS);
      await click(fixture, scanButton(fixture));
      await choosePhoto(fixture);
      await click(fixture, buttonLabeled(fixture, /UA 567/));

      expect(fixture.componentInstance.flights).toEqual([{ carrier: 'UA', flightNumber: '567', date: FLIGHT_DAY, from: 'DEN', to: 'MYR' }]);
      expect(query(fixture, '#scan-panel')).toBeNull();
    });
  });

  describe('the camera', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => vi.useRealTimers());

    /** Opens the camera on a phone and lets the picture appear on screen. */
    async function openCamera(fixture: Fixture) {
      scanButton(fixture).click();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
    }
    /** Lets one check of the camera picture happen and finish. */
    const nextFrame = async (fixture: Fixture) => {
      await vi.advanceTimersByTimeAsync(250);
      fixture.detectChanges();
    };

    it('keeps looking at the picture until a boarding pass appears, then hands back the flight', async () => {
      const fixture = render({ phone: true });
      decoder.decode.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue(INDIGO_PASS);
      await openCamera(fixture);

      await nextFrame(fixture);
      await nextFrame(fixture);
      expect(fixture.componentInstance.flights).toEqual([]);
      await nextFrame(fixture);

      expect(decoder.decode).toHaveBeenCalledTimes(3);
      expect(fixture.componentInstance.flights).toEqual([EXPECTED]);
    });

    it('checks about four times a second, not faster', async () => {
      const fixture = render({ phone: true });
      await openCamera(fixture);
      await vi.advanceTimersByTimeAsync(1000);
      expect(decoder.decode.mock.calls.length).toBe(4);
    });

    it('never starts a second check while one is still working', async () => {
      const fixture = render({ phone: true });
      let finish!: (text: string | null) => void;
      decoder.decode.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      await openCamera(fixture);

      await vi.advanceTimersByTimeAsync(2000); // plenty of time for more checks, but the first has not finished
      expect(decoder.decode).toHaveBeenCalledTimes(1);

      finish(null);
      await vi.advanceTimersByTimeAsync(250);
      expect(decoder.decode.mock.calls.length).toBeGreaterThan(1);
    });

    it('turns the camera off once it has the flight, so the light on the phone goes out', async () => {
      const fixture = render({ phone: true });
      decoder.decode.mockResolvedValue(INDIGO_PASS);
      await openCamera(fixture);
      await nextFrame(fixture);
      expect(track.stop).toHaveBeenCalled();
    });

    it('keeps looking, and says so, when it sees a barcode that is not a boarding pass', async () => {
      const fixture = render({ phone: true });
      decoder.decode.mockResolvedValueOnce('https://example.com').mockResolvedValue(INDIGO_PASS);
      await openCamera(fixture);

      await nextFrame(fixture);
      expect(textOf(fixture, '[role="alert"]')).toContain("That barcode isn't a boarding pass.");
      expect(fixture.componentInstance.flights).toEqual([]);

      await nextFrame(fixture);
      expect(fixture.componentInstance.flights).toEqual([EXPECTED]);
    });

    it('waits when the camera has no picture yet, instead of reading nothing', async () => {
      const fixture = render({ phone: true });
      camera.grabFrame.mockReturnValueOnce(null);
      decoder.decode.mockResolvedValue(INDIGO_PASS);
      await openCamera(fixture);

      await nextFrame(fixture);
      expect(decoder.decode).not.toHaveBeenCalled();
      await nextFrame(fixture);
      expect(fixture.componentInstance.flights).toHaveLength(1);
    });

    it('offers an upload instead, and turns the camera off when it is chosen', async () => {
      const fixture = render({ phone: true });
      await openCamera(fixture);
      buttonLabeled(fixture, 'Upload a photo instead')!.click();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();

      expect(track.stop).toHaveBeenCalled();
      expect(panelText(fixture)).toContain('Upload a photo or screenshot of your boarding pass.');
      const calls = decoder.decode.mock.calls.length;
      await vi.advanceTimersByTimeAsync(2000);
      expect(decoder.decode.mock.calls.length).toBe(calls); // no more checks of a camera that is off
    });

    it('turns the camera off on Cancel, and stops checking', async () => {
      const fixture = render({ phone: true });
      await openCamera(fixture);
      buttonLabeled(fixture, 'Cancel')!.click();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();

      expect(track.stop).toHaveBeenCalled();
      const calls = decoder.decode.mock.calls.length;
      await vi.advanceTimersByTimeAsync(2000);
      expect(decoder.decode.mock.calls.length).toBe(calls);
    });

    it('turns the camera off if the guest leaves the page', async () => {
      const fixture = render({ phone: true });
      await openCamera(fixture);
      fixture.destroy();
      expect(track.stop).toHaveBeenCalled();
    });

    it('ignores a result that arrives after the guest has closed it', async () => {
      const fixture = render({ phone: true });
      let finish!: (text: string | null) => void;
      decoder.decode.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      await openCamera(fixture);
      await vi.advanceTimersByTimeAsync(250);

      buttonLabeled(fixture, 'Cancel')!.click();
      await vi.advanceTimersByTimeAsync(0);
      finish(INDIGO_PASS);
      await vi.advanceTimersByTimeAsync(500);
      expect(fixture.componentInstance.flights).toEqual([]);
    });

    it('falls back to the upload, and says why, when the decoder breaks', async () => {
      const fixture = render({ phone: true });
      decoder.decode.mockRejectedValue(new Error('wasm blocked'));
      await openCamera(fixture);
      await nextFrame(fixture);
      fixture.detectChanges();

      expect(track.stop).toHaveBeenCalled();
      expect(textOf(fixture, '[role="alert"]')).toContain("Scanning isn't available right now.");
      expect(query(fixture, 'input[type="file"]')).not.toBeNull();
    });

    it('falls back to the upload, and says how to fix it, when the camera is blocked', async () => {
      const fixture = render({ phone: true });
      camera.open.mockRejectedValue(new CameraError('denied'));
      await openCamera(fixture);

      expect(textOf(fixture, '[role="alert"]')).toContain('The camera is blocked, so upload a photo of your boarding pass instead.');
      expect(textOf(fixture, '[role="alert"]')).toContain("browser's settings");
      expect(query(fixture, 'input[type="file"]')).not.toBeNull();
      expect(query(fixture, 'video')).toBeNull();
    });

    it('falls back to the upload when there is no camera at all', async () => {
      const fixture = render({ phone: true });
      camera.open.mockRejectedValue(new CameraError('unavailable'));
      await openCamera(fixture);

      expect(textOf(fixture, '[role="alert"]')).toBe("We couldn't open a camera, so upload a photo of your boarding pass instead.");
      expect(query(fixture, 'input[type="file"]')).not.toBeNull();
    });
  });

  describe('the camera and an uploaded photo', () => {
    it('give exactly the same result for the same boarding pass', async () => {
      // The reported case depends on this: the form can't tell, and must not need to tell, how the pass was read.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const viaCamera = render({ phone: true });
        decoder.decode.mockResolvedValue(INDIGO_PASS);
        viaCamera.nativeElement.querySelector('button')!.click();
        await vi.advanceTimersByTimeAsync(0);
        viaCamera.detectChanges();
        await vi.advanceTimersByTimeAsync(0);
        viaCamera.detectChanges();
        await vi.advanceTimersByTimeAsync(250);
        const fromCamera = viaCamera.componentInstance.flights[0];
        viaCamera.destroy();
        TestBed.resetTestingModule();
        vi.useRealTimers();

        const viaUpload = render({ phone: false });
        decoder.decode.mockResolvedValue(INDIGO_PASS);
        await click(viaUpload, scanButton(viaUpload));
        await choosePhoto(viaUpload);
        const fromUpload = viaUpload.componentInstance.flights[0];

        expect(fromCamera).toEqual(EXPECTED);
        expect(fromUpload).toEqual(EXPECTED);
        expect(fromCamera).toEqual(fromUpload);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
