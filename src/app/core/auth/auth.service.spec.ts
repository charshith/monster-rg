import { TestBed } from '@angular/core/testing';
import { FirebaseError } from 'firebase/app';
import * as firebaseAuth from 'firebase/auth';
import { AuthService } from './auth.service';

// Firebase is replaced by a fake, so these tests check our behavior: the messages guests see
// and how each failure is handled, not Firebase itself.
vi.mock('firebase/app', () => {
  class FirebaseError extends Error {
    constructor(
      readonly code: string,
      message = code,
    ) {
      super(message);
    }
  }
  return { FirebaseError, initializeApp: vi.fn(() => ({})) };
});

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {},
  getAuth: vi.fn(() => ({ currentUser: null, authStateReady: vi.fn().mockResolvedValue(undefined) })),
  onAuthStateChanged: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}));

const failure = (code: string) => new FirebaseError(code, code);

describe('AuthService', () => {
  let service: AuthService;
  const mocked = vi.mocked(firebaseAuth);

  beforeEach(() => {
    vi.clearAllMocks();
    service = TestBed.inject(AuthService);
  });

  describe('signing in with email', () => {
    it('passes the email and password to Firebase', async () => {
      mocked.signInWithEmailAndPassword.mockResolvedValue({} as never);
      await service.signInWithEmail('guest@example.com', 'secret123');
      expect(mocked.signInWithEmailAndPassword).toHaveBeenCalledWith(expect.anything(), 'guest@example.com', 'secret123');
    });

    it.each(['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password'])(
      'gives one answer for %s, so the form cannot be used to find out which emails have accounts',
      async (code) => {
        mocked.signInWithEmailAndPassword.mockRejectedValue(failure(code));
        await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow("That email and password don't match");
      },
    );

    it.each([
      ['auth/invalid-email', 'valid email address'],
      ['auth/user-disabled', 'turned off'],
      ['auth/too-many-requests', 'Too many attempts'],
      ['auth/network-request-failed', 'internet connection'],
    ])('explains %s in plain language', async (code, expected) => {
      mocked.signInWithEmailAndPassword.mockRejectedValue(failure(code));
      await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow(expected);
    });

    it.each(['auth/operation-not-allowed', 'auth/configuration-not-found', 'auth/unauthorized-domain'])(
      'says %s is on our side, not the guest\'s',
      async (code) => {
        mocked.signInWithEmailAndPassword.mockRejectedValue(failure(code));
        await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow('on our side');
      },
    );

    it('never shows a raw Firebase error to the guest', async () => {
      mocked.signInWithEmailAndPassword.mockRejectedValue(failure('auth/something-new-and-strange'));
      await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow('We could not sign you in just now');

      mocked.signInWithEmailAndPassword.mockRejectedValue(new TypeError('x is not a function'));
      await expect(service.signInWithEmail('a@b.com', 'x')).rejects.toThrow('We could not sign you in just now');
    });
  });

  describe('signing in with Google', () => {
    it('opens the Google popup', async () => {
      mocked.signInWithPopup.mockResolvedValue({} as never);
      await service.signInWithGoogle();
      expect(mocked.signInWithPopup).toHaveBeenCalledTimes(1);
    });

    it.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request'])(
      'resolves quietly when the guest backs out (%s)',
      async (code) => {
        mocked.signInWithPopup.mockRejectedValue(failure(code));
        await expect(service.signInWithGoogle()).resolves.toBeUndefined();
      },
    );

    it('explains a blocked popup', async () => {
      mocked.signInWithPopup.mockRejectedValue(failure('auth/popup-blocked'));
      await expect(service.signInWithGoogle()).rejects.toThrow('allow pop-ups');
    });

    it('suggests another browser when Google sign-in cannot work inside an in-app browser', async () => {
      mocked.signInWithPopup.mockRejectedValue(failure('auth/operation-not-supported-in-this-environment'));
      await expect(service.signInWithGoogle()).rejects.toThrow('Safari or Chrome');
    });
  });

  describe('password reset', () => {
    it('sends the reset link to the given email', async () => {
      mocked.sendPasswordResetEmail.mockResolvedValue(undefined);
      await service.sendPasswordReset('guest@example.com');
      expect(mocked.sendPasswordResetEmail).toHaveBeenCalledWith(expect.anything(), 'guest@example.com');
    });

    it('treats an unknown email as sent, so it cannot reveal who has an account', async () => {
      mocked.sendPasswordResetEmail.mockRejectedValue(failure('auth/user-not-found'));
      await expect(service.sendPasswordReset('nobody@example.com')).resolves.toBeUndefined();
    });

    it('still reports real problems, such as being rate limited', async () => {
      mocked.sendPasswordResetEmail.mockRejectedValue(failure('auth/too-many-requests'));
      await expect(service.sendPasswordReset('a@b.com')).rejects.toThrow('Too many attempts');
    });
  });

  describe('session', () => {
    it('signs out through Firebase', async () => {
      mocked.signOut.mockResolvedValue(undefined);
      await service.signOut();
      expect(mocked.signOut).toHaveBeenCalledTimes(1);
    });

    it('waits for Firebase to restore a saved session, so a refresh does not look signed out', async () => {
      const firebaseAuthInstance = mocked.getAuth.mock.results[0].value as { authStateReady: ReturnType<typeof vi.fn> };
      let restored = false;
      firebaseAuthInstance.authStateReady.mockReturnValue(new Promise<void>((resolve) => setTimeout(() => ((restored = true), resolve()), 10)));

      await service.whenReady();
      expect(restored).toBe(true);
    });

    it('is signed in only when Firebase has a current user', () => {
      const firebaseAuthInstance = mocked.getAuth.mock.results[0].value as { currentUser: unknown };
      expect(service.isSignedIn()).toBe(false);
      firebaseAuthInstance.currentUser = { uid: 'u1' };
      expect(service.isSignedIn()).toBe(true);
    });

    it('starts signed out, with no name, email or id', () => {
      expect(service.isSignedIn()).toBe(false);
      expect(service.uid()).toBeNull();
      expect(service.email()).toBeNull();
      expect(service.displayName()).toBeNull();
    });

    it('exposes the signed-in guest, preferring their name over their email', () => {
      const onChange = mocked.onAuthStateChanged.mock.calls[0][1] as (user: unknown) => void;

      onChange({ uid: 'u1', email: 'harshith@example.com', displayName: 'Harshith Kumar' });
      expect(service.uid()).toBe('u1');
      expect(service.email()).toBe('harshith@example.com');
      expect(service.displayName()).toBe('Harshith Kumar');

      onChange({ uid: 'u1', email: 'harshith@example.com', displayName: null });
      expect(service.displayName()).toBe('harshith@example.com');

      onChange(null);
      expect(service.uid()).toBeNull();
    });
  });
});
