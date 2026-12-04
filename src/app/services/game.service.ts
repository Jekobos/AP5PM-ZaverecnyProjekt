import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { Subject } from 'rxjs';
import forestImages from '../../assets/forest/images.json';
import { FirebaseAuthService } from './firebase-auth.service';
import { FirebaseProgressService } from './firebase-progress.service';

const gameSaveKey = 'mycelium-progress';
const guestSaveOwnerKey = 'mycelium-progress-guest-owner';
const autoSaveDelay = 5 * 60 * 1000;
const cloudStartupWait = 3000;
const firstLevelXp = 500;
const levelCostGrowth = 1.6;
const shopPriceGrowth = 1.5;
const maxShrooms = Number.MAX_SAFE_INTEGER;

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
  private readonly ownedItems = computed(() => this.progress().ownedItems);
  private readonly loadingState = signal(true);
  private readonly resettingState = signal(false);
  private readonly cloudSaveState = signal<CloudSaveStatus>('signed-out');
  private readonly automaticHarvest = new Subject<{ gnomes: number; forest: number }>();
  private readonly levelUp = new Subject<number>();
  private loadPromise?: Promise<void>;
  private saveQueue = Promise.resolve();
  private playerId?: string | null;
  private playerSession = 0;
  private waitingForCloud = false;
  private cloudSaveRequest?: Promise<void>;
  private autoSaveTimer?: ReturnType<typeof setTimeout>;
  private readonly appActiveState = signal(false);
  private productionTimer?: ReturnType<typeof setInterval>;

  readonly appActive = this.appActiveState.asReadonly();
  readonly progressResetting = this.resettingState.asReadonly();
  readonly progressLoading = computed(() => this.loadingState() || this.progressResetting());
  readonly cloudSaveStatus = this.cloudSaveState.asReadonly();
  readonly automaticHarvests = this.automaticHarvest.asObservable();
  readonly levelUps = this.levelUp.asObservable();
  readonly points = computed(() => this.progress().points);
  readonly totalPoints = computed(() => this.progress().totalPoints);
  readonly xp = this.totalPoints;
  readonly levelProgress = computed(() => {
    const xp = this.xp();
    let level = 1;
    let startXp = 0;
    let nextLevelXp = firstLevelXp;

    while (xp >= nextLevelXp && nextLevelXp < maxShrooms) {
      const nextCost = Math.ceil((nextLevelXp - startXp) * levelCostGrowth);
      startXp = nextLevelXp;
      nextLevelXp = Math.min(maxShrooms, nextLevelXp + nextCost);
      level++;
    }

    return {
      level,
      nextLevelXp,
      xpInLevel: xp - startXp,
      xpForLevel: nextLevelXp - startXp,
    };
  });
  readonly gnome = forestImages.gnome;
  readonly gnomeCount = computed(() => this.progress().gnomeCount);
  readonly gnomePrice = computed(() => this.priceFor(this.gnome.basePrice, this.gnomeCount()));

  readonly shopItems = computed(() => {
    const ownedItems = this.ownedItems();
    return shopCatalog.map((item) => {
      const owned = ownedItems[item.id] ?? 0;
      return {
        ...item,
        owned,
        price: this.priceFor(item.basePrice, owned),
      };
    });
  });

  readonly pointsPerTap = computed(() => 1 + this.effectTotal('tapMultiplier'));
  readonly auraStrength = computed(() => this.effectTotal('gnomePower'));
  readonly gnomePointsPerClick = computed(() => this.gnome.pointsPerClick + this.auraStrength());
  readonly gnomeClicksPerSecond = computed(() => this.gnome.clicksPerSecond + this.effectTotal('gnomeSpeed'));
  readonly gnomePointsPerSecond = computed(() =>
    this.gnomeCount() * this.gnomeClicksPerSecond() * this.gnomePointsPerClick(),
  );
  readonly passivePointsPerSecond = computed(() => this.effectTotal('passiveIncome'));
  readonly pointsPerSecond = computed(() =>
    Math.min(maxShrooms, this.gnomePointsPerSecond() + this.passivePointsPerSecond()),
  );

  constructor() {
    const onOnline = () => {
      if (this.cloudSaveStatus() === 'error') {
        void this.retryCloudSave();
      }
    };
    window.addEventListener('online', onOnline);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('online', onOnline);
      this.savePendingLocally();
    });
  }

  load(): Promise<void> {
    this.loadPromise ??= this.initialize();
    return this.loadPromise;
  }

  tapMycelium(): number {
    return this.progressLoading() ? 0 : this.earnPoints(this.pointsPerTap());
  }

  buyItem(itemId: string): boolean {
    const item = this.shopItems().find((candidate) => candidate.id === itemId);
    const progress = this.progress();
    if (this.progressLoading() || !item || item.price === null || progress.points < item.price) {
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
    if (this.progressLoading() || price === null || progress.points < price) {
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

  async resetProgress(): Promise<boolean> {
    const uid = this.playerId;
    const session = this.playerSession;
    if (uid === undefined || this.progressLoading() || !this.isCurrentSession(session)) {
      return false;
    }

    this.resettingState.set(true);
    this.updateProductionTimer();
    this.savePendingLocally();

    let completed = false;
    try {
      await this.cloudSaveRequest;
      if (!this.isCurrentSession(session)) {
        return false;
      }

      const reset = {
        ...emptyProgress,
        updatedAt: Math.min(Number.MAX_SAFE_INTEGER, Math.max(Date.now(), this.progress().updatedAt + 1)),
      };
      if (uid !== null) {
        reset.updatedAt = await this.firebaseProgress.reset(uid, reset);
      }

      const localSave = this.saveLocal(reset, uid);
      await (uid === null ? localSave : this.saveQueue);
      if (!this.isCurrentSession(session)) {
        return false;
      }

      this.progress.set(reset);
      if (uid !== null) {
        this.cloudSaveState.set('saved');
      }
      completed = true;
      return true;
    } catch (error) {
      console.error('Could not reset game progress.', error);
      return false;
    } finally {
      if (this.isCurrentSession(session)) {
        this.resettingState.set(false);
        this.updateProductionTimer();
        if (!completed) {
          this.scheduleAutoSave();
        }
      }
    }
  }

  retryCloudSave(): Promise<void> {
    const uid = this.playerId;
    if (!uid || this.progressResetting() || this.destroyRef.destroyed) {
      return Promise.resolve();
    }

    this.savePendingLocally();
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
    this.savePendingLocally();
    const session = ++this.playerSession;
    this.playerId = uid;
    this.waitingForCloud = uid !== null;
    this.loadingState.set(true);
    this.resettingState.set(false);
    this.progress.set(emptyProgress);
    this.cloudSaveState.set(uid === null ? 'signed-out' : 'pending');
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

  private priceFor(basePrice: number, owned: number): number | null {
    const price = Math.ceil(basePrice * shopPriceGrowth ** owned);
    return price <= maxShrooms ? price : null;
  }

  private effectTotal(effect: ShopEffect): number {
    const ownedItems = this.ownedItems();
    return shopCatalog
      .filter((item) => item.effect === effect)
      .reduce((total, item) => total + (ownedItems[item.id] ?? 0) * item.value, 0);
  }

  private earnPoints(earnedPoints: number): number {
    const pointsBefore = this.points();
    const levelBefore = this.levelProgress().level;
    this.progress.update((progress) => ({
      ...progress,
      points: Math.min(maxShrooms, progress.points + earnedPoints),
      totalPoints: Math.min(maxShrooms, progress.totalPoints + earnedPoints),
    }));
    this.save();
    const level = this.levelProgress().level;
    if (level > levelBefore) {
      this.levelUp.next(level);
    }
    return this.points() - pointsBefore;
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
    this.appActiveState.set(isActive && !this.destroyRef.destroyed);
    this.updateProductionTimer();
    if (!isActive && !this.destroyRef.destroyed) {
      this.flushAutoSave();
    }
  }

  private updateProductionTimer(): void {
    if (this.appActive() && !this.progressLoading() && this.pointsPerSecond() > 0) {
      this.productionTimer ??= setInterval(() => {
        const earned = this.earnPoints(this.pointsPerSecond());
        if (earned > 0) {
          const gnomes = Math.min(this.gnomePointsPerSecond(), earned);
          this.automaticHarvest.next({ gnomes, forest: earned - gnomes });
        }
      }, 1000);
    } else if (this.productionTimer !== undefined) {
      clearInterval(this.productionTimer);
      this.productionTimer = undefined;
    }
  }

  private save(): void {
    this.progress.update((progress) => ({
      ...progress,
      updatedAt: Math.min(Number.MAX_SAFE_INTEGER, Math.max(Date.now(), progress.updatedAt + 1)),
    }));
    this.scheduleAutoSave();
  }

  private saveLocal(progress = this.progress(), uid = this.playerId ?? null): Promise<void> {
    const key = this.localSaveKey(uid);
    const value = JSON.stringify(progress);
    const save = this.saveQueue.then(() => Preferences.set({ key, value }));
    this.saveQueue = save.catch((error) => console.error('Could not save local game progress.', error));
    return save;
  }

  private scheduleAutoSave(): void {
    if (this.playerId === undefined || this.progressLoading() || this.destroyRef.destroyed) {
      return;
    }

    if (this.playerId && !this.cloudSaveRequest && this.cloudSaveStatus() !== 'error') {
      this.cloudSaveState.set('pending');
    }
    this.autoSaveTimer ??= setTimeout(() => this.flushAutoSave(), autoSaveDelay);
  }

  private flushAutoSave(): void {
    if (this.autoSaveTimer === undefined) {
      return;
    }

    if (this.playerId) {
      void this.retryCloudSave();
    } else {
      this.savePendingLocally();
    }
  }

  private savePendingLocally(): void {
    if (this.autoSaveTimer !== undefined) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = undefined;
      void this.saveLocal();
    }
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
          this.scheduleAutoSave();
        }
      }
    }
  }

  private isCurrentSession(session: number): boolean {
    return session === this.playerSession && !this.destroyRef.destroyed;
  }
}
