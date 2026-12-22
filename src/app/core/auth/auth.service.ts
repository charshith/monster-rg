import { Injectable, computed, signal } from '@angular/core';
import { FirebaseError, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { environment } from '../../../environments/environment';

/** Firebase codes where the guest simply closed or abandoned the Google popup. */
const SILENT_GOOGLE_CODES = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

const WRONG_CREDENTIALS = "That email and password don't match. Please try again, or reset your password.";
const SIGN_IN_UNAVAILABLE = "Sign-in isn't available right now. This is on our side, so please try again later.";

const FRIENDLY_MESSAGES: Readonly<Record<string, string>> = {
  // Newer projects return invalid-credential. Older ones say which part was wrong,
  // but we give one answer so the form can't be used to find out which emails have accounts.
  'auth/invalid-credential': WRONG_CREDENTIALS,
  'auth/user-not-found': WRONG_CREDENTIALS,
  'auth/wrong-password': WRONG_CREDENTIALS,
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/missing-email': 'Please enter your email address.',
  'auth/user-disabled': 'This account has been turned off. Please contact the resort team.',
  'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
  'auth/network-request-failed':
    "We couldn't reach the server. Please check your internet connection and try again.",
  'auth/popup-blocked': 'Your browser blocked the Google window. Please allow pop-ups and try again.',
  'auth/operation-not-supported-in-this-environment':
    "Google sign-in doesn't work inside this app's browser. Open this page in Safari or Chrome, or sign in with email.",
  'auth/account-exists-with-different-credential':
    'This email already signs in a different way. Please use your email and password instead.',
  // Setup problems (provider off, domain not allowed). Not the guest's fault.
  'auth/operation-not-allowed': SIGN_IN_UNAVAILABLE,
  'auth/configuration-not-found': SIGN_IN_UNAVAILABLE,
  'auth/unauthorized-domain': SIGN_IN_UNAVAILABLE,
  'auth/internal-error': SIGN_IN_UNAVAILABLE,
};

const FALLBACK_MESSAGE = 'We could not sign you in just now. Please try again.';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly auth = getAuth(initializeApp(environment.firebase));
  private readonly user = signal<User | null>(null);

  readonly currentUser = this.user.asReadonly();
  readonly uid = computed(() => this.user()?.uid ?? null);
  readonly email = computed(() => this.user()?.email ?? null);
  readonly displayName = computed(() => {
    const user = this.user();
    return user?.displayName ?? user?.email ?? null;
  });

  constructor() {
    // Also fires when the guest signs out in another tab, because Firebase syncs sessions across tabs.
    onAuthStateChanged(this.auth, (user) => this.user.set(user));
  }

  /** Resolves once Firebase has restored any saved session, so guards never flash the wrong page. */
  async whenReady(): Promise<void> {
    await this.auth.authStateReady();
  }

  isSignedIn(): boolean {
    return this.auth.currentUser !== null;
  }

  async signInWithEmail(email: string, password: string): Promise<void> {
    try {
      await signInWithEmailAndPassword(this.auth, email, password);
    } catch (error) {
      throw new Error(toFriendlyMessage(error));
    }
  }

  /** Resolves quietly if the guest closes the popup; throws only for real failures. */
  async signInWithGoogle(): Promise<void> {
    try {
      await signInWithPopup(this.auth, new GoogleAuthProvider());
    } catch (error) {
      if (error instanceof FirebaseError && SILENT_GOOGLE_CODES.has(error.code)) {
        return;
      }
      throw new Error(toFriendlyMessage(error));
    }
  }

  /**
   * Firebase doesn't reveal whether the account exists (email enumeration protection),
   * so callers should show the same message either way.
   */
  async sendPasswordReset(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(this.auth, email);
    } catch (error) {
      // Projects without enumeration protection report unknown emails. Treat it as sent, like newer projects do.
      if (error instanceof FirebaseError && error.code === 'auth/user-not-found') {
        return;
      }
      throw new Error(toFriendlyMessage(error));
    }
  }

  signOut(): Promise<void> {
    return signOut(this.auth);
  }
}

function toFriendlyMessage(error: unknown): string {
  return (error instanceof FirebaseError && FRIENDLY_MESSAGES[error.code]) || FALLBACK_MESSAGE;
}
