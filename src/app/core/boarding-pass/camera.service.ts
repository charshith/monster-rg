import { Injectable } from '@angular/core';

export type CameraProblem = 'denied' | 'unavailable';

/** Why the camera could not be used, in terms the page can act on. */
export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(problem);
  }
}

/** Longest side of a frame handed to the decoder. Bigger gains little and makes every scan slower. */
const MAX_FRAME_SIDE = 1280;

/** The device camera, kept behind a service so tests can fake it. A real camera can't be used in a test. */
@Injectable({ providedIn: 'root' })
export class CameraService {
  isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  /** True on a phone or tablet, where the camera is the natural way to scan. On a laptop, uploading a screenshot is. */
  prefersCamera(): boolean {
    return this.isSupported() && (window.matchMedia?.('(pointer: coarse)').matches ?? false);
  }

  /** Opens the back camera. Rejects with a CameraError that says whether the guest said no or there is no camera. */
  async open(): Promise<MediaStream> {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      // NotAllowedError: the guest (or their browser settings) refused. SecurityError: the page isn't allowed to ask.
      throw new CameraError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  }

  /** The current picture from the camera, or null if the video isn't showing anything yet. */
  grabFrame(video: HTMLVideoElement): ImageData | null {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth || !videoHeight) {
      return null;
    }
    const scale = Math.min(1, MAX_FRAME_SIDE / Math.max(videoWidth, videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(videoWidth * scale);
    canvas.height = Math.round(videoHeight * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      return null;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return context.getImageData(0, 0, canvas.width, canvas.height);
  }
}
