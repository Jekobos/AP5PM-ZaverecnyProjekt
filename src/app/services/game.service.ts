import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly pointsState = signal(0);

  readonly points = this.pointsState.asReadonly();

  tapMycelium(): void {
    this.pointsState.update((points) => points + 1);
  }
}