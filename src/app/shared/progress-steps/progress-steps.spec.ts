import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { queryAll } from '../../../testing/dom-helpers';
import { JourneyStep, ProgressSteps } from './progress-steps';

@Component({
  imports: [ProgressSteps],
  template: `<app-progress-steps [current]="current()" />`,
})
class Host {
  readonly current = signal<JourneyStep>(1);
}

describe('ProgressSteps', () => {
  function render(step: JourneyStep) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.current.set(step);
    fixture.detectChanges();
    return fixture;
  }

  const states = (fixture: ReturnType<typeof render>) =>
    queryAll(fixture, '.step').map((step) =>
      step.classList.contains('step--done') ? 'done' : step.classList.contains('step--current') ? 'current' : 'todo',
    );

  it('lists the three steps in order', () => {
    const labels = queryAll(render(1), '.step__label').map((label) => label.textContent?.replace(/\s+/g, ' ').trim());
    expect(labels).toEqual(['Sign in', 'Flight details', 'All set']);
  });

  it.each([
    [1, ['current', 'todo', 'todo']],
    [2, ['done', 'current', 'todo']],
    [3, ['done', 'done', 'done']],
  ] as const)('on step %i it shows %j', (step, expected) => {
    expect(states(render(step))).toEqual([...expected]);
  });

  it('marks the current step for assistive technology', () => {
    const current = queryAll(render(2), '[aria-current="step"]');
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain('Flight details');
  });

  it('says which steps are finished, instead of relying on the tick icon alone', () => {
    const hidden = queryAll(render(2), '.visually-hidden').map((element) => element.textContent?.trim());
    expect(hidden).toEqual(['(done)']);
  });

  it('updates when the step changes', () => {
    const fixture = render(1);
    fixture.componentInstance.current.set(2);
    fixture.detectChanges();
    expect(states(fixture)).toEqual(['done', 'current', 'todo']);
  });
});
