import airlines from '../../../../public/data/airlines.json';

/**
 * Checks the bundled airline list itself, which is generated from OpenFlights by
 * scripts/generate-airlines.mjs. If the script or its source changes, this catches bad data
 * before a guest sees it in the dropdown.
 */
describe('bundled airline data (public/data/airlines.json)', () => {
  const entries = airlines as { name: string; code: string }[];

  it('has a full-sized list, not an empty or truncated one', () => {
    expect(entries.length).toBeGreaterThan(900);
  });

  it('gives every airline a readable name and a two-character IATA code', () => {
    const bad = entries.filter(({ name, code }) => !name.trim() || !/^[A-Z0-9]{2}$/.test(code));
    expect(bad).toEqual([]);
  });

  it('has no leftover escape characters from the source file', () => {
    expect(entries.filter(({ name }) => name.includes('\\'))).toEqual([]);
  });

  it('keeps apostrophes intact', () => {
    expect(entries.map(({ name }) => name)).toContain("Salsa d'Haiti");
  });

  it('has no placeholder rows such as "88" or "Zz"', () => {
    expect(entries.filter(({ name }) => (name.match(/\p{L}/gu) ?? []).length < 3)).toEqual([]);
  });

  it('leaves out cargo carriers, which would block filling in the airline for passenger flights', () => {
    expect(entries.filter(({ name }) => /\b(cargo|freight)\b/i.test(name))).toEqual([]);
  });

  it('has no duplicate entries', () => {
    const keys = entries.map(({ name, code }) => `${name.toLowerCase()}|${code}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('is sorted by name', () => {
    const names = entries.map(({ name }) => name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
  });

  it.each([
    ['UA', 'United Airlines'],
    ['DL', 'Delta Air Lines'],
    ['AA', 'American Airlines'],
    ['EK', 'Emirates'],
    ['6E', 'IndiGo Airlines'],
    ['AI', 'Air India Limited'],
    ['BA', 'British Airways'],
    ['LH', 'Lufthansa'],
  ])('includes %s as %s, so the fill-in from the flight number works for common airlines', (code, name) => {
    expect(entries).toContainEqual({ name, code });
  });

  it('lets the fill-in work for these common codes, because each is used by only one airline', () => {
    for (const code of ['UA', 'DL', 'AA', 'EK', '6E', 'AI', 'BA', 'LH']) {
      expect(entries.filter((airline) => airline.code === code), `code ${code}`).toHaveLength(1);
    }
  });
});
