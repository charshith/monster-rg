import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakePickupClient } from '../../../testing/fake-pickup-client';
import { AuthService } from '../auth/auth.service';
import { FlightInfoPayload } from '../flight/flight-info.model';
import { FirestorePickupClient } from './firestore-pickup-client';
import { Pickup, currentUtcOffsetMinutes, isPickupEditable, isSameFlight } from './pickup.model';
import { PickupService } from './pickup.service';

const UA1234: FlightInfoPayload = {
  airline: 'United Airlines',
  arrivalDate: '2027-01-10',
  arrivalTime: '14:30',
  flightNumber: 'UA1234',
  numOfGuests: 2,
  comments: 'Child seat please',
};
const DL55: FlightInfoPayload = { ...UA1234, airline: 'Delta Air Lines', flightNumber: 'DL55', arrivalDate: '2027-02-01' };

describe('PickupService', () => {
  const uid = signal<string | null>('alice');
  let client: FakePickupClient;
  let service: PickupService;

  beforeEach(() => {
    uid.set('alice');
    client = new FakePickupClient();
    TestBed.configureTestingModule({
      providers: [
        { provide: FirestorePickupClient, useValue: client },
        { provide: AuthService, useValue: { uid } },
      ],
    });
    service = TestBed.inject(PickupService);
  });

  describe('saving', () => {
    it('adds a new pickup to the guest\'s own list', async () => {
      const saved = await service.save(UA1234);

      expect(saved.id).toBeTruthy();
      expect(saved.payload).toEqual(UA1234);
      expect(saved.createdAt).toBe(saved.updatedAt);
      expect(client.writes).toEqual([
        { type: 'create', uid: 'alice', id: saved.id, payload: UA1234, utcOffsetMinutes: currentUtcOffsetMinutes() },
      ]);
    });

    it("records the time zone the guest is in, so the arrival time can be read the same way later", async () => {
      const saved = await service.save(UA1234);
      expect(saved.utcOffsetMinutes).toBe(currentUtcOffsetMinutes());
      expect((await service.get(saved.id))?.utcOffsetMinutes).toBe(currentUtcOffsetMinutes());
    });

    it('keeps the original zone when an update leaves the arrival time alone', async () => {
      const original = client.seed('alice', UA1234, 'ist-pickup', 330);
      const updated = await service.save({ ...UA1234, numOfGuests: 5 }, original);
      expect(updated.utcOffsetMinutes).toBe(330);
      expect(client.store.get('alice/ist-pickup')?.utcOffsetMinutes).toBe(330);
    });

    it("uses the guest's current zone when an update changes the arrival time", async () => {
      const original = client.seed('alice', UA1234, 'ist-pickup', 330);
      const updated = await service.save({ ...UA1234, arrivalTime: '23:15' }, original);
      expect(updated.utcOffsetMinutes).toBe(currentUtcOffsetMinutes());
    });

    it("uses the guest's current zone to update an older pickup that has no zone recorded", async () => {
      const older = client.seed('alice', UA1234, 'old-pickup');
      const updated = await service.save({ ...UA1234, numOfGuests: 5 }, older);
      expect(updated.utcOffsetMinutes).toBe(currentUtcOffsetMinutes());
    });

    it('gives every new flight its own id', async () => {
      const first = await service.save(UA1234);
      const second = await service.save(DL55);
      expect(first.id).not.toBe(second.id);
      expect(client.store.size).toBe(2);
    });

    it('updates the same pickup in place, keeping its id and when it was first sent', async () => {
      const first = await service.save(UA1234);
      const changed = { ...UA1234, numOfGuests: 4 };
      const updated = await service.save(changed, first);

      expect(updated.id).toBe(first.id);
      expect(updated.createdAt).toBe(first.createdAt);
      expect(updated.updatedAt >= first.updatedAt).toBe(true);
      expect(updated.payload.numOfGuests).toBe(4);
      expect(client.store.size).toBe(1);
      expect(client.writes.map((write) => write.type)).toEqual(['create', 'update']);
    });

    it('creates a new pickup when the earlier one has no id, because it was never saved', async () => {
      const neverSaved: Pickup = { id: '', payload: UA1234, createdAt: 'x', updatedAt: 'x' };
      const saved = await service.save(UA1234, neverSaved);
      expect(saved.id).toBeTruthy();
      expect(client.writes.map((write) => write.type)).toEqual(['create']);
    });

    it('passes the failure on, so the caller can tell the guest it was not saved', async () => {
      client.failing.add('create');
      await expect(service.save(UA1234)).rejects.toThrow('Firestore create failed');
    });

    it('gives up if Firestore does not answer, instead of leaving the guest waiting', async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(client, 'create').mockReturnValue(new Promise(() => undefined)); // never settles, like being offline
        const result = service.save(UA1234);
        const outcome = expect(result).rejects.toThrow('did not answer in time');
        await vi.advanceTimersByTimeAsync(8000);
        await outcome;
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('when Firestore never answers (offline, or the database was never created)', () => {
    /** Runs a call that never settles, then lets the clock run past its limit. */
    async function neverAnswers(method: 'list' | 'get' | 'create', call: () => Promise<unknown>, ms: number) {
      vi.useFakeTimers();
      try {
        vi.spyOn(client, method).mockReturnValue(new Promise(() => undefined) as never);
        const outcome = expect(call()).rejects.toThrow('did not answer in time');
        await vi.advanceTimersByTimeAsync(ms - 1);
        await vi.advanceTimersByTimeAsync(1);
        await outcome;
      } finally {
        vi.useRealTimers();
      }
    }

    it('gives up listing after 5 seconds, so the page can carry on without the history', async () => {
      await neverAnswers('list', () => service.list(), 5000);
    });

    it('gives up on the latest pickup after 5 seconds too', async () => {
      await neverAnswers('list', () => service.latest(), 5000);
    });

    it('gives up fetching one pickup after 5 seconds', async () => {
      await neverAnswers('get', () => service.get('p1'), 5000);
    });

    it('gives the check for a repeated flight only 3 seconds, since the guest is waiting to send', async () => {
      await neverAnswers('list', () => service.findDuplicate(UA1234), 3000);
    });

    it('does not give up early on a slow but working answer', async () => {
      vi.useFakeTimers();
      try {
        client.seed('alice', UA1234);
        const real = client.list.bind(client);
        vi.spyOn(client, 'list').mockImplementation(
          (id) => new Promise((resolve) => setTimeout(() => resolve(real(id)), 4000)),
        );
        const result = service.list();
        await vi.advanceTimersByTimeAsync(4000);
        expect(await result).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('listing', () => {
    it('lists newest first, by when each was last sent or updated', async () => {
      const first = await service.save(UA1234);
      const second = await service.save(DL55);
      await service.save({ ...UA1234, numOfGuests: 9 }, first); // touching the first one makes it the newest

      const ids = (await service.list()).map((pickup) => pickup.id);
      expect(ids).toEqual([first.id, second.id]);
    });

    it('returns the latest, or null when there are none', async () => {
      expect(await service.latest()).toBeNull();
      await service.save(UA1234);
      const second = await service.save(DL55);
      expect((await service.latest())?.id).toBe(second.id);
    });

    it("only ever lists the signed-in guest's own pickups", async () => {
      client.seed('bob', DL55);
      await service.save(UA1234);
      expect((await service.list()).map((pickup) => pickup.payload.flightNumber)).toEqual(['UA1234']);
    });
  });

  describe('getting and removing', () => {
    it('gets one pickup by id', async () => {
      const saved = await service.save(UA1234);
      expect((await service.get(saved.id))?.payload.flightNumber).toBe('UA1234');
      expect(await service.get('nope')).toBeNull();
    });

    it("cannot reach another guest's pickup by its id", async () => {
      const bobs = client.seed('bob', DL55, 'bobs-pickup');
      expect(await service.get(bobs.id)).toBeNull();
    });

    it('removes a pickup from the list', async () => {
      const saved = await service.save(UA1234);
      await service.remove(saved.id);
      expect(await service.list()).toEqual([]);
      expect(client.writes.at(-1)).toMatchObject({ type: 'remove', uid: 'alice', id: saved.id });
    });
  });

  describe('finding a repeated flight', () => {
    it('finds an earlier pickup for the same flight on the same day', async () => {
      const saved = await service.save(UA1234);
      const found = await service.findDuplicate({ ...UA1234, numOfGuests: 7, arrivalTime: '09:00' });
      expect(found?.id).toBe(saved.id);
    });

    it.each([
      ['another flight number', { ...UA1234, flightNumber: 'UA9999' }],
      ['another day', { ...UA1234, arrivalDate: '2027-01-11' }],
    ])('does not count %s as a repeat', async (_what, payload) => {
      await service.save(UA1234);
      expect(await service.findDuplicate(payload)).toBeNull();
    });

    it('ignores the pickup that is being updated, so it never matches itself', async () => {
      const saved = await service.save(UA1234);
      expect(await service.findDuplicate(UA1234, saved.id)).toBeNull();
    });

    it("does not match another guest's pickup", async () => {
      client.seed('bob', UA1234);
      expect(await service.findDuplicate(UA1234)).toBeNull();
    });
  });

  describe('when nobody is signed in', () => {
    it('refuses to read or write, instead of touching someone else\'s data', async () => {
      uid.set(null);
      await expect(service.list()).rejects.toThrow('Not signed in');
      await expect(service.save(UA1234)).rejects.toThrow('Not signed in');
      await expect(service.remove('x')).rejects.toThrow('Not signed in');
      expect(client.writes).toEqual([]);
    });
  });
});

describe('pickup rules', () => {
  const pickup = (arrivalDate: string, arrivalTime: string): Pickup => ({
    id: 'p1',
    payload: { ...UA1234, arrivalDate, arrivalTime },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
  const NOW = new Date(2027, 0, 10, 12, 0); // Jan 10, 2027, 12:00 on the guest's clock

  describe('isPickupEditable', () => {
    it('allows changes before the plane lands', () => {
      expect(isPickupEditable(pickup('2027-01-10', '14:30'), NOW)).toBe(true);
      expect(isPickupEditable(pickup('2027-01-11', '00:05'), NOW)).toBe(true);
    });

    it('stops changes once the arrival time has passed', () => {
      expect(isPickupEditable(pickup('2027-01-10', '11:59'), NOW)).toBe(false);
      expect(isPickupEditable(pickup('2027-01-09', '23:00'), NOW)).toBe(false);
    });

    it('treats the exact arrival minute as landed', () => {
      expect(isPickupEditable(pickup('2027-01-10', '12:00'), NOW)).toBe(false);
    });

    it('is not editable if the stored date cannot be read', () => {
      expect(isPickupEditable(pickup('garbage', '12:00'), NOW)).toBe(false);
    });

    describe('with the time zone the arrival was entered in', () => {
      const withOffset = (arrivalDate: string, arrivalTime: string, utcOffsetMinutes: number): Pickup => ({
        ...pickup(arrivalDate, arrivalTime),
        utcOffsetMinutes,
      });
      // 2027-01-10 12:00 UTC. In India (UTC+5:30) that is 17:30. In Chicago (UTC-6) it is 06:00.
      const UTC_NOON = new Date(Date.UTC(2027, 0, 10, 12, 0));

      it('treats a flight entered in India as landed when it is past that time there, wherever the app is opened', () => {
        // 14:30 IST is 09:00 UTC, so it landed three hours ago. On a Chicago clock the wall time 14:30 would still look ahead.
        expect(isPickupEditable(withOffset('2027-01-10', '14:30', 330), UTC_NOON)).toBe(false);
      });

      it('keeps a flight that has not landed yet in the zone it was entered in', () => {
        // 18:00 IST is 12:30 UTC, half an hour from now.
        expect(isPickupEditable(withOffset('2027-01-10', '18:00', 330), UTC_NOON)).toBe(true);
      });

      it('handles zones behind UTC', () => {
        // 05:00 in Chicago (UTC-6) is 11:00 UTC: landed. 07:00 is 13:00 UTC: not yet.
        expect(isPickupEditable(withOffset('2027-01-10', '05:00', -360), UTC_NOON)).toBe(false);
        expect(isPickupEditable(withOffset('2027-01-10', '07:00', -360), UTC_NOON)).toBe(true);
      });

      it('treats the exact arrival minute as landed', () => {
        expect(isPickupEditable(withOffset('2027-01-10', '17:30', 330), UTC_NOON)).toBe(false);
      });

      it('still works when the offset is zero', () => {
        expect(isPickupEditable(withOffset('2027-01-10', '12:01', 0), UTC_NOON)).toBe(true);
        expect(isPickupEditable(withOffset('2027-01-10', '12:00', 0), UTC_NOON)).toBe(false);
      });
    });
  });

  describe('isSameFlight', () => {
    it('is the flight number and the day, and nothing else', () => {
      expect(isSameFlight(UA1234, { ...UA1234, numOfGuests: 9, airline: 'Other', arrivalTime: '01:00' })).toBe(true);
      expect(isSameFlight(UA1234, { ...UA1234, flightNumber: 'UA1235' })).toBe(false);
      expect(isSameFlight(UA1234, { ...UA1234, arrivalDate: '2027-01-11' })).toBe(false);
    });
  });
});
