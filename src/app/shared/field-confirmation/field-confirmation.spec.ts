import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { query, textOf } from '../../../testing/dom-helpers';
import { ConfirmationIcon, FieldConfirmation } from './field-confirmation';

@Component({
  imports: [FieldConfirmation],
  template: `<app-field-confirmation [icon]="icon()">Lands 2:18 PM local</app-field-confirmation>`,
})
class Host {
  readonly icon = signal<ConfirmationIcon>('check');
}

describe('FieldConfirmation', () => {
  function render(icon: ConfirmationIcon = 'check') {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.icon.set(icon);
    fixture.detectChanges();
    return fixture;
  }

  const paths = (fixture: ReturnType<typeof render>) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('svg path')].map((path) => path.getAttribute('d'));

  it('shows the text it is given', () => {
    expect(textOf(render(), 'app-field-confirmation')).toBe('Lands 2:18 PM local');
  });

  it('draws a tick by default', () => {
    expect(paths(render())).toEqual(['M3.5 8.5l3 3 6-7']);
  });

  it('draws a sparkle for something filled in for the guest', () => {
    expect(paths(render('sparkle'))).toHaveLength(2);
  });

  it('switches icon when asked to', () => {
    const fixture = render('check');
    fixture.componentInstance.icon.set('sparkle');
    fixture.detectChanges();
    expect(paths(fixture)).toHaveLength(2);
  });

  it('hides the icon from screen readers, since the words carry the meaning', () => {
    const icon = query(render(), 'svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('focusable')).toBe('false');
  });
});
