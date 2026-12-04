import { effect, inject, Injectable, signal } from '@angular/core';
import { Bytes, collection, doc, getDocs, setDoc } from 'firebase/firestore/lite';
import { firestore } from '../firebase.client';
import { FirebaseAuthService } from './firebase-auth.service';
import { validateForestPhoto } from './forest-image.service';

const maxThumbnailSize = 256 * 1024;

@Injectable({ providedIn: 'root' })
export class ShopImageService {
  private readonly auth = inject(FirebaseAuthService);
  private readonly photos = signal<{ uid: string; urls: Record<string, string> } | null>(null);
  private readonly loadingState = signal(false);
  private readonly loadErrorState = signal('');

  readonly loading = this.loadingState.asReadonly();
  readonly loadError = this.loadErrorState.asReadonly();

  constructor() {
    effect((onCleanup) => {
      const uid = this.auth.userId();
      this.photos.set(null);
      this.loadErrorState.set('');
      this.loadingState.set(Boolean(uid));
      if (!uid) {
        return;
      }

      let active = true;
      onCleanup(() => { active = false; });
      const currentAccount = () => active && this.auth.userId() === uid;

      void getDocs(collection(firestore, 'playerProgress', uid, 'shopImages'))
        .then((snapshot) => {
          if (!currentAccount()) {
            return;
          }

          const urls: Record<string, string> = {};
          for (const photo of snapshot.docs) {
            const { image, contentType } = photo.data();
            if (image instanceof Bytes && (contentType === 'image/webp' || contentType === 'image/png')) {
              urls[photo.id] = this.imageUrl(image, contentType);
            }
          }
          this.photos.update((photos) => ({
            uid,
            urls: { ...urls, ...(photos?.uid === uid ? photos.urls : {}) },
          }));
        })
        .catch((error: unknown) => {
          if (currentAccount()) {
            console.error('Could not load shop photos.', error);
            this.loadErrorState.set('Could not load your saved shop photos.');
          }
        })
        .finally(() => {
          if (currentAccount()) {
            this.loadingState.set(false);
          }
        });
    });
  }

  imageFor(itemId: string, defaultImage: string): string {
    const photos = this.photos();
    return photos?.uid === this.auth.userId() ? photos.urls[itemId] ?? defaultImage : defaultImage;
  }

  async savePhoto(itemId: string, photo: File): Promise<void> {
    const uid = this.auth.userId();
    if (!uid) {
      throw new Error('Sign in to save shop photos.');
    }

    validateForestPhoto(photo);
    const thumbnail = await this.createThumbnail(photo);
    const image = Bytes.fromUint8Array(new Uint8Array(await thumbnail.arrayBuffer()));
    if (this.auth.userId() !== uid) {
      return;
    }

    try {
      await setDoc(doc(firestore, 'playerProgress', uid, 'shopImages', itemId), {
        image,
        contentType: thumbnail.type,
      });
    } catch (error) {
      console.error('Could not save shop photo.', error);
      throw new Error('Could not save your shop photo.');
    }

    if (this.auth.userId() === uid) {
      this.photos.update((photos) => ({
        uid,
        urls: {
          ...(photos?.uid === uid ? photos.urls : {}),
          [itemId]: this.imageUrl(image, thumbnail.type),
        },
      }));
    }
  }

  private imageUrl(image: Bytes, contentType: string): string {
    return `data:${contentType};base64,${image.toBase64()}`;
  }

  private async createThumbnail(photo: Blob): Promise<Blob> {
    const image = await createImageBitmap(photo).catch(() => {
      throw new Error('Could not open this photo.');
    });

    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Could not resize this photo.');
      }

      const resize = (maxSide: number) => {
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        return new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((thumbnail) => {
            if (thumbnail) {
              resolve(thumbnail);
            } else {
              reject(new Error('Could not resize this photo.'));
            }
          }, 'image/webp', 0.82);
        });
      };

      const thumbnail = await resize(512);
      return thumbnail.size <= maxThumbnailSize ? thumbnail : await resize(240);
    } finally {
      image.close();
    }
  }
}
