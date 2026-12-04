import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { GameService } from './game.service';

const purchaseSounds = new Map([
  ['gnome-house', 'rock.mp3'],
  ['fallen-log', 'losiento.mp3'],
  ['elder-tree', 'sekunda.mp3'],
  ['forest-gnome', 'gnome.mp3'],
]);

@Injectable({ providedIn: 'root' })
export class GameAudioService {
  private readonly game = inject(GameService);
  private readonly music = new Audio();
  private readonly purchaseSound = new Audio();
  private readonly mutedState = signal(false);
  private musicRequested = false;

  readonly muted = this.mutedState.asReadonly();

  constructor() {
    this.music.preload = 'none';
    this.music.src = 'assets/audio/overture.mp3';
    this.music.loop = true;
    this.music.volume = 0.25;
    this.purchaseSound.preload = 'none';
    this.purchaseSound.volume = 0.2;

    effect(() => {
      if (this.game.appActive() && !this.muted()) {
        this.resumeMusic();
      } else {
        this.pauseAudio();
      }
    });

    inject(DestroyRef).onDestroy(() => this.pauseAudio());
  }

  startMusic(): void {
    this.musicRequested = true;
    if (this.game.appActive() && !this.muted()) {
      this.resumeMusic();
    }
  }

  toggleMuted(): void {
    this.mutedState.update((muted) => !muted);
    if (this.muted()) {
      this.pauseAudio();
    } else {
      this.startMusic();
    }
  }

  playPurchase(itemId: string): void {
    this.startMusic();
    const sound = purchaseSounds.get(itemId);
    if (!sound || this.muted() || !this.game.appActive()) {
      return;
    }

    this.purchaseSound.src = `assets/audio/${sound}`;
    void this.purchaseSound.play().catch(() => undefined);
  }

  private resumeMusic(): void {
    if (this.musicRequested && this.music.paused) {
      void this.music.play().catch(() => undefined);
    }
  }

  private pauseAudio(): void {
    if (!this.music.paused) {
      this.music.pause();
    }
    if (!this.purchaseSound.paused) {
      this.purchaseSound.pause();
    }
  }
}
