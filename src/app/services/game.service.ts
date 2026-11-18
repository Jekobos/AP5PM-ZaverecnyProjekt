import { computed, Injectable, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

const gameSaveKey = 'mycelium-progress';
const xpPerLevel = 100;

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly progress = signal({ points: 0, totalPoints: 0 });
  private saveQueue = Promise.resolve();

  readonly points = computed(() => this.progress().points);
  readonly totalPoints = computed(() => this.progress().totalPoints);
  readonly xp = this.totalPoints;
  readonly level = computed(() => 1 + Math.floor(this.xp() / xpPerLevel));
  readonly nextLevelXp = computed(() => this.level() * xpPerLevel);

  async load(): Promise<void> {
    try {
      const { value } = await Preferences.get({ key: gameSaveKey });
      if (value === null) {
        return;
      }

      const save = JSON.parse(value) as { points?: number; totalPoints?: number } | null;
      const points = save?.points ?? 0;
      if (Number.isSafeInteger(points) && points >= 0) {
        const totalPoints = save?.totalPoints ?? points;
        this.progress.set({
          points,
          totalPoints: Number.isSafeInteger(totalPoints) && totalPoints >= points ? totalPoints : points,
        });
      }
    } catch (error) {
      console.error('Could not load game progress.', error);
    }
  }

  tapMycelium(): void {
    this.progress.update(({ points, totalPoints }) => ({
      points: points + 1,
      totalPoints: totalPoints + 1,
    }));
    this.save();
  }

  private save(): void {
    const value = JSON.stringify(this.progress());
    this.saveQueue = this.saveQueue
      .then(() => Preferences.set({ key: gameSaveKey, value }))
      .catch((error) => console.error('Could not save game progress.', error));
  }
}