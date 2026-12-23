import { Injectable, inject } from '@angular/core';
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
import { FIREBASE_APP } from '../firebase/firebase-app';

/** The few things the app needs to know about a signed-in guest. */
export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

/**
 * A thin wrapper over the Firebase Auth SDK, with no logic of its own.
 *
 * It exists so AuthService (which holds the logic: friendly messages, quiet popup-closed handling)
 * can be tested by faking this class through TestBed. Mocking the SDK module with vi.mock does not
 * hold once other specs have loaded the real one.
 */
@Injectable({ providedIn: 'root' })
export class FirebaseAuthClient {
  private readonly auth = getAuth(inject(FIREBASE_APP));

  get currentUser(): AuthUser | null {
    return toAuthUser(this.auth.currentUser);
  }

  /** Calls back now and on every sign-in or sign-out, including from another tab. Returns an unsubscribe function. */
  onUserChanged(callback: (user: AuthUser | null) => void): () => void {
    return onAuthStateChanged(this.auth, (user) => callback(toAuthUser(user)));
  }

  /** Resolves once any saved session has been restored. */
  ready(): Promise<void> {
    return this.auth.authStateReady();
  }

  async signInWithEmail(email: string, password: string): Promise<void> {
    await signInWithEmailAndPassword(this.auth, email, password);
  }

  async signInWithGooglePopup(): Promise<void> {
    await signInWithPopup(this.auth, new GoogleAuthProvider());
  }

  sendPasswordReset(email: string): Promise<void> {
    return sendPasswordResetEmail(this.auth, email);
  }

  signOut(): Promise<void> {
    return signOut(this.auth);
  }
}

function toAuthUser(user: User | null): AuthUser | null {
  return user && { uid: user.uid, email: user.email, displayName: user.displayName };
}
