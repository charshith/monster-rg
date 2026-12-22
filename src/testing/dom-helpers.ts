import { ComponentFixture } from '@angular/core/testing';

/** Small helpers so component tests read like what a guest does. Test-only: excluded from the app build. */

export function query<T extends HTMLElement = HTMLElement>(fixture: ComponentFixture<unknown>, selector: string): T | null {
  return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
}

export function queryAll<T extends HTMLElement = HTMLElement>(fixture: ComponentFixture<unknown>, selector: string): T[] {
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll<T>(selector)];
}

/** Visible text of an element, with whitespace collapsed. Empty string if it isn't on screen. */
export function textOf(fixture: ComponentFixture<unknown>, selector: string): string {
  return query(fixture, selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Finds a button by its accessible name: its aria-label if it has one, otherwise its visible text. */
export function buttonLabeled(fixture: ComponentFixture<unknown>, label: string | RegExp): HTMLButtonElement | null {
  return (
    queryAll<HTMLButtonElement>(fixture, 'button').find((button) => {
      const name = button.getAttribute('aria-label') ?? button.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      return typeof label === 'string' ? name === label : label.test(name);
    }) ?? null
  );
}

/** Types into a field, like a guest would, and lets Angular catch up. */
export async function type(fixture: ComponentFixture<unknown>, selector: string, value: string): Promise<void> {
  const element = query<HTMLInputElement | HTMLTextAreaElement>(fixture, selector);
  if (!element) {
    throw new Error(`No element matches "${selector}"`);
  }
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  await fixture.whenStable();
}

export async function blur(fixture: ComponentFixture<unknown>, selector: string): Promise<void> {
  query(fixture, selector)?.dispatchEvent(new Event('blur'));
  await fixture.whenStable();
}

export async function click(fixture: ComponentFixture<unknown>, target: string | HTMLElement | null): Promise<void> {
  const element = typeof target === 'string' ? query(fixture, target) : target;
  if (!element) {
    throw new Error(`Nothing to click: ${String(target)}`);
  }
  element.click();
  await fixture.whenStable();
}

export async function submit(fixture: ComponentFixture<unknown>): Promise<void> {
  query<HTMLFormElement>(fixture, 'form')?.dispatchEvent(new Event('submit'));
  await fixture.whenStable();
}

export function keydown(fixture: ComponentFixture<unknown>, selector: string, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  query(fixture, selector)?.dispatchEvent(event);
  return event;
}
