import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Camera } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { IonButton, IonCard, IonCardContent, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { FirebaseAuthService } from '../services/firebase-auth.service';
import { ForestImageService } from '../services/forest-image.service';
import { GameService } from '../services/game.service';

@Component({
  selector: 'app-play',
  templateUrl: './play.page.html',
  styleUrls: ['./play.page.scss'],
  imports: [IonButton, IonCard, IonCardContent, IonContent, IonHeader, IonTitle, IonToolbar, RouterLink],
})
export class PlayPage {
  private readonly forestImages = inject(ForestImageService);
  private readonly photoRevision = signal(0);

  readonly game = inject(GameService);
  readonly userId = inject(FirebaseAuthService).userId;
  readonly defaultImage = this.forestImages.defaultImage;
  readonly photoUrl = signal<string | null>(null);
  readonly photoBusy = signal(false);
  readonly photoError = signal('');

  constructor() {
    effect((onCleanup) => {
      const userId = this.userId();
      this.photoRevision();
      this.photoUrl.set(null);
      this.photoError.set('');

      if (userId === null) {
        return;
      }

      let active = true;
      let objectUrl: string | undefined;
      onCleanup(() => {
        active = false;
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      });

      void this.forestImages.loadCustomImage().then((photo) => {
        if (active && photo && this.userId() === userId) {
          objectUrl = URL.createObjectURL(photo);
          this.photoUrl.set(objectUrl);
        }
      }).catch(() => {
        if (active && this.userId() === userId) {
          this.photoError.set('Could not load your saved photo.');
        }
      });
    });
  }

  async selectPhoto(input: HTMLInputElement): Promise<void> {
    const photo = input.files?.item(0);
    input.value = '';
    if (photo) {
      await this.changePhoto(() => this.forestImages.saveCustomImage(photo));
    }
  }

  async takePhoto(): Promise<void> {
    await this.changePhoto(async (userId) => {
      if (!Capacitor.isNativePlatform() && !customElements.get('pwa-camera-modal')) {
        const { defineCustomElements } = await import('@ionic/pwa-elements/loader');
        await defineCustomElements(window);
      }

      const photo = await Camera.takePhoto({ quality: 85, targetWidth: 1600, targetHeight: 1600 });
      if (!photo.webPath) {
        throw new Error('Could not open the photo.');
      }

      try {
        const response = await fetch(photo.webPath);
        if (!response.ok) {
          throw new Error('Could not read the photo.');
        }
        const image = await response.blob();
        if (this.userId() === userId) {
          await this.forestImages.saveCustomImage(image);
        }
      } finally {
        if (photo.webPath.startsWith('blob:')) {
          URL.revokeObjectURL(photo.webPath);
        }
      }
    });
  }

  useDefaultPhoto(): Promise<void> {
    return this.changePhoto(() => this.forestImages.useDefaultImage());
  }

  private async changePhoto(change: (userId: string) => Promise<void>): Promise<void> {
    const userId = this.userId();
    if (userId === null || this.photoBusy()) {
      return;
    }

    this.photoBusy.set(true);
    this.photoError.set('');
    try {
      await change(userId);
      if (this.userId() === userId) {
        this.photoRevision.update((revision) => revision + 1);
      }
    } catch (error) {
      if (this.userId() === userId && !this.wasCancelled(error)) {
        this.photoError.set(error instanceof Error ? error.message : 'Could not change the forest photo.');
      }
    } finally {
      this.photoBusy.set(false);
    }
  }

  private wasCancelled(error: unknown): boolean {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'OS-PLUG-CAMR-0006') {
      return true;
    }
    return error instanceof Error && /cancelled|canceled/i.test(error.message);
  }
}
