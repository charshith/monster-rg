// The Firestore calls for a guest's pickups, as plain functions with no Angular in them.
//
// They are separate from FirestorePickupClient so the emulator tests (tests/rules) can run exactly the code the
// app runs against the real security rules. Imports of types use "import type", so Node can run this file directly.

import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import type { DocumentData, DocumentSnapshot, Firestore } from 'firebase/firestore';
import type { FlightInfoPayload } from '../flight/flight-info.model';
import type { Pickup } from './pickup.model';

const pickupsOf = (db: Firestore, uid: string) => collection(db, 'users', uid, 'pickups');

/** Newest first, by when each was last sent or updated. */
export async function listPickups(db: Firestore, uid: string): Promise<Pickup[]> {
  const snapshot = await getDocs(query(pickupsOf(db, uid), orderBy('updatedAt', 'desc')));
  return snapshot.docs.flatMap((document) => toPickup(document) ?? []);
}

export async function getPickup(db: Firestore, uid: string, id: string): Promise<Pickup | null> {
  return toPickup(await getDoc(doc(pickupsOf(db, uid), id)));
}

/** Returns the new pickup's id. Both timestamps are set by the server, which the rules insist on. */
export async function createPickup(db: Firestore, uid: string, payload: FlightInfoPayload, utcOffsetMinutes?: number): Promise<string> {
  const created = await addDoc(pickupsOf(db, uid), {
    ...payload,
    ...(utcOffsetMinutes !== undefined && { utcOffsetMinutes }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return created.id;
}

/** Overwrites the details and bumps updatedAt. createdAt is left alone, which the rules insist on. */
export async function updatePickup(
  db: Firestore,
  uid: string,
  id: string,
  payload: FlightInfoPayload,
  utcOffsetMinutes?: number,
): Promise<void> {
  await updateDoc(doc(pickupsOf(db, uid), id), {
    ...payload,
    ...(utcOffsetMinutes !== undefined && { utcOffsetMinutes }),
    // Notes that were cleared must be removed, not left behind.
    comments: payload.comments ?? deleteField(),
    updatedAt: serverTimestamp(),
  });
}

export async function removePickup(db: Firestore, uid: string, id: string): Promise<void> {
  await deleteDoc(doc(pickupsOf(db, uid), id));
}

/** Turns a stored document into a Pickup. A document that doesn't look right is skipped instead of breaking the list. */
export function toPickup(snapshot: DocumentSnapshot<DocumentData>): Pickup | null {
  // "estimate" gives a usable time for a write that hasn't reached the server yet.
  const data = snapshot.data({ serverTimestamps: 'estimate' });
  if (!data) {
    return null;
  }

  const { airline, arrivalDate, arrivalTime, flightNumber, numOfGuests, comments, utcOffsetMinutes, createdAt, updatedAt } = data;
  const valid =
    [airline, arrivalDate, arrivalTime, flightNumber].every((value) => typeof value === 'string') &&
    typeof numOfGuests === 'number' &&
    createdAt instanceof Timestamp &&
    updatedAt instanceof Timestamp;
  if (!valid) {
    return null;
  }

  return {
    id: snapshot.id,
    payload: {
      airline,
      arrivalDate,
      arrivalTime,
      flightNumber,
      numOfGuests,
      ...(typeof comments === 'string' && comments !== '' && { comments }),
    },
    createdAt: createdAt.toDate().toISOString(),
    updatedAt: updatedAt.toDate().toISOString(),
    ...(Number.isInteger(utcOffsetMinutes) && { utcOffsetMinutes }),
  };
}
