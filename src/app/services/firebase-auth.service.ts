import { Injectable, signal } from '@angular/core';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as signOutOfFirebase,
} from 'firebase/auth';
import { firebaseAuth } from '../firebase.client';

@Injectable({ providedIn: 'root' })
export class FirebaseAuthService {
  private readonly userIdState = signal<string | null>(null);
  readonly userId = this.userIdState.asReadonly();

  async initialize(): Promise<void> {
    await firebaseAuth.authStateReady();
    this.userIdState.set(firebaseAuth.currentUser?.uid ?? null);
  }

  watchUser(listener: (uid: string | null) => void): () => void {
    return onAuthStateChanged(firebaseAuth, (user) => {
      const uid = user?.uid ?? null;
      this.userIdState.set(uid);
      listener(uid);
    });
  }

  async register(email: string, password: string): Promise<void> {
    await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
  }

  async signIn(email: string, password: string): Promise<void> {
    await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  }

  signOut(): Promise<void> {
    return signOutOfFirebase(firebaseAuth);
  }
}