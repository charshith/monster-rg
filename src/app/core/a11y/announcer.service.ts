import { Injectable, OnDestroy, signal } from '@angular/core';

const DEFAULT_DELAY_MS = 500;

/**
 * Speaks short messages to screen reader users ("Lands 2:18 PM local") through one polite live
 * region that is always on the page (see app.html).
 *
 * Why one shared region: a live region that is created at the same moment as its text is often
 * not announced, so each component adding its own can't be relied on. This one exists from the start,
 * and only its text changes.
 */
@Injectable({ providedIn: 'root' })
export class Announcer implements OnDestroy {
  private readonly text = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** What the live region currently says. */
  readonly message = this.text.asReadonly();

  /**
   * Announces a message after a short quiet period, so a burst of changes (typing "14:18")
   * is spoken once, as the last value. A newer message replaces one that hasn't been spoken yet.
   */
  announce(message: string, delayMs = DEFAULT_DELAY_MS): void {
    clearTimeout(this.timer);
    // Emptying first makes a repeated message count as a change, so it's spoken again.
    this.text.set('');
    this.timer = setTimeout(() => this.text.set(message), delayMs);
  }

  /** Drops any message that hasn't been spoken yet, e.g. when the page it was about is gone. */
  clear(): void {
    clearTimeout(this.timer);
    this.text.set('');
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
