import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Announcer } from '../../core/a11y/announcer.service';
import { AuthService } from '../../core/auth/auth.service';
import { addDays, toLocalIsoDate } from '../../core/dates/local-dates';
import { FlightInfoPayload } from '../../core/flight/flight-info.model';
import { FirestorePickupClient } from '../../core/pickups/firestore-pickup-client';
import { Pickup } from '../../core/pickups/pickup.model';
import { FakePickupClient } from '../../../testing/fake-pickup-client';
import { buttonLabeled, click, queryAll, query, textOf } from '../../../testing/dom-helpers';
import { MyPickups } from './my-pickups';

const UID = 'user-1';
const daysFromNow = (days: number) => toLocalIsoDate(addDays(new Date(), days));

const UA1234: FlightInfoPayload = {
  airline: 'United Airlines',
  arrivalDate: daysFromNow(30),
  arrivalTime: '14:30',
  flightNumber: 'UA1234',
  numOfGuests: 2,
  comments: 'Child seat please',
};
const DL55: FlightInfoPayload = { airline: 'Delta Air Lines', arrivalDate: daysFromNow(60), arrivalTime: '08:15', flightNumber: 'DL55', numOfGuests: 1 };

describe('MyPickups', () => {
  let client: FakePickupClient;
  const announce = vi.fn();

  async function render() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: FirestorePickupClient, useValue: client },
        { provide: AuthService, useValue: { uid: computed(() => UID) } },
        { provide: Announcer, useValue: { announce, clear: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(MyPickups);
    fixture.detectChanges();
    await settle(fixture);
    return fixture;
  }

  type Fixture = Awaited<ReturnType<typeof render>>;

  const settle = async (fixture: { whenStable(): Promise<unknown> }) => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  const items = (fixture: Fixture) => queryAll(fixture, '.pickup');
  const flightNumbers = (fixture: Fixture) => items(fixture).map((item) => item.querySelector('.pickup__flight')?.textContent?.replace('Flight', '').trim());
  const link = (fixture: Fixture, label: string | RegExp) =>
    queryAll<HTMLAnchorElement>(fixture, 'a').find((a) => {
      const text = a.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      return typeof label === 'string' ? text === label : label.test(text);
    });

  beforeEach(() => {
    client = new FakePickupClient();
    announce.mockClear();
  });

  describe('loading', () => {
    it('says it is loading, then shows the list', async () => {
      client.seed(UID, UA1234);
      let finish!: (pickups: Pickup[]) => void;
      vi.spyOn(client, 'list').mockReturnValue(new Promise((resolve) => (finish = resolve)));

      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: FirestorePickupClient, useValue: client },
          { provide: AuthService, useValue: { uid: computed(() => UID) } },
          { provide: Announcer, useValue: { announce, clear: vi.fn() } },
        ],
      });
      const fixture = TestBed.createComponent(MyPickups);
      fixture.detectChanges();
      expect(textOf(fixture, '[role="status"]')).toBe('Loading your pickups…');

      finish([client.seed(UID, UA1234)]);
      await settle(fixture);
      expect(items(fixture)).toHaveLength(1);
    });

    it('has a heading for the page', async () => {
      const fixture = await render();
      expect(textOf(fixture, 'h1')).toBe('My pickups');
    });
  });

  describe('the list', () => {
    it('shows the newest first', async () => {
      client.seed(UID, UA1234);
      client.seed(UID, DL55); // seeded last, so the newest
      expect(flightNumbers(await render())).toEqual(['DL55', 'UA1234']);
    });

    it("only shows the signed-in guest's pickups", async () => {
      client.seed(UID, UA1234);
      client.seed('someone-else', DL55);
      expect(flightNumbers(await render())).toEqual(['UA1234']);
    });

    it('shows the flight, airline, arrival, guests and notes', async () => {
      client.seed(UID, UA1234);
      const fixture = await render();
      const text = textOf(fixture, '.pickup');

      expect(text).toContain('UA1234');
      expect(text).toContain('United Airlines');
      expect(text).toContain('2:30 PM');
      expect(text).toMatch(/Arriving\s*\w{3}, \w{3} \d{1,2}, \d{4}/);
      expect(text).toMatch(/Guests\s*2/);
      expect(text).toContain('Child seat please');
    });

    it('leaves the notes out when there are none', async () => {
      client.seed(UID, DL55);
      expect(textOf(await render(), '.pickup')).not.toContain('Your notes');
    });

    it('says when it was sent, in US format', async () => {
      const pickup = client.seed(UID, UA1234);
      const expected = new Date(pickup.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      expect(textOf(await render(), '.pickup__sent')).toBe(`Sent ${expected}`);
    });

    it('says "Updated" instead of "Sent" for a pickup that was changed after it was first sent', async () => {
      const pickup = client.seed(UID, UA1234);
      client.store.set(`${UID}/${pickup.id}`, { ...pickup, updatedAt: new Date(Date.parse(pickup.createdAt) + 86_400_000).toISOString() });
      expect(textOf(await render(), '.pickup__sent')).toMatch(/^Updated /);
    });

    it('reads the flight number as "Flight UA1234" to a screen reader', async () => {
      client.seed(UID, UA1234);
      expect(query(await render(), '.pickup__flight .visually-hidden')?.textContent?.trim()).toBe('Flight');
    });
  });

  describe('changing a pickup', () => {
    it('offers Update, which opens that pickup in the form', async () => {
      const pickup = client.seed(UID, UA1234);
      const fixture = await render();
      const update = link(fixture, /^Update/);

      expect(update?.getAttribute('href')).toBe(`/flight-details?edit=${pickup.id}`);
    });

    it('says which flight an Update or Remove button is for, to a screen reader', async () => {
      client.seed(UID, UA1234);
      client.seed(UID, DL55);
      const fixture = await render();
      const names = queryAll(fixture, '.pickup__actions a, .pickup__actions button').map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
      expect(names).toEqual(['Update DL55', 'Cancel pickup DL55', 'Update UA1234', 'Cancel pickup UA1234']);
    });

    it('takes Update away once the plane has landed, and says why', async () => {
      client.seed(UID, { ...UA1234, arrivalDate: daysFromNow(-1) });
      const fixture = await render();

      expect(link(fixture, /^Update/)).toBeUndefined();
      expect(textOf(fixture, '.pickup__actions .hint')).toBe("This pickup has passed, so it can't be changed.");
    });

    it('still lets the guest remove a pickup that has passed', async () => {
      client.seed(UID, { ...UA1234, arrivalDate: daysFromNow(-1) });
      expect(buttonLabeled(await render(), /^Remove from list/)).not.toBeNull();
    });

    it('keeps Update for one pickup and takes it from another', async () => {
      client.seed(UID, { ...UA1234, arrivalDate: daysFromNow(-1) });
      client.seed(UID, DL55);
      const fixture = await render();
      expect(queryAll(fixture, 'a').filter((a) => /^Update/.test(a.textContent?.trim() ?? ''))).toHaveLength(1);
    });
  });

  describe('cancelling a pickup', () => {
    it('asks first, with a plain question', async () => {
      client.seed(UID, UA1234);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));

      const text = textOf(fixture, '.confirm');
      expect(textOf(fixture, '.confirm__text')).toBe('Are you sure you want to cancel this pickup?');
      expect(client.writes).toEqual([]);
    });

    it('does nothing when the guest keeps it', async () => {
      client.seed(UID, UA1234);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));
      await click(fixture, buttonLabeled(fixture, 'Keep it'));

      expect(query(fixture, '.confirm')).toBeNull();
      expect(items(fixture)).toHaveLength(1);
      expect(client.writes).toEqual([]);
    });

    it('removes it from the list and from Firestore once confirmed', async () => {
      const pickup = client.seed(UID, UA1234);
      client.seed(UID, DL55);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup UA1234'));
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup'));
      await settle(fixture);

      expect(flightNumbers(fixture)).toEqual(['DL55']);
      expect(client.writes).toEqual([{ type: 'remove', uid: UID, id: pickup.id }]);
    });

    it('tells screen reader users it was removed, and keeps focus on the page, not at the top', async () => {
      client.seed(UID, UA1234);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup'));
      await settle(fixture);

      expect(announce).toHaveBeenCalledWith('UA1234 removed from your list.', 0);
      expect(document.activeElement).toBe(query(fixture, 'h1'));
    });

    it('shows the empty state after the last one is removed', async () => {
      client.seed(UID, UA1234);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup'));
      await settle(fixture);
      expect(textOf(fixture, '.empty__title')).toBe('No pickups yet');
    });

    it('keeps the pickup and says so when it cannot be removed', async () => {
      client.seed(UID, UA1234);
      client.failing.add('remove');
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Cancel pickup/));
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup'));
      await settle(fixture);

      expect(textOf(fixture, '.confirm [role="alert"]')).toBe("We couldn't cancel it just now. Please try again.");
      expect(items(fixture)).toHaveLength(1);
      expect(buttonLabeled(fixture, 'Cancel pickup')?.disabled).toBe(false); // free to try again
    });

    it('asks again for a different pickup, and forgets an earlier failure', async () => {
      client.seed(UID, UA1234);
      client.seed(UID, DL55);
      client.failing.add('remove');
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup DL55'));
      await click(fixture, buttonLabeled(fixture, 'Cancel pickup'));
      await settle(fixture);
      await click(fixture, buttonLabeled(fixture, 'Keep it'));

      await click(fixture, buttonLabeled(fixture, 'Cancel pickup UA1234'));
      expect(query(fixture, '.confirm [role="alert"]')).toBeNull();
    });
  });

  describe('when there is nothing yet', () => {
    it('says so, and offers a way to add a flight', async () => {
      const fixture = await render();
      expect(textOf(fixture, '.empty__title')).toBe('No pickups yet');
      expect(link(fixture, 'Add a flight')?.getAttribute('href')).toBe('/flight-details?new=1');
      expect(items(fixture)).toHaveLength(0);
    });

    it('shows one Add a flight button, not two', async () => {
      expect(queryAll(await render(), 'a').filter((a) => a.textContent?.trim() === 'Add a flight')).toHaveLength(1);
    });
  });

  describe('when there are pickups', () => {
    it('still offers Add a flight, after the list', async () => {
      client.seed(UID, UA1234);
      expect(link(await render(), 'Add a flight')?.getAttribute('href')).toBe('/flight-details?new=1');
    });
  });

  describe('when the list cannot be loaded', () => {
    it('says so plainly, and that nothing was lost', async () => {
      client.failing.add('list');
      const fixture = await render();
      expect(textOf(fixture, '[role="alert"]')).toContain("We couldn't load your pickups.");
      expect(textOf(fixture, '[role="alert"]')).toContain('Nothing you sent has been lost.');
      expect(items(fixture)).toHaveLength(0);
    });

    it('gives up after 5 seconds if nothing answers, and offers to try again', async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(client, 'list').mockReturnValue(new Promise(() => undefined));
        TestBed.configureTestingModule({
          providers: [
            provideRouter([]),
            { provide: FirestorePickupClient, useValue: client },
            { provide: AuthService, useValue: { uid: computed(() => UID) } },
            { provide: Announcer, useValue: { announce, clear: vi.fn() } },
          ],
        });
        const fixture = TestBed.createComponent(MyPickups);
        fixture.detectChanges();
        expect(textOf(fixture, '[role="status"]')).toBe('Loading your pickups…');

        await vi.advanceTimersByTimeAsync(5000);
        fixture.detectChanges();
        expect(textOf(fixture, '[role="alert"]')).toContain("We couldn't load your pickups.");
        expect(buttonLabeled(fixture, 'Try again')).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('lets the guest try again, and shows the list once it works', async () => {
      client.seed(UID, UA1234);
      client.failing.add('list');
      const fixture = await render();

      client.failing.clear();
      await click(fixture, buttonLabeled(fixture, 'Try again'));
      await settle(fixture);
      expect(items(fixture)).toHaveLength(1);
      expect(query(fixture, '[role="alert"]')).toBeNull();
    });
  });

  describe('removing a pickup that has already landed', () => {
    const passed = { ...UA1234, arrivalDate: daysFromNow(-1) };

    it('keeps the "Remove" wording, because there is nothing left to cancel', async () => {
      client.seed(UID, passed);
      const fixture = await render();
      expect(buttonLabeled(fixture, /^Cancel pickup/)).toBeNull();
      await click(fixture, buttonLabeled(fixture, /^Remove from list/));
      const text = textOf(fixture, '.confirm');
      expect(text).toContain('Remove UA1234 from your list?');
      expect(text).toContain('It does not cancel your pickup with the resort.');
      expect(buttonLabeled(fixture, 'Remove')).not.toBeNull();
      expect(buttonLabeled(fixture, 'Cancel pickup')).toBeNull();
    });

    it('removes it once confirmed', async () => {
      const pickup = client.seed(UID, passed);
      const fixture = await render();
      await click(fixture, buttonLabeled(fixture, /^Remove from list/));
      await click(fixture, buttonLabeled(fixture, 'Remove'));
      await settle(fixture);
      expect(client.writes).toEqual([{ type: 'remove', uid: UID, id: pickup.id }]);
    });
  });
});
