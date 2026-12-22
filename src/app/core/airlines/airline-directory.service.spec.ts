import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Airline, AirlineDirectory } from './airline-directory.service';

const AIRLINES: Airline[] = [
  { name: 'United Airlines', code: 'UA' },
  { name: 'United Airways', code: '4H' },
  { name: 'China United Airlines', code: 'HR' },
  { name: 'IndiGo Airlines', code: '6E' },
  { name: 'Indigo', code: 'I9' },
  { name: 'Air India Limited', code: 'AI' },
  { name: 'Air India Express', code: 'IX' },
  { name: 'Gol Transportes Aéreos', code: 'G3' },
  { name: 'Sky Express', code: 'G3' }, // shares a code with Gol
  { name: 'Huaxia Airlines', code: 'G5' },
  { name: 'Emirates', code: 'EK' },
];

/** Lets the resource's request finish and its signal update. */
const settle = async () => {
  TestBed.tick();
  await new Promise((resolve) => setTimeout(resolve));
  TestBed.tick();
};

describe('AirlineDirectory', () => {
  let directory: AirlineDirectory;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    directory = TestBed.inject(AirlineDirectory);
    http = TestBed.inject(HttpTestingController);
  });

  const load = async (data: Airline[] = AIRLINES) => {
    await settle();
    http.expectOne('data/airlines.json').flush(data);
    await settle();
  };

  const names = (query: string, limit?: number) => directory.search(query, limit).map((airline) => airline.name);

  describe('before the list has loaded', () => {
    it('returns nothing instead of failing', () => {
      expect(directory.search('united')).toEqual([]);
      expect(directory.findByCode('UA')).toBeNull();
    });
  });

  describe('if the list fails to load', () => {
    it('keeps returning nothing, so the field still accepts typed names', async () => {
      await settle();
      http.expectOne('data/airlines.json').flush('', { status: 500, statusText: 'Server Error' });
      await settle();
      expect(directory.search('united')).toEqual([]);
    });
  });

  describe('search', () => {
    beforeEach(() => load());

    it('finds airlines by the start of the name', () => {
      expect(names('united')).toEqual(['United Airlines', 'United Airways', 'China United Airlines']);
    });

    it('ignores case and surrounding spaces', () => {
      expect(names('  UNITED ')).toEqual(names('united'));
    });

    it('ranks an exact code match first', () => {
      expect(names('ua')[0]).toBe('United Airlines');
      expect(names('6e')).toEqual(['IndiGo Airlines']);
    });

    it('matches the start of any word, not just the first', () => {
      expect(names('express')).toContain('Air India Express');
    });

    it('ignores accents, in the query and in the data', () => {
      expect(names('aereos')).toEqual(['Gol Transportes Aéreos']);
      expect(names('aéreos')).toEqual(['Gol Transportes Aéreos']);
    });

    it('does not match mid-word on one or two letters ("ua" finding "Huaxia")', () => {
      expect(names('ua')).not.toContain('Huaxia Airlines');
    });

    it('does match mid-word once three letters are typed', () => {
      expect(names('uaxi')).toContain('Huaxia Airlines');
    });

    it('sorts alphabetically within a rank, so results are predictable', () => {
      expect(names('air india')).toEqual(['Air India Express', 'Air India Limited']);
    });

    it('limits the number of suggestions', () => {
      expect(names('a', 2).length).toBeLessThanOrEqual(2);
      expect(names('united', 1)).toEqual(['United Airlines']);
    });

    it('returns nothing for an empty or whitespace query', () => {
      expect(names('')).toEqual([]);
      expect(names('   ')).toEqual([]);
    });

    it('returns nothing when nothing matches', () => {
      expect(names('xyzzy')).toEqual([]);
    });
  });

  describe('findByCode', () => {
    beforeEach(() => load());

    it('finds an airline by its two-character code, ignoring case', () => {
      expect(directory.findByCode('UA')?.name).toBe('United Airlines');
      expect(directory.findByCode('ek')?.name).toBe('Emirates');
      expect(directory.findByCode('6e')?.name).toBe('IndiGo Airlines');
    });

    it('returns null for an unknown code', () => {
      expect(directory.findByCode('ZZ')).toBeNull();
    });

    it('returns null when more than one airline uses the code, rather than guessing', () => {
      expect(directory.findByCode('G3')).toBeNull();
    });
  });
});
