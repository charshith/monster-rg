import { httpResource } from '@angular/common/http';
import { Injectable, computed } from '@angular/core';

export interface Airline {
  name: string;
  /** Two-character IATA code, the prefix of a flight number (UA in UA 1234). */
  code: string;
}

interface IndexedAirline {
  airline: Airline;
  searchName: string;
  words: string[];
}

const DEFAULT_LIMIT = 6;

/**
 * Airline names for suggestions. The list ships with the app (see
 * scripts/generate-airlines.mjs), so there's no API key, rate limit or outside
 * service that can fail. If it doesn't load, the airline field still accepts any typed name.
 */
@Injectable({ providedIn: 'root' })
export class AirlineDirectory {
  private readonly source = httpResource<Airline[]>(() => 'data/airlines.json');

  private readonly index = computed<IndexedAirline[]>(() =>
    (this.source.hasValue() ? this.source.value() : []).map((airline) => {
      const searchName = normalize(airline.name);
      return { airline, searchName, words: searchName.split(/[\s\-/]+/) };
    }),
  );

  /** Codes used by exactly one airline. Shared codes are left out, so we never guess. */
  private readonly uniqueByCode = computed(() => {
    const byCode = new Map<string, Airline | null>();
    for (const { airline } of this.index()) {
      byCode.set(airline.code, byCode.has(airline.code) ? null : airline);
    }
    return byCode;
  });

  /** Best matches first: exact code, then name prefix, then word prefix, then anywhere in the name. */
  search(query: string, limit = DEFAULT_LIMIT): Airline[] {
    const term = normalize(query);
    if (!term) {
      return [];
    }

    const code = term.toUpperCase();
    return this.index()
      .flatMap((entry) => {
        const rank = rankMatch(entry, term, code);
        return rank === null ? [] : [{ airline: entry.airline, rank }];
      })
      // Alphabetical within a rank, which is predictable and puts "Lufthansa" before "Lufthansa CityLine".
      .sort((a, b) => a.rank - b.rank || a.airline.name.localeCompare(b.airline.name))
      .slice(0, limit)
      .map(({ airline }) => airline);
  }

  findByCode(code: string): Airline | null {
    return this.uniqueByCode().get(code.toUpperCase()) ?? null;
  }
}

function rankMatch({ airline, searchName, words }: IndexedAirline, term: string, code: string): number | null {
  if (airline.code === code) return 0;
  if (searchName.startsWith(term)) return 1;
  if (words.some((word) => word.startsWith(term))) return 2;
  // Matching mid-word on one or two letters is mostly noise ("ua" would find "Huaxia").
  if (term.length >= 3 && searchName.includes(term)) return 3;
  return null;
}

/** Lower-case and strip accents, so "gol transportes aereos" finds "Gol Transportes Aéreos". */
function normalize(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
}
