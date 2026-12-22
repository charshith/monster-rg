import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { Airline, AirlineDirectory } from '../../../core/airlines/airline-directory.service';
import { blur, click, keydown, query, queryAll, textOf, type } from '../../../../testing/dom-helpers';
import { AirlinePicker } from './airline-picker';

const AIRLINES: Airline[] = [
  { name: 'United Airlines', code: 'UA' },
  { name: 'United Airways', code: '4H' },
  { name: 'Delta Air Lines', code: 'DL' },
];

@Component({
  imports: [AirlinePicker],
  template: `<app-airline-picker inputId="airline" [control]="control" [invalid]="invalid()" describedBy="airline-hint" />`,
})
class Host {
  control = new FormControl('', { nonNullable: true });
  invalid = signal(false);
}

describe('AirlinePicker', () => {
  function render() {
    // A tiny stand-in for the real directory, so these tests are about the picker, not the search.
    const search = (query: string) =>
      AIRLINES.filter((airline) => airline.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6);

    TestBed.configureTestingModule({ providers: [{ provide: AirlineDirectory, useValue: { search } }] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  const options = (fixture: ReturnType<typeof render>) => queryAll(fixture, '[role="option"]');
  const optionNames = (fixture: ReturnType<typeof render>) =>
    options(fixture).map((option) => option.querySelector('.option__name')?.textContent?.trim());
  const input = (fixture: ReturnType<typeof render>) => query<HTMLInputElement>(fixture, 'input')!;
  const press = async (fixture: ReturnType<typeof render>, key: string) => {
    const event = keydown(fixture, 'input', key);
    await fixture.whenStable();
    return event;
  };

  describe('suggestions', () => {
    it('shows nothing until the guest types', () => {
      const fixture = render();
      expect(options(fixture)).toHaveLength(0);
      expect(input(fixture).getAttribute('aria-expanded')).toBe('false');
    });

    it('shows matching airlines, with their codes, as the guest types', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');

      expect(optionNames(fixture)).toEqual(['United Airlines', 'United Airways']);
      expect(options(fixture)[0].querySelector('.option__code')?.textContent?.trim()).toBe('UA');
      expect(input(fixture).getAttribute('aria-expanded')).toBe('true');
      expect(query<HTMLElement>(fixture, '[role="listbox"]')!.hidden).toBe(false);
    });

    it('says matches are optional when there are none', async () => {
      const fixture = render();
      await type(fixture, 'input', 'zzqx');
      expect(textOf(fixture, '.no-matches')).toContain('just type the full airline name');
    });

    it('stays quiet about "no matches" after a single letter', async () => {
      const fixture = render();
      await type(fixture, 'input', 'z');
      expect(query(fixture, '.no-matches')).toBeNull();
    });

    it('accepts a name that is not in the list', async () => {
      const fixture = render();
      await type(fixture, 'input', 'Tiny Island Air');
      expect(fixture.componentInstance.control.value).toBe('Tiny Island Air');
    });
  });

  describe('keyboard', () => {
    it('moves through the suggestions with the arrow keys and wraps around', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');

      await press(fixture, 'ArrowDown');
      expect(options(fixture)[0].getAttribute('aria-selected')).toBe('true');
      await press(fixture, 'ArrowDown');
      expect(options(fixture)[1].getAttribute('aria-selected')).toBe('true');
      await press(fixture, 'ArrowDown');
      expect(options(fixture)[0].getAttribute('aria-selected')).toBe('true');
      await press(fixture, 'ArrowUp');
      expect(options(fixture)[1].getAttribute('aria-selected')).toBe('true');
    });

    it('jumps to the last suggestion when ArrowUp is pressed first', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      await press(fixture, 'ArrowUp');
      expect(options(fixture)[1].getAttribute('aria-selected')).toBe('true');
    });

    it('tells assistive technology which suggestion is active', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      await press(fixture, 'ArrowDown');
      expect(input(fixture).getAttribute('aria-activedescendant')).toBe(options(fixture)[0].id);
    });

    it('picks the active suggestion with Enter, without submitting the form', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      await press(fixture, 'ArrowDown');
      await press(fixture, 'ArrowDown');

      const enter = await press(fixture, 'Enter');
      expect(fixture.componentInstance.control.value).toBe('United Airways');
      expect(enter.defaultPrevented).toBe(true);
      expect(options(fixture)).toHaveLength(0);
      expect(input(fixture).getAttribute('aria-expanded')).toBe('false');
    });

    it('lets Enter through to the form when no suggestion is active', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      const enter = await press(fixture, 'Enter');
      expect(enter.defaultPrevented).toBe(false);
      expect(fixture.componentInstance.control.value).toBe('united');
    });

    it('closes the list on Escape and keeps what was typed', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      const escape = await press(fixture, 'Escape');
      expect(escape.defaultPrevented).toBe(true);
      expect(options(fixture)).toHaveLength(0);
      expect(fixture.componentInstance.control.value).toBe('united');
    });

    it('does not swallow Escape when the list is closed', async () => {
      const fixture = render();
      const escape = await press(fixture, 'Escape');
      expect(escape.defaultPrevented).toBe(false);
    });

    it('ignores arrow keys when there is nothing to choose', async () => {
      const fixture = render();
      await type(fixture, 'input', 'zzqx');
      const arrow = await press(fixture, 'ArrowDown');
      expect(arrow.defaultPrevented).toBe(false);
    });
  });

  describe('mouse and touch', () => {
    it('picks a suggestion on click and updates the form control', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      await click(fixture, options(fixture)[1]);

      expect(fixture.componentInstance.control.value).toBe('United Airways');
      expect(fixture.componentInstance.control.dirty).toBe(true);
      expect(options(fixture)).toHaveLength(0);
    });

    it('keeps focus in the input when a suggestion is pressed, so the list is not closed before the click lands', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      options(fixture)[0].dispatchEvent(mousedown);
      expect(mousedown.defaultPrevented).toBe(true);
    });

    it('closes when the field loses focus', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      await blur(fixture, 'input');
      expect(options(fixture)).toHaveLength(0);
    });
  });

  describe('accessibility', () => {
    it('uses the combobox pattern, wired to a real listbox', () => {
      const fixture = render();
      const field = input(fixture);
      expect(field.getAttribute('role')).toBe('combobox');
      expect(field.getAttribute('aria-autocomplete')).toBe('list');
      expect(query(fixture, `#${field.getAttribute('aria-controls')}`)?.getAttribute('role')).toBe('listbox');
    });

    it('announces how many suggestions there are', async () => {
      const fixture = render();
      await type(fixture, 'input', 'united');
      expect(textOf(fixture, '[aria-live="polite"]')).toContain('2 suggestions');
    });

    it('is marked required only when the parent says so', () => {
      expect(input(render()).hasAttribute('aria-required')).toBe(false);
    });

    it('passes the description from the parent to the input', () => {
      expect(input(render()).getAttribute('aria-describedby')).toBe('airline-hint');
    });

    it('marks the input invalid only when the parent says so', async () => {
      const fixture = render();
      expect(input(fixture).getAttribute('aria-invalid')).toBeNull();

      fixture.componentInstance.invalid.set(true);
      await fixture.whenStable();
      expect(input(fixture).getAttribute('aria-invalid')).toBe('true');
    });
  });
});
