// Runs the app's real Firestore code (src/app/core/pickups/pickup-store.ts) against firestore.rules in the emulator,
// with documents produced by the real form-cleaning function. If the app and the rules ever disagree, this fails.
//
//   npm run test:rules

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, doc, setDoc } from 'firebase/firestore';
import { toPayload } from '../../src/app/features/flight-details/flight-answers.ts';
import {
  createPickup,
  getPickup,
  listPickups,
  removePickup,
  updatePickup,
} from '../../src/app/core/pickups/pickup-store.ts';

const ALICE = 'alice';
const BOB = 'bob';

/** What the form holds, before it is cleaned up for sending. */
const typed = (overrides = {}) => ({
  airline: '  United Airlines ',
  flightNumber: 'ua 1234',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  numOfGuests: 2,
  comments: '  Child seat please ',
  ...overrides,
});

let env;

before(async () => {
  // Its own project, so this file and firestore.rules.test.mjs can run side by side without clearing each other's data.
  env = await initializeTestEnvironment({
    projectId: 'demo-monster-store',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid) => env.authenticatedContext(uid).firestore();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('creating', () => {
  it('saves what the form sends, and reads it back the same', async () => {
    const payload = toPayload(typed());
    const id = await createPickup(as(ALICE), ALICE, payload);

    const saved = await getPickup(as(ALICE), ALICE, id);
    assert.deepEqual(saved.payload, payload);
    assert.equal(saved.payload.flightNumber, 'UA1234');
    assert.equal(saved.payload.airline, 'United Airlines');
    assert.equal(saved.payload.comments, 'Child seat please');
  });

  it('stamps both times with the server clock, as ISO strings, equal on creation', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    const saved = await getPickup(as(ALICE), ALICE, id);

    assert.match(saved.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(saved.createdAt, saved.updatedAt);
    assert.ok(Math.abs(Date.parse(saved.createdAt) - Date.now()) < 60_000);
  });

  it('saves a pickup with no notes', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed({ comments: '   ' })));
    const saved = await getPickup(as(ALICE), ALICE, id);
    assert.equal('comments' in saved.payload, false);
  });

  it('stores and returns the time zone the arrival was entered in, and replaces it on update', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()), 330);
    assert.equal((await getPickup(as(ALICE), ALICE, id)).utcOffsetMinutes, 330);
    await updatePickup(as(ALICE), ALICE, id, toPayload(typed()), -360);
    assert.equal((await getPickup(as(ALICE), ALICE, id)).utcOffsetMinutes, -360);
  });
  it('leaves the zone off a pickup saved without one', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    assert.equal('utcOffsetMinutes' in (await getPickup(as(ALICE), ALICE, id)), false);
  });
  it('gives every pickup its own id', async () => {
    const a = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    const b = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    assert.notEqual(a, b);
  });

  for (const flightNumber of ['UA1', 'ua 1', '6E 2041', 'u2 1234', 'AA100A', 'BA 9999Z']) {
    it(`accepts the flight number ${JSON.stringify(flightNumber)}, which the form accepts`, async () => {
      await createPickup(as(ALICE), ALICE, toPayload(typed({ flightNumber })));
    });
  }

  it('accepts the largest values the form allows, so the rules are never stricter than the form', async () => {
    const payload = toPayload(typed({ airline: 'A'.repeat(60), numOfGuests: 20, comments: 'x'.repeat(500) }));
    await createPickup(as(ALICE), ALICE, payload);
  });

  it("is refused in someone else's list", async () => {
    await assert.rejects(createPickup(as(BOB), ALICE, toPayload(typed())), /permission/i);
  });
});

describe('updating', () => {
  it('changes the details in place, keeps when it was first sent, and moves the update time on', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    const before = await getPickup(as(ALICE), ALICE, id);

    await wait(20);
    await updatePickup(as(ALICE), ALICE, id, toPayload(typed({ numOfGuests: 6, arrivalTime: '18:45' })));
    const after = await getPickup(as(ALICE), ALICE, id);

    assert.equal(after.payload.numOfGuests, 6);
    assert.equal(after.payload.arrivalTime, '18:45');
    assert.equal(after.createdAt, before.createdAt);
    assert.ok(Date.parse(after.updatedAt) > Date.parse(before.updatedAt));
  });

  it('removes the notes when the guest clears them, instead of leaving the old ones behind', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed({ comments: 'Child seat' })));
    await updatePickup(as(ALICE), ALICE, id, toPayload(typed({ comments: '' })));
    const after = await getPickup(as(ALICE), ALICE, id);
    assert.equal('comments' in after.payload, false);
  });

  it('keeps the notes when they are unchanged', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed({ comments: 'Child seat' })));
    await updatePickup(as(ALICE), ALICE, id, toPayload(typed({ comments: 'Child seat', numOfGuests: 3 })));
    assert.equal((await getPickup(as(ALICE), ALICE, id)).payload.comments, 'Child seat');
  });

  it("is refused on someone else's pickup", async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    await assert.rejects(updatePickup(as(BOB), ALICE, id, toPayload(typed({ numOfGuests: 9 }))), /permission/i);
  });
});

describe('listing', () => {
  it('lists newest first, by last update, so a pickup that was just changed comes first', async () => {
    const first = await createPickup(as(ALICE), ALICE, toPayload(typed({ flightNumber: 'UA1111' })));
    await wait(20);
    const second = await createPickup(as(ALICE), ALICE, toPayload(typed({ flightNumber: 'DL2222' })));
    assert.deepEqual((await listPickups(as(ALICE), ALICE)).map((p) => p.id), [second, first]);

    await wait(20);
    await updatePickup(as(ALICE), ALICE, first, toPayload(typed({ flightNumber: 'UA1111', numOfGuests: 4 })));
    assert.deepEqual((await listPickups(as(ALICE), ALICE)).map((p) => p.id), [first, second]);
  });

  it('is empty for a guest with no pickups', async () => {
    assert.deepEqual(await listPickups(as(ALICE), ALICE), []);
  });

  it("is refused for someone else's list", async () => {
    await createPickup(as(ALICE), ALICE, toPayload(typed()));
    await assert.rejects(listPickups(as(BOB), ALICE), /permission/i);
  });

  it('skips a document that does not look like a pickup, instead of failing the whole list', async () => {
    const good = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    await env.withSecurityRulesDisabled(async (context) => {
      const at = Timestamp.now();
      await setDoc(doc(context.firestore(), 'users', ALICE, 'pickups', 'broken'), { airline: 5, updatedAt: at });
    });
    assert.deepEqual((await listPickups(as(ALICE), ALICE)).map((p) => p.id), [good]);
  });

  it("returns nothing for another guest's pickup by id", async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    await assertFails(getPickup(as(BOB), ALICE, id));
  });
});

describe('removing', () => {
  it('takes the pickup off the list', async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    await removePickup(as(ALICE), ALICE, id);
    assert.equal(await getPickup(as(ALICE), ALICE, id), null);
    assert.deepEqual(await listPickups(as(ALICE), ALICE), []);
  });

  it("is refused on someone else's pickup, which stays where it was", async () => {
    const id = await createPickup(as(ALICE), ALICE, toPayload(typed()));
    await assert.rejects(removePickup(as(BOB), ALICE, id), /permission/i);
    assert.notEqual(await getPickup(as(ALICE), ALICE, id), null);
  });
});
