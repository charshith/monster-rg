/**
 * How barcodes are read. Boarding passes use PDF417 (paper), Aztec (most phone passes), QR, and Data Matrix.
 * Shared by the app and by tests/barcode, so the test reads barcodes exactly the way the app does.
 */
export const BOARDING_PASS_FORMATS = ['PDF417', 'Aztec', 'QRCode', 'DataMatrix'] as const;

export const READER_OPTIONS = {
  formats: [...BOARDING_PASS_FORMATS],
  // Phone photos are often slightly tilted, blurred or glared. Slower, but far more likely to read.
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  // One pass, one barcode.
  maxNumberOfSymbols: 1,
};
