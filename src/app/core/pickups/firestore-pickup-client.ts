import { Injectable, inject } from '@angular/core';
import { getFirestore } from 'firebase/firestore';
import { FlightInfoPayload } from '../flight/flight-info.model';
import { FIREBASE_APP } from '../firebase/firebase-app';
import { Pickup } from './pickup.model';
import { createPickup, getPickup, listPickups, removePickup, updatePickup } from './pickup-store';

/**
 * Connects the pickup store to the app's Firestore. A guest's pickups live at users/{uid}/pickups/{id}, and
 * firestore.rules lets each guest read and write only their own.
 *
 * It holds no logic of its own, so specs fake it through TestBed (as AuthService fakes FirebaseAuthClient).
 * The calls themselves are in pickup-store.ts, which the emulator tests run against the real rules.
 */
@Injectable({ providedIn: 'root' })
export class FirestorePickupClient {
  private readonly db = getFirestore(inject(FIREBASE_APP));

  list(uid: string): Promise<Pickup[]> {
    return listPickups(this.db, uid);
  }

  get(uid: string, id: string): Promise<Pickup | null> {
    return getPickup(this.db, uid, id);
  }

  create(uid: string, payload: FlightInfoPayload, utcOffsetMinutes?: number): Promise<string> {
    return createPickup(this.db, uid, payload, utcOffsetMinutes);
  }

  update(uid: string, id: string, payload: FlightInfoPayload, utcOffsetMinutes?: number): Promise<void> {
    return updatePickup(this.db, uid, id, payload, utcOffsetMinutes);
  }

  remove(uid: string, id: string): Promise<void> {
    return removePickup(this.db, uid, id);
  }
}
