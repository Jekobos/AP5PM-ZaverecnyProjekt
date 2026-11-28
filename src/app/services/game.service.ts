import { computed, Injectable, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

const gameSaveKey = 'mycelium-progress';
const xpPerLevel = 100;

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
};

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly progress = signal<GameProgress>({
    points: 0,
    totalPoints: 0,
    ownedItems: {},
  });
  private saveQueue = Promise.resolve();

  readonly points = computed(() => this.progress().points);
  readonly totalPoints = computed(() => this.progress().totalPoints);
  readonly xp = this.totalPoints;
  readonly level = computed(() => 1 + Math.floor(this.xp() / xpPerLevel));
  readonly nextLevelXp = computed(() => this.level() * xpPerLevel);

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
      });
    } catch (error) {
      console.error('Could not load game progress.', error);
    }
  }

  tapMycelium(): void {
    const earnedPoints = this.pointsPerTap();
    this.progress.update((progress) => ({
      ...progress,
      points: progress.points + earnedPoints,
      totalPoints: progress.totalPoints + earnedPoints,
    }));
    this.save();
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

  private save(): void {
    const value = JSON.stringify(this.progress());
    this.saveQueue = this.saveQueue
      .then(() => Preferences.set({ key: gameSaveKey, value }))
      .catch((error) => console.error('Could not save game progress.', error));
  }
}