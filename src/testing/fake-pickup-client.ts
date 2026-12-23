import { FlightInfoPayload } from '../app/core/flight/flight-info.model';
import { Pickup } from '../app/core/pickups/pickup.model';

/**
 * An in-memory stand-in for FirestorePickupClient, so specs run PickupService (the real logic) without Firebase.
 * Provide it with { provide: FirestorePickupClient, useValue: fake }. Test-only: excluded from the app build.
 */
export class FakePickupClient {
  /** Keyed by "uid/pickupId". */
  readonly store = new Map<string, Pickup>();
  /** Set a method name to make that call fail, to test what the app does when Firestore is down. */
  readonly failing = new Set<'list' | 'get' | 'create' | 'update' | 'remove'>();
  /** Everything written, in order, so a test can see exactly what would have gone to Firestore. */
  readonly writes: { type: 'create' | 'update' | 'remove'; uid: string; id: string; payload?: FlightInfoPayload; utcOffsetMinutes?: number }[] = [];

  private counter = 0;
  /** Each write gets a later time than the last, so "newest first" is predictable. */
  private clock = Date.parse('2026-12-20T10:00:00Z');

  async list(uid: string): Promise<Pickup[]> {
    this.maybeFail('list');
    return [...this.store.entries()]
      .filter(([key]) => key.startsWith(`${uid}/`))
      .map(([, pickup]) => pickup)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(uid: string, id: string): Promise<Pickup | null> {
    this.maybeFail('get');
    return this.store.get(`${uid}/${id}`) ?? null;
  }

  async create(uid: string, payload: FlightInfoPayload, utcOffsetMinutes?: number): Promise<string> {
    this.maybeFail('create');
    const id = `pickup-${++this.counter}`;
    const now = this.tick();
    this.store.set(`${uid}/${id}`, { id, payload, createdAt: now, updatedAt: now, ...(utcOffsetMinutes !== undefined && { utcOffsetMinutes }) });
    this.writes.push({ type: 'create', uid, id, payload, utcOffsetMinutes });
    return id;
  }

  async update(uid: string, id: string, payload: FlightInfoPayload, utcOffsetMinutes?: number): Promise<void> {
    this.maybeFail('update');
    const existing = this.store.get(`${uid}/${id}`);
    if (!existing) {
      throw new Error('No such pickup.');
    }
    this.store.set(`${uid}/${id}`, { ...existing, payload, updatedAt: this.tick(), ...(utcOffsetMinutes !== undefined && { utcOffsetMinutes }) });
    this.writes.push({ type: 'update', uid, id, payload, utcOffsetMinutes });
  }

  async remove(uid: string, id: string): Promise<void> {
    this.maybeFail('remove');
    this.store.delete(`${uid}/${id}`);
    this.writes.push({ type: 'remove', uid, id });
  }

  /** Puts a pickup straight into the store, as if it had been sent on an earlier visit. */
  seed(uid: string, payload: FlightInfoPayload, id = `seed-${++this.counter}`, utcOffsetMinutes?: number): Pickup {
    const now = this.tick();
    const pickup: Pickup = { id, payload, createdAt: now, updatedAt: now, ...(utcOffsetMinutes !== undefined && { utcOffsetMinutes }) };
    this.store.set(`${uid}/${id}`, pickup);
    return pickup;
  }

  private tick(): string {
    this.clock += 60_000;
    return new Date(this.clock).toISOString();
  }

  private maybeFail(method: 'list' | 'get' | 'create' | 'update' | 'remove'): void {
    if (this.failing.has(method)) {
      throw new Error(`Firestore ${method} failed.`);
    }
  }
}
