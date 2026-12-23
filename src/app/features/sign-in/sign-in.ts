import { ChangeDetectionStrategy, Component, DestroyRef, Injector, afterNextRender, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { Announcer } from '../../core/a11y/announcer.service';
import { AuthService } from '../../core/auth/auth.service';
import { ProgressSteps } from '../../shared/progress-steps/progress-steps';

type PendingAction = 'email' | 'google' | 'reset';

@Component({
  selector: 'app-sign-in',
  imports: [ReactiveFormsModule, ProgressSteps],
  templateUrl: './sign-in.html',
  styleUrl: './sign-in.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignIn {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.formBuilder.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected readonly pending = signal<PendingAction | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly infoMessage = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  /** Which fields should show errors without being touched: none, only email (for reset), or all. */
  private readonly validationScope = signal<'none' | 'email' | 'all'>('none');

  protected emailError(): string | null {
    const control = this.form.controls.email;
    if (!control.touched && this.validationScope() === 'none') {
      return null;
    }
    if (control.hasError('required')) {
      return 'Enter the email address you were invited with.';
    }
    return control.hasError('email') ? 'That email address looks incomplete.' : null;
  }

  protected passwordError(): string | null {
    const control = this.form.controls.password;
    const shouldShow = control.touched || this.validationScope() === 'all';
    return shouldShow && control.hasError('required') ? 'Enter your password.' : null;
  }

  protected togglePasswordVisibility(): void {
    this.showPassword.update((visible) => !visible);
  }

  protected signInWithEmail(): void {
    this.validationScope.set('all');
    if (this.form.invalid) {
      return;
    }
    const { email, password } = this.form.getRawValue();
    void this.run('email', async () => {
      // The button is disabled while this runs, so a screen reader would otherwise hear nothing.
      this.announcer.announce('Signing you in…', 0);
      await this.auth.signInWithEmail(email.trim(), password);
      await this.goToForm();
    });
  }

  protected signInWithGoogle(): void {
    void this.run('google', async () => {
      await this.auth.signInWithGoogle();
      await this.goToForm();
    });
  }

  /** Uses the email already typed in, so the guest doesn't have to enter it twice. */
  protected resetPassword(): void {
    this.validationScope.update((scope) => (scope === 'all' ? scope : 'email'));
    const emailControl = this.form.controls.email;
    if (emailControl.invalid) {
      this.errorMessage.set(null);
      this.infoMessage.set('Enter your email above, then choose "Forgot password?" again.');
      return;
    }
    const email = emailControl.value.trim();
    void this.run('reset', async () => {
      await this.auth.sendPasswordReset(email);
      // Same wording whether or not the account exists, so the form can't be used to probe for accounts.
      this.infoMessage.set(
        `If ${email} has an account, we've sent it a link to reset your password. ` +
          'It can take a few minutes, and sometimes lands in the spam folder.',
      );
    });
  }

  private async goToForm(): Promise<void> {
    // Google resolves without a user when the guest closes the popup.
    if (this.auth.isSignedIn()) {
      await this.router.navigateByUrl('/flight-details');
    }
  }

  private async run(action: PendingAction, task: () => Promise<void>): Promise<void> {
    if (this.pending()) {
      return;
    }
    this.errorMessage.set(null);
    this.infoMessage.set(null);
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.pending.set(action);

    try {
      await task();
    } catch (error) {
      // AuthService always throws friendly Errors. This fallback means an unexpected failure is never silent.
      this.errorMessage.set(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
    } finally {
      this.pending.set(null);
      this.restoreFocus(trigger);
    }
  }

  /**
   * Disabling a button that has focus drops focus to the top of the page, which strands keyboard
   * and screen reader users. Once the controls are enabled again, put focus back where it was.
   */
  private restoreFocus(trigger: HTMLElement | null): void {
    // After a successful sign-in the router has already replaced this page, so there is nothing
    // to focus. Scheduling work on a destroyed view throws NG0911.
    if (this.destroyRef.destroyed) {
      return;
    }
    afterNextRender(
      () => {
        if (trigger?.isConnected && document.activeElement === document.body) {
          trigger.focus();
        }
      },
      { injector: this.injector },
    );
  }
}
