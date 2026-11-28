import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import forestImages from '../../assets/forest/images.json';
import { FirebaseAuthService } from './firebase-auth.service';
import { FirebaseProgressService } from './firebase-progress.service';

const gameSaveKey = 'mycelium-progress';
const guestSaveOwnerKey = 'mycelium-progress-guest-owner';
const cloudSaveDelay = 5000;
const cloudStartupWait = 3000;
const xpPerLevel = 100;

type ShopEffect = 'tapMultiplier' | 'gnomePower' | 'gnomeSpeed' | 'passiveIncome';

type ShopCatalogItem = {
  id: string;
  name: string;
  image: string;
  category: 'upgrade' | 'building';
  effect: ShopEffect;
  value: number;
  basePrice: number;
  description: string;
};

const shopCatalog = forestImages.shopItems as ShopCatalogItem[];

type OwnedItems = Partial<Record<string, number>>;
type CloudSaveStatus = 'signed-out' | 'pending' | 'saving' | 'saved' | 'error';

type GameProgress = {
  points: number;
  totalPoints: number;
  ownedItems: OwnedItems;
  gnomeCount: number;
  updatedAt: number;
};

const emptyProgress: GameProgress = {
  points: 0,
  totalPoints: 0,
  ownedItems: {},
  gnomeCount: 0,
  updatedAt: 0,
};

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(FirebaseAuthService);
  private readonly firebaseProgress = inject(FirebaseProgressService);
  private readonly progress = signal<GameProgress>(emptyProgress);
  private readonly loadingState = signal(true);
  private readonly cloudSaveState = signal<CloudSaveStatus>('signed-out');
  private loadPromise?: Promise<void>;
  private saveQueue = Promise.resolve();
  private playerId?: string | null;
  private playerSession = 0;
  private waitingForCloud = false;
  private cloudSaveRequest?: Promise<void>;
  private cloudSaveTimer?: ReturnType<typeof setTimeout>;
  private appActive = false;
  private productionTimer?: ReturnType<typeof setInterval>;

  readonly progressLoading = this.loadingState.asReadonly();
  readonly cloudSaveStatus = this.cloudSaveState.asReadonly();
  readonly points = computed(() => this.progress().points);
  readonly totalPoints = computed(() => this.progress().totalPoints);
  readonly xp = this.totalPoints;
  readonly level = computed(() => 1 + Math.floor(this.xp() / xpPerLevel));
  readonly nextLevelXp = computed(() => this.level() * xpPerLevel);
  readonly gnome = forestImages.gnome;
  readonly gnomeCount = computed(() => this.progress().gnomeCount);
  readonly gnomePrice = computed(() => this.gnome.basePrice * (this.gnomeCount() + 1));

  readonly shopItems = computed(() => {
    const { ownedItems } = this.progress();
    return shopCatalog.map((item) => {
      const owned = ownedItems[item.id] ?? 0;
      return {
        ...item,
        owned,
        price: item.basePrice * (owned + 1),
        tapBonus: item.effect === 'tapMultiplier' ? item.value : 0,
      };
    });
  });

  readonly pointsPerTap = computed(() => 1 + this.effectTotal('tapMultiplier'));
  readonly gnomePointsPerClick = computed(() => this.gnome.pointsPerClick + this.effectTotal('gnomePower'));
  readonly gnomeClicksPerSecond = computed(() => this.gnome.clicksPerSecond + this.effectTotal('gnomeSpeed'));
  readonly gnomePointsPerSecond = computed(() =>
    this.gnomeCount() * this.gnomeClicksPerSecond() * this.gnomePointsPerClick(),
  );
  readonly passivePointsPerSecond = computed(() => this.effectTotal('passiveIncome'));
  readonly pointsPerSecond = computed(() => this.gnomePointsPerSecond() + this.passivePointsPerSecond());
  readonly auraActive = computed(() => this.gnomePointsPerClick() > this.gnome.pointsPerClick);

  constructor() {
    const onOnline = () => {
      if (this.cloudSaveStatus() === 'error') {
        void this.retryCloudSave();
      } else {
        this.scheduleCloudSave();
      }
    };
    window.addEventListener('online', onOnline);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('online', onOnline);
      clearTimeout(this.cloudSaveTimer);
    });
  }

  load(): Promise<void> {
    this.loadPromise ??= this.initialize();
    return this.loadPromise;
  }

  tapMycelium(): void {
    if (!this.progressLoading()) {
      this.earnPoints(this.pointsPerTap());
    }
  }

  buyItem(itemId: string): boolean {
    const item = this.shopItems().find((candidate) => candidate.id === itemId);
    const progress = this.progress();
    if (this.progressLoading() || !item || progress.points < item.price) {
      return false;
    }

    this.progress.set({
      ...progress,
      points: progress.points - item.price,
      ownedItems: { ...progress.ownedItems, [item.id]: item.owned + 1 },
    });
    this.save();
    this.updateProductionTimer();
    return true;
  }

  buyGnome(): boolean {
    const progress = this.progress();
    const price = this.gnomePrice();
    if (this.progressLoading() || progress.points < price) {
      return false;
    }

    this.progress.set({
      ...progress,
      points: progress.points - price,
      gnomeCount: progress.gnomeCount + 1,
    });
    this.save();
    this.updateProductionTimer();
    return true;
  }

  retryCloudSave(): Promise<void> {
    const uid = this.playerId;
    if (!uid || this.destroyRef.destroyed) {
      return Promise.resolve();
    }

    clearTimeout(this.cloudSaveTimer);
    this.cloudSaveTimer = undefined;
    this.cloudSaveRequest ??= this.syncCloud(uid, this.playerSession);
    return this.cloudSaveRequest;
  }

  private async initialize(): Promise<void> {
    await this.watchAppState();
    if (this.destroyRef.destroyed) {
      return;
    }

    await new Promise<void>((resolve) => {
      const unsubscribe = this.auth.watchUser((uid) => {
        if (uid !== this.playerId) {
          void this.loadPlayer(uid).finally(resolve);
        }
      });
      this.destroyRef.onDestroy(() => {
        unsubscribe();
        resolve();
      });
    });
  }

  private async loadPlayer(uid: string | null): Promise<void> {
    const session = ++this.playerSession;
    this.playerId = uid;
    this.waitingForCloud = uid !== null;
    this.loadingState.set(true);
    this.progress.set(emptyProgress);
    this.cloudSaveState.set(uid === null ? 'signed-out' : 'pending');
    clearTimeout(this.cloudSaveTimer);
    this.cloudSaveTimer = undefined;
    this.cloudSaveRequest = undefined;
    this.updateProductionTimer();

    try {
      await this.saveQueue;
      const { value } = await Preferences.get({ key: this.localSaveKey(uid) });
      const cached = value === null ? undefined : this.readProgress(JSON.parse(value));
      const saved = cached ?? (uid === null ? undefined : await this.loadGuestProgress(uid, session));
      if (this.isCurrentSession(session)) {
        this.waitingForCloud = uid !== null && !cached;
        this.progress.set(saved ?? emptyProgress);
      }
    } catch (error) {
      console.error('Could not load local game progress.', error);
    }

    if (!this.isCurrentSession(session)) {
      return;
    }
    if (uid !== null) {
      await this.syncOnStartup();
    }
    if (this.isCurrentSession(session) && !this.waitingForCloud) {
      this.loadingState.set(false);
      this.updateProductionTimer();
    }
  }

  private async loadGuestProgress(uid: string, session: number): Promise<GameProgress | undefined> {
    const { value: guestSave } = await Preferences.get({ key: gameSaveKey });
    const { value: owner } = await Preferences.get({ key: guestSaveOwnerKey });
    if (guestSave === null || (owner !== null && owner !== uid) || !this.isCurrentSession(session)) {
      return;
    }

    const guest = this.readProgress(JSON.parse(guestSave));
    if (guest && guest.totalPoints > 0) {
      await Preferences.set({ key: guestSaveOwnerKey, value: uid });
      return { ...guest, updatedAt: 0 };
    }
    return undefined;
  }

  private localSaveKey(uid: string | null): string {
    return uid === null ? gameSaveKey : `${gameSaveKey}:${uid}`;
  }

  private readProgress(value: unknown): GameProgress | undefined {
    const save = value as Partial<GameProgress> | null;
    const points = save?.points ?? 0;
    if (!Number.isSafeInteger(points) || points < 0) {
      return;
    }

    const totalPoints = save?.totalPoints ?? points;
    const gnomeCount = save?.gnomeCount ?? 0;
    const updatedAt = save?.updatedAt ?? 0;
    const ownedItems: OwnedItems = {};
    for (const { id } of shopCatalog) {
      const quantity = save?.ownedItems?.[id] ?? 0;
      if (Number.isSafeInteger(quantity) && quantity > 0) {
        ownedItems[id] = quantity;
      }
    }

    return {
      points,
      totalPoints: Number.isSafeInteger(totalPoints) && totalPoints >= points ? totalPoints : points,
      ownedItems,
      gnomeCount: Number.isSafeInteger(gnomeCount) && gnomeCount >= 0 ? gnomeCount : 0,
      updatedAt: Number.isSafeInteger(updatedAt) && updatedAt >= 0 ? updatedAt : 0,
    };
  }

  private effectTotal(effect: ShopEffect): number {
    const { ownedItems } = this.progress();
    return shopCatalog
      .filter((item) => item.effect === effect)
      .reduce((total, item) => total + (ownedItems[item.id] ?? 0) * item.value, 0);
  }

  private earnPoints(earnedPoints: number): void {
    this.progress.update((progress) => ({
      ...progress,
      points: Math.min(Number.MAX_SAFE_INTEGER, progress.points + earnedPoints),
      totalPoints: Math.min(Number.MAX_SAFE_INTEGER, progress.totalPoints + earnedPoints),
    }));
    this.save();
  }

  private async watchAppState(): Promise<void> {
    let stateChanged = false;
    try {
      const listener = await App.addListener('appStateChange', ({ isActive }) => {
        stateChanged = true;
        this.setAppActive(isActive);
      });

      if (this.destroyRef.destroyed) {
        await listener.remove();
        return;
      }

      this.destroyRef.onDestroy(() => {
        this.setAppActive(false);
        void listener.remove();
      });

      const { isActive } = await App.getState();
      if (!stateChanged) {
        this.setAppActive(isActive);
      }
    } catch (error) {
      console.error('Could not track app activity.', error);
    }
  }

  private setAppActive(isActive: boolean): void {
    this.appActive = isActive && !this.destroyRef.destroyed;
    this.updateProductionTimer();
  }

  private updateProductionTimer(): void {
    if (this.appActive && !this.progressLoading() && this.pointsPerSecond() > 0) {
      this.productionTimer ??= setInterval(() => this.earnPoints(this.pointsPerSecond()), 1000);
    } else if (this.productionTimer !== undefined) {
      clearInterval(this.productionTimer);
      this.productionTimer = undefined;
    }
  }

  private save(): void {
    this.progress.update((progress) => ({
      ...progress,
      updatedAt: Math.max(Date.now(), progress.updatedAt + 1),
    }));
    this.saveLocal();
    this.scheduleCloudSave();
  }

  private saveLocal(): void {
    const key = this.localSaveKey(this.playerId ?? null);
    const value = JSON.stringify(this.progress());
    this.saveQueue = this.saveQueue
      .then(() => Preferences.set({ key, value }))
      .catch((error) => console.error('Could not save local game progress.', error));
  }

  private scheduleCloudSave(): void {
    if (!this.playerId || this.progressLoading() || this.destroyRef.destroyed
      || this.cloudSaveRequest || this.cloudSaveTimer !== undefined) {
      return;
    }

    if (this.cloudSaveStatus() !== 'error') {
      this.cloudSaveState.set('pending');
    }
    this.cloudSaveTimer = setTimeout(() => void this.retryCloudSave(), cloudSaveDelay);
  }

  private async syncOnStartup(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, cloudStartupWait);
    });
    await Promise.race([this.retryCloudSave(), deadline]);
    clearTimeout(timer);
  }

  private async syncCloud(uid: string, session: number): Promise<void> {
    const snapshot = this.progress();
    let savedAt: number | undefined;
    this.cloudSaveState.set('saving');

    try {
      const stored = await this.firebaseProgress.sync(uid, snapshot);
      if (!this.isCurrentSession(session)) {
        return;
      }

      const saved = stored ? this.readProgress(stored) : snapshot;
      if (!saved) {
        throw new Error('Invalid cloud game progress.');
      }

      savedAt = saved.updatedAt;
      const restored = stored && savedAt >= this.progress().updatedAt;
      if (restored) {
        this.progress.set(saved);
      }
      if (restored || this.waitingForCloud) {
        this.saveLocal();
      }
      this.waitingForCloud = false;
      this.loadingState.set(false);
      this.updateProductionTimer();
      this.cloudSaveState.set('saved');
    } catch (error) {
      if (this.isCurrentSession(session)) {
        this.cloudSaveState.set('error');
        console.error('Could not save game progress to Firestore.', error);
      }
    } finally {
      if (this.isCurrentSession(session)) {
        this.cloudSaveRequest = undefined;
        if (savedAt !== undefined && this.progress().updatedAt > savedAt) {
          this.scheduleCloudSave();
        }
      }
    }
  }

  private isCurrentSession(session: number): boolean {
    return session === this.playerSession && !this.destroyRef.destroyed;
  }
}
