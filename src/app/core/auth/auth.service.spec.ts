import { TestBed } from '@angular/core/testing';
import { FirebaseError } from 'firebase/app';
import { AuthService } from './auth.service';
import { AuthUser, FirebaseAuthClient } from './firebase-auth-client';

/**
 * AuthService is tested against a fake FirebaseAuthClient provided through TestBed, so these tests
 * check our behavior (the messages guests see, how each failure is handled), not Firebase itself.
 * The fake is a plain object, so it holds however many other specs have loaded the real SDK.
 */
class FakeAuthClient {
  currentUser: AuthUser | null = null;
  private listener: ((user: AuthUser | null) => void) | undefined;

  readonly ready = vi.fn().mockResolvedValue(undefined);
  readonly signInWithEmail = vi.fn().mockResolvedValue(undefined);
  readonly signInWithGooglePopup = vi.fn().mockResolvedValue(undefined);
  readonly sendPasswordReset = vi.fn().mockResolvedValue(undefined);
  readonly signOut = vi.fn().mockResolvedValue(undefined);

  onUserChanged(callback: (user: AuthUser | null) => void): () => void {
    this.listener = callback;
    return () => (this.listener = undefined);
  }

  /** Simulates Firebase reporting a sign-in or sign-out. */
  emit(user: AuthUser | null): void {
    this.currentUser = user;
    this.listener?.(user);
  }
}

const failure = (code: string) => new FirebaseError(code, code);

describe('AuthService', () => {
  let client: FakeAuthClient;
  let service: AuthService;

  beforeEach(() => {
    client = new FakeAuthClient();
    TestBed.configureTestingModule({ providers: [{ provide: FirebaseAuthClient, useValue: client }] });
    service = TestBed.inject(AuthService);
  });

  describe('signing in with email', () => {
    it('passes the email and password to Firebase', async () => {
      await service.signInWithEmail('guest@example.com', 'secret123');
      expect(client.signInWithEmail).toHaveBeenCalledWith('guest@example.com', 'secret123');
    });

    it.each(['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password'])(
      'gives one answer for %s, so the form cannot be used to find out which emails have accounts',
      async (code) => {
        client.signInWithEmail.mockRejectedValue(failure(code));
        await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow("That email and password don't match");
      },
    );

    it.each([
      ['auth/invalid-email', 'valid email address'],
      ['auth/user-disabled', 'turned off'],
      ['auth/too-many-requests', 'Too many attempts'],
      ['auth/network-request-failed', 'internet connection'],
    ])('explains %s in plain language', async (code, expected) => {
      client.signInWithEmail.mockRejectedValue(failure(code));
      await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow(expected);
    });

    it.each(['auth/operation-not-allowed', 'auth/configuration-not-found', 'auth/unauthorized-domain'])(
      "says %s is on our side, not the guest's",
      async (code) => {
        client.signInWithEmail.mockRejectedValue(failure(code));
        await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow('on our side');
      },
    );

    it('never shows a raw Firebase error to the guest', async () => {
      client.signInWithEmail.mockRejectedValue(failure('auth/something-new-and-strange'));
      await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow('We could not sign you in just now');

      client.signInWithEmail.mockRejectedValue(new TypeError('x is not a function'));
      await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow('We could not sign you in just now');
    });
  });

  describe('signing in with Google', () => {
    it('opens the Google popup', async () => {
      await service.signInWithGoogle();
      expect(client.signInWithGooglePopup).toHaveBeenCalledTimes(1);
    });

    it.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request'])(
      'resolves quietly when the guest backs out (%s)',
      async (code) => {
        client.signInWithGooglePopup.mockRejectedValue(failure(code));
        await expect(service.signInWithGoogle()).resolves.toBeUndefined();
      },
    );

    it('explains a blocked popup', async () => {
      client.signInWithGooglePopup.mockRejectedValue(failure('auth/popup-blocked'));
      await expect(service.signInWithGoogle()).rejects.toThrow('allow pop-ups');
    });

    it('suggests another browser when Google sign-in cannot work inside an in-app browser', async () => {
      client.signInWithGooglePopup.mockRejectedValue(failure('auth/operation-not-supported-in-this-environment'));
      await expect(service.signInWithGoogle()).rejects.toThrow('Safari or Chrome');
    });
  });

  describe('password reset', () => {
    it('sends the reset link to the given email', async () => {
      await service.sendPasswordReset('guest@example.com');
      expect(client.sendPasswordReset).toHaveBeenCalledWith('guest@example.com');
    });

    it('treats an unknown email as sent, so it cannot reveal who has an account', async () => {
      client.sendPasswordReset.mockRejectedValue(failure('auth/user-not-found'));
      await expect(service.sendPasswordReset('nobody@example.com')).resolves.toBeUndefined();
    });

    it('still reports real problems, such as being rate limited', async () => {
      client.sendPasswordReset.mockRejectedValue(failure('auth/too-many-requests'));
      await expect(service.sendPasswordReset('a@b.com')).rejects.toThrow('Too many attempts');
    });
  });

  describe('session', () => {
    it('signs out through Firebase', async () => {
      await service.signOut();
      expect(client.signOut).toHaveBeenCalledTimes(1);
    });

    it('waits for Firebase to restore a saved session, so a refresh does not look signed out', async () => {
      let restored = false;
      client.ready.mockReturnValue(new Promise<void>((resolve) => setTimeout(() => ((restored = true), resolve()), 10)));

      await service.whenReady();
      expect(restored).toBe(true);
    });

    it('is signed in only when Firebase has a current user', () => {
      expect(service.isSignedIn()).toBe(false);
      client.currentUser = { uid: 'u1', email: null, displayName: null };
      expect(service.isSignedIn()).toBe(true);
    });

    it('starts signed out, with no name, email or id', () => {
      expect(service.isSignedIn()).toBe(false);
      expect(service.uid()).toBeNull();
      expect(service.email()).toBeNull();
      expect(service.displayName()).toBeNull();
    });

    it('exposes the signed-in guest, preferring their name over their email', () => {
      client.emit({ uid: 'u1', email: 'harshith@example.com', displayName: 'Harshith Kumar' });
      expect(service.uid()).toBe('u1');
      expect(service.email()).toBe('harshith@example.com');
      expect(service.displayName()).toBe('Harshith Kumar');

      client.emit({ uid: 'u1', email: 'harshith@example.com', displayName: null });
      expect(service.displayName()).toBe('harshith@example.com');

      client.emit(null);
      expect(service.uid()).toBeNull();
    });
  });
});
