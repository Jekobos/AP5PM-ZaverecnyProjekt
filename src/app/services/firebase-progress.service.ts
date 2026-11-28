import { Injectable } from '@angular/core';
import { doc, runTransaction, type DocumentData } from 'firebase/firestore/lite';
import { firestore } from '../firebase.client';

@Injectable({ providedIn: 'root' })
export class FirebaseProgressService {
  sync(uid: string, progress: DocumentData & { updatedAt: number }): Promise<DocumentData | undefined> {
    const reference = doc(firestore, 'playerProgress', uid);

    return runTransaction(firestore, async (transaction) => {
      const saved = (await transaction.get(reference)).data();
      const updatedAt = saved?.['updatedAt'];
      if (saved && typeof updatedAt === 'number' && updatedAt >= progress.updatedAt) {
        return saved;
      }

      transaction.set(reference, progress);
      return undefined;
    });
  }
}