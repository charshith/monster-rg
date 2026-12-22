// Regenerates public/data/airlines.json from the OpenFlights airline database.
//
//   node scripts/generate-airlines.mjs
//
// Data: OpenFlights (https://openflights.org/data), Open Database License (ODbL) 1.0.
// Keeps airlines marked active that have a two-character IATA code, because that
// code is what guests see at the start of their flight number.

import { writeFile } from 'node:fs/promises';

const SOURCE_URL = 'https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat';
const OUTPUT_PATH = new URL('../public/data/airlines.json', import.meta.url);
const IATA_CODE = /^[A-Z0-9]{2}$/;
/** Drops placeholder rows such as "88", "L" or "Zz" that aren't real airline names. */
const hasRealName = (name) => (name.match(/\p{L}/gu) ?? []).length >= 3;
/** Guests don't fly on freight carriers, and they share codes with passenger airlines (LH, Lufthansa Cargo). */
const isCargo = (name) => /\b(cargo|freight)\b/i.test(name);

const response = await fetch(SOURCE_URL);
if (!response.ok) {
  throw new Error(`Download failed: ${response.status} ${response.statusText}`);
}

// Columns: id, name, alias, IATA, ICAO, callsign, country, active
const rows = (await response.text()).split('\n').filter(Boolean).map(parseRow);

const seen = new Set();
const airlines = rows
  .filter(
    ([, name, , code, , , , active]) =>
      active === 'Y' && name && hasRealName(name) && !isCargo(name) && IATA_CODE.test(code ?? ''),
  )
  .map(([, name, , code]) => ({ name: name.trim(), code }))
  .filter(({ name, code }) => {
    const key = `${name.toLowerCase()}|${code}`;
    return seen.has(key) ? false : (seen.add(key), true);
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));

await writeFile(OUTPUT_PATH, JSON.stringify(airlines) + '\n');
console.log(`Wrote ${airlines.length} airlines to ${OUTPUT_PATH.pathname}`);

/** Parses one OpenFlights CSV row. Fields are quoted, `\N` means null. */
function parseRow(line) {
  const fields = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '\\' && line[i + 1] === '"') {
      // Keep the escape so the quote stays part of the field. The backslash is removed below.
      field += '\\"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  fields.push(field);

  // The source sometimes double-escapes quotes, e.g. "Salsa d\\'Haiti".
  return fields.map((value) => (value === '\\N' ? null : value.replace(/\\+(['"])/g, '$1').trim()));
}
