// Tests firestore.rules against the Firestore emulator.
//
//   npm run test:rules
//
// Needs Java (the emulator is a Java program) but no Firebase login: the "demo-" project name keeps it offline.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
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
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const ALICE = 'alice';
const BOB = 'bob';

/** A pickup as the app writes it, minus the two timestamps. */
const details = (overrides = {}) => ({
  airline: 'United Airlines',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  flightNumber: 'UA1234',
  numOfGuests: 2,
  comments: 'Child seat please',
  ...overrides,
});

const created = (overrides = {}) => ({ ...details(overrides), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-monster',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid) => env.authenticatedContext(uid).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();
const pickups = (db, uid) => collection(db, 'users', uid, 'pickups');
const pickup = (db, uid, id) => doc(db, 'users', uid, 'pickups', id);

/** Puts a pickup in place without going through the rules, so a test can start from an existing one. */
async function seed(uid, id, overrides = {}) {
  await env.withSecurityRulesDisabled(async (context) => {
    const at = Timestamp.fromDate(new Date('2026-12-01T10:00:00Z'));
    await setDoc(pickup(context.firestore(), uid, id), { ...details(overrides), createdAt: at, updatedAt: at });
  });
}

describe('reading', () => {
  it('lets a guest read their own pickup', async () => {
    await seed(ALICE, 'p1');
    await assertSucceeds(getDoc(pickup(as(ALICE), ALICE, 'p1')));
  });

  it('lets a guest list their own pickups, newest first', async () => {
    await seed(ALICE, 'p1');
    await assertSucceeds(getDocs(query(pickups(as(ALICE), ALICE), orderBy('updatedAt', 'desc'))));
  });

  it("does not let a guest read someone else's pickup", async () => {
    await seed(ALICE, 'p1');
    await assertFails(getDoc(pickup(as(BOB), ALICE, 'p1')));
  });

  it("does not let a guest list someone else's pickups", async () => {
    await seed(ALICE, 'p1');
    await assertFails(getDocs(pickups(as(BOB), ALICE)));
  });

  it('does not let anyone who is signed out read anything', async () => {
    await seed(ALICE, 'p1');
    await assertFails(getDoc(pickup(signedOut(), ALICE, 'p1')));
    await assertFails(getDocs(pickups(signedOut(), ALICE)));
  });
});

describe('creating', () => {
  it('lets a guest add a pickup to their own list', async () => {
    await assertSucceeds(addDoc(pickups(as(ALICE), ALICE), created()));
  });

  it('accepts a pickup with no notes', async () => {
    const { comments: _notes, ...withoutNotes } = created();
    await assertSucceeds(addDoc(pickups(as(ALICE), ALICE), withoutNotes));
  });

  it("does not let a guest add to someone else's list", async () => {
    await assertFails(addDoc(pickups(as(BOB), ALICE), created()));
  });

  it('does not let anyone who is signed out add anything', async () => {
    await assertFails(addDoc(pickups(signedOut(), ALICE), created()));
  });

  it("does not let a guest back-date their history with their own clock", async () => {
    const yesterday = Timestamp.fromDate(new Date(Date.now() - 24 * 3600 * 1000));
    await assertFails(addDoc(pickups(as(ALICE), ALICE), { ...details(), createdAt: yesterday, updatedAt: yesterday }));
  });

  it('needs both timestamps to be the server time', async () => {
    await assertFails(addDoc(pickups(as(ALICE), ALICE), { ...details(), createdAt: serverTimestamp(), updatedAt: Timestamp.now() }));
  });

  // node:test has no it.each, so the invalid shapes are looped over below.
  const rejected = {
    'an unknown field': { extra: 'surprise' },
    'a missing airline': { airline: undefined },
    'an empty airline': { airline: '' },
    'an airline over 60 characters': { airline: 'A'.repeat(61) },
    'a flight number that is too short': { flightNumber: 'U1' },
    'a flight number that is too long': { flightNumber: 'UA1234567' },
    'a date in the wrong format': { arrivalDate: '10/01/2027' },
    'a time in the wrong format': { arrivalTime: '2:30 PM' },
    'zero guests': { numOfGuests: 0 },
    'more than 20 guests': { numOfGuests: 21 },
    'half a guest': { numOfGuests: 2.5 },
    'guests as text': { numOfGuests: '2' },
    'notes over 500 characters': { comments: 'x'.repeat(501) },
    'notes that are not text': { comments: 42 },
    'a time zone offset as text': { utcOffsetMinutes: '330' },
    'a fractional time zone offset': { utcOffsetMinutes: 5.5 },
    'a time zone offset beyond UTC+14': { utcOffsetMinutes: 841 },
    'a time zone offset beyond UTC-14': { utcOffsetMinutes: -841 },
  };

  for (const [what, change] of Object.entries(rejected)) {
    it(`rejects ${what}`, async () => {
      const data = created(change);
      for (const key of Object.keys(data)) {
        if (data[key] === undefined) delete data[key];
      }
      await assertFails(addDoc(pickups(as(ALICE), ALICE), data));
    });
  }

  it('accepts a time zone offset at either extreme, or none at all', async () => {
    await assertSucceeds(addDoc(pickups(as(ALICE), ALICE), created({ utcOffsetMinutes: 840 })));
    await assertSucceeds(addDoc(pickups(as(ALICE), ALICE), created({ utcOffsetMinutes: -840 })));
    await assertSucceeds(addDoc(pickups(as(ALICE), ALICE), created({ utcOffsetMinutes: 0 })));
    await assertSucceeds(addDoc(pickups(as(ALICE), ALICE), created()));
  });
  it('accepts the largest values the form allows', async () => {
    await assertSucceeds(
      addDoc(pickups(as(ALICE), ALICE), created({ airline: 'A'.repeat(60), numOfGuests: 20, comments: 'x'.repeat(500) })),
    );
  });
});

describe('updating', () => {
  it("lets a guest change their own pickup, keeping when it was first sent", async () => {
    await seed(ALICE, 'p1');
    await assertSucceeds(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { numOfGuests: 4, updatedAt: serverTimestamp() }));
  });

  it('lets a guest clear their notes', async () => {
    await seed(ALICE, 'p1');
    await assertSucceeds(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { comments: deleteField(), updatedAt: serverTimestamp() }));
  });

  it('does not let a guest rewrite when the pickup was first sent', async () => {
    await seed(ALICE, 'p1');
    await assertFails(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });

  it('needs updatedAt to move to the server time', async () => {
    await seed(ALICE, 'p1');
    await assertFails(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { numOfGuests: 4 })); // updatedAt untouched
    await assertFails(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { numOfGuests: 4, updatedAt: Timestamp.now() }));
  });

  it('still checks the details on an update', async () => {
    await seed(ALICE, 'p1');
    await assertFails(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { numOfGuests: 99, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(pickup(as(ALICE), ALICE, 'p1'), { extra: 'x', updatedAt: serverTimestamp() }));
  });

  it("does not let a guest change someone else's pickup", async () => {
    await seed(ALICE, 'p1');
    await assertFails(updateDoc(pickup(as(BOB), ALICE, 'p1'), { numOfGuests: 4, updatedAt: serverTimestamp() }));
  });

  it('does not let anyone who is signed out change a pickup', async () => {
    await seed(ALICE, 'p1');
    await assertFails(updateDoc(pickup(signedOut(), ALICE, 'p1'), { numOfGuests: 4, updatedAt: serverTimestamp() }));
  });
});

