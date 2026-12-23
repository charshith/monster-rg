import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { FlightInfoPayload } from '../flight/flight-info.model';
import { FirestorePickupClient } from './firestore-pickup-client';
import { Pickup, currentUtcOffsetMinutes, isSameFlight } from './pickup.model';

/**
 * Firestore doesn't fail when it can't reach the database (offline, or the database was never created): it keeps
 * retrying and the promise never settles. Everything here gives up after a while, so the page never waits forever.
 */
const READ_TIMEOUT_MS = 5000;
const SAVE_TIMEOUT_MS = 8000;
/** Checking for a repeat happens while the guest waits to send, so it gets less time. */
const DUPLICATE_CHECK_TIMEOUT_MS = 3000;

/**
 * The guest's history of pickups. Everything here is scoped to the signed-in guest, and the Firestore
 * rules enforce the same on the server, so this is a convenience and not the only protection.
 */
@Injectable({ providedIn: 'root' })
export class PickupService {
  private readonly client = inject(FirestorePickupClient);
  private readonly auth = inject(AuthService);

  /** Newest first. */
  async list(timeoutMs = READ_TIMEOUT_MS): Promise<Pickup[]> {
    const pickups = await withTimeout(this.client.list(this.uid()), timeoutMs);
    // The query already orders them. Sorting again keeps the promise even if the data source changes.
    return [...pickups].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async latest(): Promise<Pickup | null> {
    return (await this.list())[0] ?? null;
  }

  async get(id: string): Promise<Pickup | null> {
    return withTimeout(this.client.get(this.uid(), id), READ_TIMEOUT_MS);
  }

  /**
   * Records a pickup that was just sent. With `existing`, that pickup is updated in place (its id and createdAt
   * are kept). Without it, a new pickup is created. A pickup with no id was never saved, so it can only be created.
   */
  async save(payload: FlightInfoPayload, existing?: Pickup | null): Promise<Pickup> {
    const uid = this.uid();
    const now = new Date().toISOString();

    if (existing?.id) {
      // An arrival time that wasn't touched keeps the zone it was written in, even if the guest is elsewhere now.
      const sameArrival = existing.payload.arrivalDate === payload.arrivalDate && existing.payload.arrivalTime === payload.arrivalTime;
      const utcOffsetMinutes = sameArrival && existing.utcOffsetMinutes !== undefined ? existing.utcOffsetMinutes : currentUtcOffsetMinutes();
      await withTimeout(this.client.update(uid, existing.id, payload, utcOffsetMinutes), SAVE_TIMEOUT_MS);
      return { id: existing.id, payload, createdAt: existing.createdAt, updatedAt: now, utcOffsetMinutes };
    }

    const utcOffsetMinutes = currentUtcOffsetMinutes();
    const id = await withTimeout(this.client.create(uid, payload, utcOffsetMinutes), SAVE_TIMEOUT_MS);
    return { id, payload, createdAt: now, updatedAt: now, utcOffsetMinutes };
  }

  /** Removes it from the guest's list. The resort already has the details, so this does not cancel the pickup. */
  async remove(id: string): Promise<void> {
    await this.client.remove(this.uid(), id);
  }

  /** An earlier pickup for the same flight on the same day, if any. `ignoreId` skips the one being updated. */
  async findDuplicate(payload: FlightInfoPayload, ignoreId?: string): Promise<Pickup | null> {
    const pickups = await this.list(DUPLICATE_CHECK_TIMEOUT_MS);
    return pickups.find((pickup) => pickup.id !== ignoreId && isSameFlight(pickup.payload, payload)) ?? null;
  }

  private uid(): string {
    const uid = this.auth.uid();
    if (!uid) {
      throw new Error('Not signed in.');
    }
    return uid;
  }
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Firestore did not answer in time.')), timeoutMs);
    work.then(
      (value) => (clearTimeout(timer), resolve(value)),
      (error: unknown) => (clearTimeout(timer), reject(error)),
    );
  });
}
