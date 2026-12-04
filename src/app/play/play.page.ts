import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Camera } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { IonContent, IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { cameraOutline, imageOutline, refreshOutline, volumeHighOutline, volumeMuteOutline } from 'ionicons/icons';
import { ForestBuildingsComponent } from '../forest/forest-buildings.component';
import { FirebaseAuthService } from '../services/firebase-auth.service';
import { ForestImageService } from '../services/forest-image.service';
import { GameAudioService } from '../services/game-audio.service';
import { GameService } from '../services/game.service';
import { ShopImageService } from '../services/shop-image.service';
import { GameImageDirective } from '../shared/game-image.directive';
import { GameNumberPipe } from '../shared/game-number.pipe';
import { ForestShopComponent } from '../shop/forest-shop.component';

type HarvestSource = 'tap' | 'gnomes' | 'forest';

const gnomeRingCapacities = [12, 16, 20];
const fireflyAuraThreshold = 5;

type HarvestBurst = {
  id: number;
  shrooms: number;
  x: number;
  y: number;
  source: HarvestSource;
  scale: number;
};

@Component({
  selector: 'app-play',
  templateUrl: './play.page.html',
  styleUrls: [
    './play-header.scss',
    './play.page.scss',
    './shroom-target.scss',
    './harvest-animations.scss',
    './forest-effects.scss',
  ],
  imports: [
    ForestBuildingsComponent,
    ForestShopComponent,
    GameImageDirective,
    GameNumberPipe,
    IonContent,
    IonIcon,
    RouterLink,
  ],
})
export class PlayPage {
  private readonly forestImages = inject(ForestImageService);
  private readonly shopImages = inject(ShopImageService);
  private readonly clearing = viewChild.required<ElementRef<HTMLElement>>('clearing');
  private readonly shroomTarget = viewChild.required<ElementRef<HTMLButtonElement>>('shroomTarget');
  private readonly photoRevision = signal(0);
  private tapAnimation?: Animation;
  private nextBurstId = 0;
  private playVisible = false;

  readonly game = inject(GameService);
  readonly audio = inject(GameAudioService);
  readonly userId = inject(FirebaseAuthService).userId;
  readonly defaultImage = this.forestImages.defaultImage;
  readonly gnomeImage = computed(() => this.shopImages.imageFor(this.game.gnome.id, this.game.gnome.image));
  readonly photoUrl = signal<string | null>(null);
  readonly photoBusy = signal(false);
  readonly photoError = signal('');
  readonly bursts = signal<HarvestBurst[]>([]);
  readonly levelNotice = signal<number | null>(null);
  readonly gnomeRings = computed(() => {
    const rings: number[][] = [];
    let remainingGnomes = this.game.gnomeCount();

    for (const capacity of gnomeRingCapacities) {
      const count = Math.min(remainingGnomes, capacity);
      if (count === 0) {
        break;
      }

      rings.push(Array.from({ length: count }, (_, index) => index * 360 / count));
      remainingGnomes -= count;
    }

    return rings.map((angles, index) => ({
      angles,
      inset: 6.5 + (rings.length - index - 1) * 9.1,
    }));
  });
  readonly extraRings = computed(() => Math.max(0, this.gnomeRings().length - 1));
  readonly gnomeTapInterval = computed(() => 0.2 + 0.8 / this.game.gnomeClicksPerSecond());
  readonly auraSpread = computed(() => {
    const strength = this.game.auraStrength();
    return strength / (strength + 5);
  });
  readonly firefliesVisible = computed(() => this.game.auraStrength() >= fireflyAuraThreshold);
  readonly fireflyPositions = [[14, 28], [29, 13], [54, 18], [79, 24], [87, 50], [74, 73], [52, 83], [22, 68]];

  constructor() {
    addIcons({ cameraOutline, imageOutline, refreshOutline, volumeHighOutline, volumeMuteOutline });
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const clearing = this.clearing().nativeElement;
      const onGnomeTap = (event: AnimationEvent) => {
        if (this.playVisible && this.game.appActive()
          && event.target instanceof HTMLElement && event.target.classList.contains('gnome-lunge')) {
          this.animateTap();
        }
      };
      clearing.addEventListener('animationiteration', onGnomeTap);
      destroyRef.onDestroy(() => {
        clearing.removeEventListener('animationiteration', onGnomeTap);
        this.tapAnimation?.cancel();
      });
    });

    this.game.automaticHarvests.pipe(takeUntilDestroyed()).subscribe(({ gnomes, forest }) => {
      if (this.playVisible) {
        const gnomesOnLeft = Math.random() < 0.5;
        this.showAutomaticHarvest(gnomes, gnomesOnLeft, 'gnomes');
        this.showAutomaticHarvest(forest, !gnomesOnLeft, 'forest');
      }
    });
    this.game.levelUps.pipe(takeUntilDestroyed()).subscribe((level) => {
      if (this.playVisible) {
        this.levelNotice.set(level);
      }
    });

    effect(() => {
      if (this.game.xp() === 0) {
        this.bursts.set([]);
        this.levelNotice.set(null);
      }
    });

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

  ionViewWillEnter(): void {
    this.playVisible = true;
  }

  ionViewWillLeave(): void {
    this.playVisible = false;
    this.tapAnimation?.cancel();
    this.bursts.set([]);
    this.levelNotice.set(null);
  }

  harvest(event: MouseEvent): void {
    this.audio.startMusic();
    const shrooms = this.game.tapMycelium();
    if (shrooms <= 0) {
      return;
    }

    this.animateTap();
    const field = (event.currentTarget as HTMLButtonElement).parentElement?.getBoundingClientRect();
    const x = event.detail && field?.width ? (event.clientX - field.left) * 100 / field.width : 50;
    const y = event.detail && field?.height ? (event.clientY - field.top) * 100 / field.height : 50;
    this.showHarvest(shrooms, x, y, 'tap');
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

  removeBurst(id: number): void {
    this.bursts.update((bursts) => bursts.filter((burst) => burst.id !== id));
  }

  dismissLevelNotice(level: number): void {
    if (this.levelNotice() === level) {
      this.levelNotice.set(null);
    }
  }

  private showAutomaticHarvest(shrooms: number, left: boolean, source: 'gnomes' | 'forest'): void {
    if (shrooms > 0) {
      const x = (left ? 22 : 61) + Math.random() * 17;
      const y = 36 + Math.random() * 24;
      this.showHarvest(shrooms, x, y, source);
    }
  }

  private animateTap(): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    if (!this.tapAnimation) {
      this.tapAnimation = this.shroomTarget().nativeElement.animate(
        [{ scale: '0.945' }, { scale: '1' }],
        { duration: 180, easing: 'ease-out' },
      );
      return;
    }

    this.tapAnimation.currentTime = 0;
    if (this.tapAnimation.playState !== 'running') {
      this.tapAnimation.play();
    }
  }

  private showHarvest(shrooms: number, x: number, y: number, source: HarvestSource): void {
    const scale = 1 + Math.min(0.35, Math.log2(shrooms) / 18);
    const burst = { id: ++this.nextBurstId, shrooms, x, y, source, scale };
    this.bursts.update((bursts) => [...bursts.slice(-15), burst]);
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
