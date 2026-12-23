// Draws real boarding pass barcodes, reads them back with the library the app uses, and parses what comes out.
// That proves the whole chain: barcode image -> text -> flight. No browser and no network needed.
//
//   npm run test:barcode

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { before, describe, it } from 'node:test';
import { prepareZXingModule as prepareReader, readBarcodes } from 'zxing-wasm/reader';
import { prepareZXingModule as prepareWriter, writeBarcode } from 'zxing-wasm/writer';
import { parseBcbp } from '../../src/app/core/boarding-pass/bcbp-parser.ts';
import { READER_OPTIONS } from '../../src/app/core/boarding-pass/reader-options.ts';

const require = createRequire(import.meta.url);

before(async () => {
  // In a browser the app serves the .wasm files itself. Here they are read from disk, so nothing is fetched.
  await prepareReader({ overrides: { wasmBinary: readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')) }, fireImmediately: true });
  await prepareWriter({ overrides: { wasmBinary: readFileSync(require.resolve('zxing-wasm/writer/zxing_writer.wasm')) }, fireImmediately: true });
});

const name = 'HARSHITH/CHARUGULLA'.padEnd(20);
const leg = (from, to, carrier, flight, day, variable = '') =>
  `ABC123 ${from}${to}${carrier.padEnd(3)}${flight.padEnd(5)}${day}Y012A0001 1${variable.length.toString(16).toUpperCase().padStart(2, '0')}${variable}`;

const SINGLE = `M1${name}E${leg('ORD', 'DEN', 'UA', '1234', '359')}`;
const WITH_EXTRAS = `M1${name}E${leg('LHR', 'JFK', 'BA', '0117', '005', '>6180O0305BBA              2A7000000000000')}`;
const TWO_FLIGHTS = `M2${name}E${leg('ORD', 'DEN', 'UA', '1234', '359', '>6180O0305BUA')}${leg('DEN', 'MYR', 'UA', '567', '359')}`;

/**
 * Turns the writer's text drawing of a barcode (full and half blocks) into pixels the reader can scan,
 * with a quiet zone around it, as a real printed or on-screen barcode has.
 */
function toImageData(utf8, scale = 5, quiet = 6) {
  const rows = [];
  for (const line of utf8.split('\n').filter((l) => l.length > 0)) {
    const top = [];
    const bottom = [];
    for (const char of line) {
      top.push(char === '█' || char === '▀');
      bottom.push(char === '█' || char === '▄');
    }
    rows.push(top, bottom);
  }
  const modulesWide = Math.max(...rows.map((row) => row.length));
  const width = (modulesWide + quiet * 2) * scale;
  const height = (rows.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);

  rows.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const pixel = (((y + quiet) * scale + dy) * width + (x + quiet) * scale + dx) * 4;
          data[pixel] = data[pixel + 1] = data[pixel + 2] = 0;
        }
      }
    });
  });
  return { data, width, height, colorSpace: 'srgb' };
}

async function draw(text, format) {
  const written = await writeBarcode(text, { format, ecLevel: format === 'PDF417' ? '4' : undefined });
  assert.equal(written.error, '', `could not draw ${format}: ${written.error}`);
  return toImageData(written.utf8);
}

const scan = (image) => readBarcodes(image, READER_OPTIONS);

for (const format of ['PDF417', 'Aztec', 'QRCode']) {
  describe(`a ${format} barcode`, () => {
    it('is read back as the same text', async () => {
      const [result] = await scan(await draw(SINGLE, format));
      assert.equal(result.text, SINGLE);
      assert.equal(result.format, format);
    });

    it('gives the flight on the pass', async () => {
      const [result] = await scan(await draw(SINGLE, format));
      assert.deepEqual(parseBcbp(result.text), {
        ok: true,
        legs: [{ carrier: 'UA', flightNumber: '1234', flightDay: 359, from: 'ORD', to: 'DEN' }],
      });
    });

    it('copes with the extra data a real pass carries after the flight', async () => {
      const [result] = await scan(await draw(WITH_EXTRAS, format));
      assert.deepEqual(parseBcbp(result.text), {
        ok: true,
        legs: [{ carrier: 'BA', flightNumber: '117', flightDay: 5, from: 'LHR', to: 'JFK' }],
      });
    });

    it('gives every flight on a pass with two', async () => {
      const [result] = await scan(await draw(TWO_FLIGHTS, format));
      const parsed = parseBcbp(result.text);
      assert.equal(parsed.ok, true);
      assert.deepEqual(parsed.legs.map((l) => `${l.carrier}${l.flightNumber} ${l.from}-${l.to}`), ['UA1234 ORD-DEN', 'UA567 DEN-MYR']);
    });
  });
}

describe('an image that is not a boarding pass', () => {
  it('finds nothing in a blank image', async () => {
    const blank = { data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200, colorSpace: 'srgb' };
    assert.deepEqual(await scan(blank), []);
  });

  it('finds nothing in noise', async () => {
    const data = new Uint8ClampedArray(300 * 300 * 4);
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = (i * 2654435761) % 256, (data[i + 3] = 255);
    assert.deepEqual(await scan({ data, width: 300, height: 300, colorSpace: 'srgb' }), []);
  });

  it('reads another kind of barcode, which the parser then turns down', async () => {
    const [result] = await scan(await draw('https://example.com/ticket/12345', 'QRCode'));
    assert.equal(result.text, 'https://example.com/ticket/12345');
    assert.deepEqual(parseBcbp(result.text), { ok: false, reason: 'not-a-pass' });
  });
});
