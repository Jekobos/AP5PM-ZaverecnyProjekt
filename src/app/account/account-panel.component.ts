import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule, type NgForm } from '@angular/forms';
import { IonContent } from '@ionic/angular';
import { FirebaseError } from 'firebase/app';
import { FirebaseAuthService } from '../services/firebase-auth.service';
import { GameService } from '../services/game.service';

const authErrors: Record<string, string> = {
  'auth/invalid-credential': 'Check your email and password.',
  'auth/email-already-in-use': 'This email is already registered.',
  'auth/weak-password': 'Choose a stronger password.',
  'auth/network-request-failed': 'Check your connection and try again.',
};

@Component({
  selector: 'app-account-panel',
  templateUrl: './account-panel.component.html',
  styleUrl: './account-panel.component.scss',
  imports: [FormsModule, IonContent],
})
export class AccountPanelComponent {
  private readonly resetAccount = signal<string | null | undefined>(undefined);

  readonly game = inject(GameService);
  readonly account = inject(FirebaseAuthService);
  readonly creatingAccount = signal(false);
  readonly accountBusy = signal(false);
  readonly accountError = signal('');
  readonly confirmingReset = computed(() => this.resetAccount() === this.account.userId());
  readonly resetMessage = signal('');
  readonly actionsBusy = computed(() => this.accountBusy() || this.game.progressResetting());

  email = '';
  password = '';

  ionViewWillLeave(): void {
    this.password = '';
    this.resetAccount.set(undefined);
  }

  toggleAccountMode(): void {
    this.creatingAccount.update((creating) => !creating);
    this.accountError.set('');
    this.password = '';
  }

  async submitAccount(form: NgForm): Promise<void> {
    if (!form.valid || this.actionsBusy()) {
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
    if (this.actionsBusy()) {
      return;
    }

    this.accountBusy.set(true);
    this.accountError.set('');

    try {
      const saveStatus = this.game.cloudSaveStatus();
      if (saveStatus === 'pending' || saveStatus === 'saving') {
        await this.game.retryCloudSave();
      }
      await this.account.signOut();
    } catch {
      this.accountError.set('Could not sign out. Try again.');
    } finally {
      this.accountBusy.set(false);
    }
  }

  toggleResetConfirmation(): void {
    this.accountError.set('');
    this.resetMessage.set('');
    this.resetAccount.set(this.confirmingReset() ? undefined : this.account.userId());
  }

  async resetProgress(): Promise<void> {
    if (!this.confirmingReset() || this.actionsBusy() || this.game.progressLoading()) {
      return;
    }

    this.accountError.set('');
    if (await this.game.resetProgress()) {
      this.resetAccount.set(undefined);
      this.resetMessage.set('Progress reset.');
    } else {
      this.accountError.set('Could not reset progress. Try again.');
    }
  }
}
