import { Injectable } from '@angular/core';
import { READER_OPTIONS } from './reader-options';

/** Where the app serves the reader's WebAssembly file from. It is copied there by angular.json, so nothing is fetched from a CDN. */
const WASM_PATH = 'zxing/zxing_reader.wasm';

type ZXingReader = typeof import('zxing-wasm/reader');

/**
 * Reads barcodes in the browser. The image never leaves the device: there is no server and no API key.
 *
 * The library and its 959 KB .wasm file are loaded the first time someone scans, not with the page, so a guest
 * who types their flight in pays nothing for this.
 */
@Injectable({ providedIn: 'root' })
export class BarcodeDecoder {
  private reader: Promise<ZXingReader> | undefined;

  /** The text of the first barcode found in a photo, or a camera frame. Null if there is none. */
  async decode(image: Blob | ImageData): Promise<string | null> {
    const { readBarcodes } = await this.load();
    const [first] = await readBarcodes(image, READER_OPTIONS);
    return first?.text ?? null;
  }

  private load(): Promise<ZXingReader> {
    this.reader ??= import('zxing-wasm/reader')
      .then(async (library) => {
        await library.prepareZXingModule({
          overrides: {
            locateFile: (path, prefix) =>
              path.endsWith('.wasm') ? new URL(WASM_PATH, document.baseURI).href : prefix + path,
          },
          fireImmediately: true,
        });
        return library;
      })
      .catch((error: unknown) => {
        this.reader = undefined; // let the next scan try again, e.g. after a dropped connection
        throw error;
      });
    return this.reader;
  }
}
