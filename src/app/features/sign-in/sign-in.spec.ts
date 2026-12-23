import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Announcer } from '../../core/a11y/announcer.service';
import { AuthService } from '../../core/auth/auth.service';
import { buttonLabeled, click, query, submit, textOf, type } from '../../../testing/dom-helpers';
import { SignIn } from './sign-in';

describe('SignIn', () => {
  let signedIn: boolean;
  let auth: {
    signInWithEmail: ReturnType<typeof vi.fn>;
    signInWithGoogle: ReturnType<typeof vi.fn>;
    sendPasswordReset: ReturnType<typeof vi.fn>;
    isSignedIn: () => boolean;
  };
  let navigate: ReturnType<typeof vi.spyOn>;

  function render() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SignIn);
    fixture.detectChanges();
    return fixture;
  }

  /** Fills the email and password the way a guest would. */
  async function fill(fixture: ReturnType<typeof render>, email = 'guest@example.com', password = 'secret123') {
    await type(fixture, '#email', email);
    await type(fixture, '#password', password);
  }

  /** A promise that stays pending until the test lets it finish, to look at the "in progress" screen. */
  function deferred() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
  }

  beforeEach(() => {
    signedIn = false;
    auth = {
      signInWithEmail: vi.fn().mockImplementation(async () => (signedIn = true)),
      signInWithGoogle: vi.fn().mockImplementation(async () => (signedIn = true)),
      sendPasswordReset: vi.fn().mockResolvedValue(undefined),
      isSignedIn: () => signedIn,
    };
  });

  it('tells the guest this is step 1 and what comes next', () => {
    const fixture = render();
    expect(textOf(fixture, '[aria-current="step"]')).toContain('Sign in');
    expect(textOf(fixture, 'h1')).toBe('Welcome');
    expect(textOf(fixture, '.lead')).toContain('tell us about your flight');
  });

  describe('signing in with email', () => {
    it('does not call Firebase when the form is empty, and says what is missing', async () => {
      const fixture = render();
      await submit(fixture);

      expect(auth.signInWithEmail).not.toHaveBeenCalled();
      expect(textOf(fixture, '#email-error')).toBe('Enter the email address you were invited with.');
      expect(textOf(fixture, '#password-error')).toBe('Enter your password.');
      expect(query(fixture, '#email')?.getAttribute('aria-invalid')).toBe('true');
    });

    it('flags an incomplete email address', async () => {
      const fixture = render();
      await fill(fixture, 'guest@');
      await submit(fixture);
      expect(textOf(fixture, '#email-error')).toBe('That email address looks incomplete.');
      expect(auth.signInWithEmail).not.toHaveBeenCalled();
    });

    it('signs in with the trimmed email and goes to the flight form', async () => {
      const fixture = render();
      await fill(fixture, '  guest@example.com  ', 'secret123');
      await submit(fixture);

      expect(auth.signInWithEmail).toHaveBeenCalledWith('guest@example.com', 'secret123');
      expect(navigate).toHaveBeenCalledWith('/flight-details');
    });

    it('shows progress, and ignores a second submit while signing in', async () => {
      const pending = deferred();
      auth.signInWithEmail.mockReturnValue(pending.promise);
      const fixture = render();
      await fill(fixture);
      await submit(fixture);
      await submit(fixture);

      expect(auth.signInWithEmail).toHaveBeenCalledTimes(1);
      expect(buttonLabeled(fixture, /Signing you in/)?.disabled).toBe(true);
      expect(buttonLabeled(fixture, /Continue with Google/)?.disabled).toBe(true);

      signedIn = true;
      pending.resolve();
      await new Promise((resolve) => setTimeout(resolve)); // let the sign-in finish
      await fixture.whenStable();
      expect(buttonLabeled(fixture, 'Sign in and continue')).not.toBeNull();
      expect(navigate).toHaveBeenCalledWith('/flight-details');
    });

    it('shows the friendly error, stays on the page, and lets the guest try again', async () => {
      auth.signInWithEmail.mockRejectedValueOnce(new Error("That email and password don't match."));
      const fixture = render();
      await fill(fixture);
      await submit(fixture);

      expect(textOf(fixture, '[role="alert"]')).toBe("That email and password don't match.");
      expect(navigate).not.toHaveBeenCalled();
      expect(buttonLabeled(fixture, 'Sign in and continue')?.disabled).toBe(false);

      await submit(fixture);
      expect(query(fixture, '[role="alert"]')).toBeNull();
      expect(navigate).toHaveBeenCalledWith('/flight-details');
    });
  });

  describe('signing in with Google', () => {
    it('goes to the flight form when sign-in succeeds', async () => {
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, /Continue with Google/));
      expect(auth.signInWithGoogle).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith('/flight-details');
    });

    it('shows that Google is opening, and blocks other sign-in attempts meanwhile', async () => {
      const pending = deferred();
      auth.signInWithGoogle.mockReturnValue(pending.promise);
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, /Continue with Google/));

      expect(buttonLabeled(fixture, /Opening Google/)?.disabled).toBe(true);
      expect(buttonLabeled(fixture, 'Sign in and continue')?.disabled).toBe(true);

      pending.resolve();
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      expect(buttonLabeled(fixture, /Continue with Google/)?.disabled).toBe(false);
    });

    it('stays put, without an error, when the guest closes the Google window', async () => {
      auth.signInWithGoogle.mockResolvedValue(undefined); // the service resolves quietly, with nobody signed in
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, /Continue with Google/));

      expect(navigate).not.toHaveBeenCalled();
      expect(query(fixture, '[role="alert"]')).toBeNull();
    });

    it('shows the error when Google sign-in fails', async () => {
      auth.signInWithGoogle.mockRejectedValue(new Error('Your browser blocked the Google window.'));
      const fixture = render();
      await click(fixture, buttonLabeled(fixture, /Continue with Google/));
      expect(textOf(fixture, '[role="alert"]')).toBe('Your browser blocked the Google window.');
    });
  });

  describe('forgot password', () => {
    const forgot = (fixture: ReturnType<typeof render>) => buttonLabeled(fixture, 'Forgot password?');

    it('asks for the email first, instead of failing, when the field is empty', async () => {
      const fixture = render();
      await click(fixture, forgot(fixture));

      expect(auth.sendPasswordReset).not.toHaveBeenCalled();
      expect(textOf(fixture, '[role="status"]')).toContain('Enter your email above');
      expect(textOf(fixture, '#email-error')).toBe('Enter the email address you were invited with.');
      expect(query(fixture, '#password-error')).toBeNull(); // the password isn't needed for a reset
    });

    it('uses the email already typed, so the guest does not enter it twice', async () => {
      const fixture = render();
      await type(fixture, '#email', ' guest@example.com ');
      await click(fixture, forgot(fixture));
      expect(auth.sendPasswordReset).toHaveBeenCalledWith('guest@example.com');
    });

    it('confirms without revealing whether the account exists, and mentions the spam folder', async () => {
      const fixture = render();
      await type(fixture, '#email', 'guest@example.com');
      await click(fixture, forgot(fixture));

      const message = textOf(fixture, '[role="status"]');
      expect(message).toContain('If guest@example.com has an account');
      expect(message).toContain('spam');
    });

    it('shows that the link is being sent, and blocks sign-in until it is done', async () => {
      const pending = deferred();
      auth.sendPasswordReset.mockReturnValue(pending.promise);
      const fixture = render();
      await type(fixture, '#email', 'guest@example.com');
      await click(fixture, forgot(fixture));

      expect(buttonLabeled(fixture, 'Sending link…')?.disabled).toBe(true);
      expect(buttonLabeled(fixture, 'Sign in and continue')?.disabled).toBe(true);

      pending.resolve();
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      expect(buttonLabeled(fixture, 'Forgot password?')?.disabled).toBe(false);
    });

    it('shows an error if the reset email cannot be sent', async () => {
      auth.sendPasswordReset.mockRejectedValue(new Error('Too many attempts.'));
      const fixture = render();
      await type(fixture, '#email', 'guest@example.com');
      await click(fixture, forgot(fixture));
      expect(textOf(fixture, '[role="alert"]')).toBe('Too many attempts.');
    });

    it('keeps showing the password error if the guest already tried to sign in', async () => {
      const fixture = render();
      await type(fixture, '#email', 'guest@example.com');
      await submit(fixture); // password left empty
      await click(fixture, forgot(fixture));
      expect(textOf(fixture, '#password-error')).toBe('Enter your password.');
      expect(auth.sendPasswordReset).toHaveBeenCalledWith('guest@example.com');
    });

    it('never fails silently, even if something other than an Error is thrown', async () => {
      auth.signInWithEmail.mockRejectedValueOnce('boom');
      const fixture = render();
      await fill(fixture);
      await submit(fixture);
      expect(textOf(fixture, '[role="alert"]')).toBe('Something went wrong. Please try again.');
      expect(buttonLabeled(fixture, 'Sign in and continue')?.disabled).toBe(false);
    });

    it('clears the reset message when the guest signs in', async () => {
      const fixture = render();
      await type(fixture, '#email', 'guest@example.com');
      await click(fixture, forgot(fixture));
      expect(query(fixture, '.notice')).not.toBeNull();

      await type(fixture, '#password', 'secret123');
      await submit(fixture);
      expect(query(fixture, '.notice')).toBeNull();
    });
  });

  describe('password visibility', () => {
    it('hides the password by default and toggles it', async () => {
      const fixture = render();
      expect(query<HTMLInputElement>(fixture, '#password')?.type).toBe('password');

      await click(fixture, '.password__toggle');
      expect(query<HTMLInputElement>(fixture, '#password')?.type).toBe('text');

      await click(fixture, '.password__toggle');
      expect(query<HTMLInputElement>(fixture, '#password')?.type).toBe('password');
    });

    it('names the button for what it will do, matching the word on it, so voice control and screen readers agree', async () => {
      const fixture = render();
      const toggle = () => query(fixture, '.password__toggle')!;
      expect([toggle().textContent?.trim(), toggle().getAttribute('aria-label')]).toEqual(['Show', 'Show password']);

      await click(fixture, toggle());
      expect([toggle().textContent?.trim(), toggle().getAttribute('aria-label')]).toEqual(['Hide', 'Hide password']);
    });
  });

  describe('accessibility', () => {
    it('can take focus when the page changes, so a screen reader reads the heading', () => {
      const fixture = render();
      expect(query(fixture, 'h1')?.getAttribute('tabindex')).toBe('-1');
    });

    it('tells screen readers that email and password are required', () => {
      const fixture = render();
      expect(query(fixture, '#email')?.getAttribute('aria-required')).toBe('true');
      expect(query(fixture, '#password')?.getAttribute('aria-required')).toBe('true');
    });

    it('keeps the status region in the page from the start, because a live region added together with its text is often missed', async () => {
      const fixture = render();
      const region = query(fixture, '[role="status"]');
      expect(region).not.toBeNull();
      expect(region?.textContent?.trim()).toBe('');

      await type(fixture, '#email', 'guest@example.com');
      await click(fixture, buttonLabeled(fixture, 'Forgot password?'));
      expect(query(fixture, '[role="status"]')).toBe(region); // the same element, now with text
      expect(region?.textContent).toContain('If guest@example.com has an account');
    });

    it('says it is signing the guest in, since the button they pressed is disabled meanwhile', async () => {
      const pending = deferred();
      auth.signInWithEmail.mockReturnValue(pending.promise);
      const fixture = render();
      const announce = vi.spyOn(TestBed.inject(Announcer), 'announce'); // after render: TestBed is configured by then
      await fill(fixture);
      await submit(fixture);
      expect(announce).toHaveBeenCalledWith('Signing you in…', 0);
      pending.resolve();
    });

    it('puts focus back on the button after a failed sign-in, instead of dropping it to the top of the page', async () => {
      auth.signInWithEmail.mockRejectedValueOnce(new Error("That email and password don't match."));
      const fixture = render();
      await fill(fixture);
      const signInButton = buttonLabeled(fixture, 'Sign in and continue')!;
      signInButton.focus(); // the guest pressed it, so it has focus. It is then disabled while signing in
      await submit(fixture);
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();

      expect(document.activeElement).toBe(signInButton);
    });

    it('does nothing to the page once the guest has navigated away (NG0911)', async () => {
      // After a successful sign-in the router replaces this page, so the component is destroyed
      // before sign-in finishes. Putting focus back afterwards would throw NG0911.
      // The vitest run is a Node process, which reports a promise nobody caught as an 'unhandledRejection'.
      const nodeProcess = (globalThis as unknown as {
        process: { on(event: string, handler: (reason: unknown) => void): void; off(event: string, handler: (reason: unknown) => void): void };
      }).process;
      const unhandled: unknown[] = [];
      const record = (reason: unknown) => unhandled.push(reason);
      nodeProcess.on('unhandledRejection', record);

      try {
        const pending = deferred();
        auth.signInWithEmail.mockReturnValue(pending.promise);
        const fixture = render();
        await fill(fixture);
        buttonLabeled(fixture, 'Sign in and continue')!.focus();
        await submit(fixture);

        fixture.destroy(); // the guest left the page while sign-in was still running
        signedIn = true;
        pending.resolve();
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(unhandled).toEqual([]);
        expect(navigate).toHaveBeenCalledWith('/flight-details');
      } finally {
        nodeProcess.off('unhandledRejection', record);
      }
    });

    it('does not steal focus the guest has already moved elsewhere', async () => {
      const pending = deferred();
      auth.signInWithEmail.mockReturnValue(pending.promise);
      const fixture = render();
      await fill(fixture);
      buttonLabeled(fixture, 'Sign in and continue')!.focus();
      await submit(fixture);

      query<HTMLInputElement>(fixture, '#email')!.focus(); // they moved on while waiting
      auth.signInWithEmail.mockClear();
      pending.reject(new Error('Too many attempts.'));
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      expect(document.activeElement?.id).toBe('email');
    });
  });
});