describe('removing', () => {
  it('lets a guest remove their own pickup', async () => {
    await seed(ALICE, 'p1');
    await assertSucceeds(deleteDoc(pickup(as(ALICE), ALICE, 'p1')));
  });

  it("does not let a guest remove someone else's pickup", async () => {
    await seed(ALICE, 'p1');
    await assertFails(deleteDoc(pickup(as(BOB), ALICE, 'p1')));
    await env.withSecurityRulesDisabled(async (context) => {
      assert.equal((await getDoc(pickup(context.firestore(), ALICE, 'p1'))).exists(), true);
    });
  });

  it('does not let anyone who is signed out remove a pickup', async () => {
    await seed(ALICE, 'p1');
    await assertFails(deleteDoc(pickup(signedOut(), ALICE, 'p1')));
  });
});

describe('everything else is closed', () => {
  it("has no other readable or writable place, even for the guest's own id", async () => {
    const db = as(ALICE);
    await assertFails(getDoc(doc(db, 'users', ALICE)));
    await assertFails(setDoc(doc(db, 'users', ALICE), { name: 'Alice' }));
    await assertFails(setDoc(doc(db, 'users', ALICE, 'other', 'x'), { a: 1 }));
    await assertFails(setDoc(doc(db, 'pickups', 'x'), details()));
    await assertFails(getDoc(doc(db, 'flightLookupCache', 'UA1234_2027-01-10')));
    await assertFails(getDoc(doc(db, 'rateLimits', ALICE)));
  });
});
