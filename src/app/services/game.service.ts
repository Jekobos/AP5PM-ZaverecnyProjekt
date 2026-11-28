import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';

const gameSaveKey = 'mycelium-progress';
const xpPerLevel = 100;
const gnomeBasePrice = 60;

const shopCatalog = [
  {
    id: 'stronger-hyphae',
    name: 'Stronger Hyphae',
    category: 'upgrade',
    basePrice: 10,
    tapBonus: 1,
  },
  {
    id: 'fallen-log',
    name: 'Fallen Log',
    category: 'building',
    basePrice: 40,
    tapBonus: 3,
  },
  {
    id: 'forest-grove',
    name: 'Forest Grove',
    category: 'building',
    basePrice: 120,
    tapBonus: 10,
  },
] as const;

type ShopItemId = (typeof shopCatalog)[number]['id'];
type OwnedItems = Partial<Record<ShopItemId, number>>;

type GameProgress = {
  points: number;
  totalPoints: number;
  ownedItems: OwnedItems;
  gnomeCount: number;
};

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly progress = signal<GameProgress>({
    points: 0,
    totalPoints: 0,
    ownedItems: {},
    gnomeCount: 0,
  });
  private saveQueue = Promise.resolve();
  private appStateSetup?: Promise<void>;
  private appActive = false;
  private productionTimer?: ReturnType<typeof setInterval>;

  readonly points = computed(() => this.progress().points);
  readonly totalPoints = computed(() => this.progress().totalPoints);
  readonly xp = this.totalPoints;
  readonly level = computed(() => 1 + Math.floor(this.xp() / xpPerLevel));
  readonly nextLevelXp = computed(() => this.level() * xpPerLevel);
  readonly gnomeCount = computed(() => this.progress().gnomeCount);
  readonly gnomePrice = computed(() => gnomeBasePrice * (this.gnomeCount() + 1));

  readonly shopItems = computed(() => {
    const { ownedItems } = this.progress();
    return shopCatalog.map((item) => {
      const owned = ownedItems[item.id] ?? 0;
      return { ...item, owned, price: item.basePrice * (owned + 1) };
    });
  });

  readonly pointsPerTap = computed(() =>
    this.shopItems().reduce((points, item) => points + item.owned * item.tapBonus, 1),
  );
  readonly pointsPerSecond = computed(() => this.gnomeCount() * this.pointsPerTap());

  async load(): Promise<void> {
    try {
      const { value } = await Preferences.get({ key: gameSaveKey });
      if (value === null) {
        return;
      }

      const save = JSON.parse(value) as Partial<GameProgress> | null;
      const points = save?.points ?? 0;
      if (!Number.isSafeInteger(points) || points < 0) {
        return;
      }

      const totalPoints = save?.totalPoints ?? points;
      const gnomeCount = save?.gnomeCount ?? 0;
      const ownedItems: OwnedItems = {};
      for (const { id } of shopCatalog) {
        const quantity = save?.ownedItems?.[id] ?? 0;
        if (Number.isSafeInteger(quantity) && quantity > 0) {
          ownedItems[id] = quantity;
        }
      }

      this.progress.set({
        points,
        totalPoints: Number.isSafeInteger(totalPoints) && totalPoints >= points ? totalPoints : points,
        ownedItems,
        gnomeCount: Number.isSafeInteger(gnomeCount) && gnomeCount >= 0 ? gnomeCount : 0,
      });
    } catch (error) {
      console.error('Could not load game progress.', error);
    } finally {
      this.appStateSetup ??= this.watchAppState();
      await this.appStateSetup;
      this.updateProductionTimer();
    }
  }

  tapMycelium(): void {
    this.earnPoints(this.pointsPerTap());
  }

  buyItem(itemId: string): boolean {
    const item = this.shopItems().find((candidate) => candidate.id === itemId);
    const progress = this.progress();
    if (!item || progress.points < item.price) {
      return false;
    }

    this.progress.set({
      ...progress,
      points: progress.points - item.price,
      ownedItems: { ...progress.ownedItems, [item.id]: item.owned + 1 },
    });
    this.save();
    return true;
  }

  buyGnome(): boolean {
    const progress = this.progress();
    const price = this.gnomePrice();
    if (progress.points < price) {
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

  private earnPoints(earnedPoints: number): void {
    this.progress.update((progress) => ({
      ...progress,
      points: progress.points + earnedPoints,
      totalPoints: progress.totalPoints + earnedPoints,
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
    if (this.appActive && this.gnomeCount() > 0) {
      this.productionTimer ??= setInterval(() => this.earnPoints(this.pointsPerSecond()), 1000);
    } else if (this.productionTimer !== undefined) {
      clearInterval(this.productionTimer);
      this.productionTimer = undefined;
    }
  }

  private save(): void {
    const value = JSON.stringify(this.progress());
    this.saveQueue = this.saveQueue
      .then(() => Preferences.set({ key: gameSaveKey, value }))
      .catch((error) => console.error('Could not save game progress.', error));
  }
}