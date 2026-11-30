import { Component, inject, signal, type Signal } from '@angular/core';
import { FormsModule, type NgForm } from '@angular/forms';
import { IonButton, IonContent, IonHeader, IonInput, IonTitle, IonToolbar } from '@ionic/angular';
import { FirebaseError } from 'firebase/app';
import { FirebaseAuthService } from '../services/firebase-auth.service';
import { GameService } from '../services/game.service';

type ProgressGame = {
  readonly points: Signal<number>;
  readonly level?: Signal<number>;
  readonly xp?: Signal<number>;
  readonly nextLevelXp?: Signal<number>;
  readonly progressLoading?: Signal<boolean>;
  readonly cloudSaveStatus?: Signal<string>;
  retryCloudSave?(): Promise<void>;
};

type AccountAuth = {
  readonly userId: Signal<string | null>;
  register(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
};

const authErrors: Record<string, string> = {
  'auth/invalid-credential': 'Check your email and password.',
  'auth/email-already-in-use': 'This email is already registered.',
  'auth/weak-password': 'Choose a stronger password.',
  'auth/network-request-failed': 'Check your connection and try again.',
};

function getAccountAuth(auth: FirebaseAuthService | AccountAuth): AccountAuth | null {
  return 'register' in auth ? auth : null;
}

@Component({
  selector: 'app-tab3',
  templateUrl: 'tab3.page.html',
  imports: [FormsModule, IonButton, IonContent, IonHeader, IonInput, IonTitle, IonToolbar],
})
export class Tab3Page {
  readonly game: ProgressGame = inject(GameService);
  readonly account = getAccountAuth(inject(FirebaseAuthService));
  readonly creatingAccount = signal(false);
  readonly accountBusy = signal(false);
  readonly accountError = signal('');

  email = '';
  password = '';

  toggleAccountMode(): void {
    this.creatingAccount.update((creating) => !creating);
    this.accountError.set('');
    this.password = '';
  }

  async submitAccount(form: NgForm): Promise<void> {
    if (!this.account || !form.valid || this.accountBusy()) {
      return;
    }

    this.accountBusy.set(true);
    this.accountError.set('');

    try {
      if (this.creatingAccount()) {
        await this.account.register(this.email, this.password);
      } else {
        await this.account.signIn(this.email, this.password);
      }
      this.password = '';
      this.creatingAccount.set(false);
    } catch (error) {
      const fallback = this.creatingAccount() ? 'Could not create your account.' : 'Could not sign in.';
      this.accountError.set(error instanceof FirebaseError ? authErrors[error.code] ?? fallback : fallback);
    } finally {
      this.accountBusy.set(false);
    }
  }

  async signOut(): Promise<void> {
    if (!this.account || this.accountBusy()) {
      return;
    }

    this.accountBusy.set(true);
    this.accountError.set('');

    try {
      const saveStatus = this.game.cloudSaveStatus?.();
      if (saveStatus === 'pending' || saveStatus === 'saving') {
        await this.game.retryCloudSave?.();
      }
      await this.account.signOut();
    } catch {
      this.accountError.set('Could not sign out. Try again.');
    } finally {
      this.accountBusy.set(false);
    }
  }
}
