import { inject, Injectable } from '@angular/core';
import forestImages from '../../assets/forest/images.json';
import { FirebaseAuthService } from './firebase-auth.service';

const imageStore = 'forestImages';
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxImageSize = 5 * 1024 * 1024;

export function validateForestPhoto(image: Blob): void {
  if (!imageTypes.includes(image.type) || image.size === 0 || image.size > maxImageSize) {
    throw new Error('Choose a JPG, PNG, or WebP image up to 5 MB.');
  }
}

@Injectable({ providedIn: 'root' })
export class ForestImageService {
  private readonly auth = inject(FirebaseAuthService);
  readonly defaultImage = forestImages.clickImage;

  async loadCustomImage(): Promise<Blob | null> {
    const uid = this.auth.userId();
    if (uid === null) {
      return null;
    }

    const image: unknown = await this.withImageStore('readonly', (store) => store.get(uid));
    return image instanceof Blob ? image : null;
  }

  async saveCustomImage(image: Blob): Promise<void> {
    const uid = this.requireUserId();
    validateForestPhoto(image);
    await this.withImageStore('readwrite', (store) => store.put(image, uid));
  }

  async useDefaultImage(): Promise<void> {
    const uid = this.requireUserId();
    await this.withImageStore('readwrite', (store) => store.delete(uid));
  }

  private requireUserId(): string {
    const uid = this.auth.userId();
    if (uid === null) {
      throw new Error('Sign in to change your forest image.');
    }
    return uid;
  }

  private openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('shroom-clicker', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(imageStore);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  private async withImageStore<Result>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<Result>,
  ): Promise<Result> {
    const database = await this.openDatabase();

    try {
      return await new Promise<Result>((resolve, reject) => {
        const transaction = database.transaction(imageStore, mode);
        const request = run(transaction.objectStore(imageStore));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error ?? new Error('Could not access the forest image.'));
      });
    } finally {
      database.close();
    }
  }
}
