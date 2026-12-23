import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { query, queryAll, textOf } from '../../../../testing/dom-helpers';
import { BoardingPass, BoardingPassDetails } from './boarding-pass';

const DETAILS: BoardingPassDetails = {
  flightNumber: 'UA1234',
  airline: 'United Airlines',
  arrivalDate: 'Sun, Jan 10, 2027',
  arrivalTime: '2:30 PM',
  guests: 2,
  comments: null,
  sentDate: 'Dec 21, 2026',
  sentTime: '1:58 AM GMT+5:30',
};

@Component({
  imports: [BoardingPass],
  template: `<app-boarding-pass [details]="details()" [celebrate]="celebrate()" [updated]="updated()" />`,
})
class Host {
  readonly details = signal(DETAILS);
  readonly celebrate = signal(false);
  readonly updated = signal(false);
}

describe('BoardingPass', () => {
  function render(overrides: Partial<BoardingPassDetails> = {}, celebrate = false) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.details.set({ ...DETAILS, ...overrides });
    fixture.componentInstance.celebrate.set(celebrate);
    fixture.detectChanges();
    return fixture;
  }

  /** Reads a labelled value out of the pass, e.g. valueFor(fixture, 'Lands'). */
  const valueFor = (fixture: ReturnType<typeof render>, label: string) => {
    const term = queryAll(fixture, 'dt').find((dt) => dt.textContent?.trim() === label);
    return term?.nextElementSibling?.textContent?.replace(/\s+/g, ' ').trim();
  };

  it('shows the flight number large', () => {
    expect(textOf(render(), '.pass__flight')).toContain('UA1234');
  });

  it('gives screen readers the word "Flight" in front of the number, since the plane icon is decorative', () => {
    const fixture = render();
    expect(textOf(fixture, '.pass__flight .visually-hidden')).toBe('Flight');
    expect(query(fixture, '.pass__plane')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('lays out arriving, lands, airline and guests', () => {
    const fixture = render();
    expect(valueFor(fixture, 'Arriving')).toBe('Sun, Jan 10, 2027');
    expect(valueFor(fixture, 'Lands')).toBe('2:30 PM');
    expect(valueFor(fixture, 'Airline')).toBe('United Airlines');
    expect(valueFor(fixture, 'Guests')).toBe('2');
  });

  it('shows notes only when the guest wrote some', () => {
    expect(valueFor(render(), 'Your notes')).toBeUndefined();
    expect(valueFor(render({ comments: 'Child seat please' }), 'Your notes')).toBe('Child seat please');
  });

  it('shows when it was sent, with the time zone, on the stub', () => {
    const stub = textOf(render(), '.pass__stub');
    expect(stub).toContain('Dec 21, 2026');
    expect(stub).toContain('1:58 AM GMT+5:30');
  });

  it('says "Pickup requested", not that a driver is booked, and hides the stamp from screen readers', () => {
    const fixture = render();
    expect(textOf(fixture, '.stamp')).toContain('Pickup requested');
    expect(query(fixture, '.stamp')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('stamps "Pickup updated" after an update, and "Pickup requested" otherwise', () => {
    const fixture = render();
    expect(textOf(fixture, '.stamp')).toContain('Pickup requested');
    fixture.componentInstance.updated.set(true);
    fixture.detectChanges();
    expect(textOf(fixture, '.stamp')).toContain('Pickup updated');
    expect(textOf(fixture, '.stamp')).not.toContain('requested');
  });

  it('only plays the stamp animation when asked, i.e. right after sending', () => {
    expect(query(render({}, false), '.pass--celebrate')).toBeNull();
    expect(query(render({}, true), '.pass--celebrate')).not.toBeNull();
  });
});
