import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterOutlet,
} from '@angular/router';
import { filter, map, skip } from 'rxjs';
import { Announcer } from './core/a11y/announcer.service';
import { AuthService } from './core/auth/auth.service';
import { clearFlightDraft, clearFlightSubmission } from './features/flight-details/flight-storage';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'closeAccountTooltipOnOutsideClick($event)',
    '(document:keydown.escape)': 'dismissAccountTooltip()',
  },
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  protected readonly announcer = inject(Announcer);

  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  protected readonly displayName = this.auth.displayName;
  /** First character of the name, or of the email when there's no name. Array.from keeps accented and non-Latin letters whole. */
  protected readonly initial = computed(() => Array.from(this.displayName()?.trim() ?? '')[0]?.toUpperCase() ?? '');
  /** Shown in the account tooltip. Falls back to the name for sign-in methods without an email. */
  protected readonly accountLabel = computed(() => this.auth.email() ?? this.displayName());
  /** Touch screens have no hover, so a tap on the avatar toggles the tooltip instead. */
  protected readonly isAccountTooltipOpen = signal(false);
  /** Escape hides a tooltip that hover or focus is showing (WCAG 1.4.13). It returns on the next hover or focus. */
  protected readonly isAccountTooltipDismissed = signal(false);

  /** True while a route is resolving, e.g. while the guard waits for Firebase to restore the session. */
  protected readonly isNavigating = toSignal(
    this.router.events.pipe(
      filter(
        (event) =>
          event instanceof NavigationStart ||
          event instanceof NavigationEnd ||
          event instanceof NavigationCancel ||
          event instanceof NavigationError,
      ),
      map((event) => event instanceof NavigationStart),
    ),
    { initialValue: true },
  );

  constructor() {
    // A single-page app doesn't reload, so a screen reader hears nothing when the page changes.
    // Move focus to the new page's heading, which makes it read the title. The first load is skipped.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.announcer.clear();
        afterNextRender(() => this.main().nativeElement.querySelector<HTMLElement>('h1')?.focus(), {
          injector: this.injector,
        });
      });

    // One place handles every sign-out: the button here, another tab, or an expired session.
    let previousUid: string | null = null;
    effect(() => {
      const uid = this.auth.uid();
      if (previousUid && !uid) {
        // Don't leave one guest's details behind on a shared device.
        clearFlightDraft();
        clearFlightSubmission(previousUid);
        void this.router.navigateByUrl('/sign-in');
      }
      previousUid = uid;
    });
  }

  /** The skip link. A plain #main link would send the router to "/#main", so focus the content directly. */
  protected skipToMain(event: Event): void {
    event.preventDefault();
    this.main().nativeElement.focus();
  }

  protected dismissAccountTooltip(): void {
    this.isAccountTooltipOpen.set(false);
    this.isAccountTooltipDismissed.set(true);
  }

  protected closeAccountTooltipOnOutsideClick(event: MouseEvent): void {
    if (this.isAccountTooltipOpen() && !(event.target as Element).closest('.account__identity')) {
      this.isAccountTooltipOpen.set(false);
    }
  }

  protected signOut(): Promise<void> {
    return this.auth.signOut();
  }
}
