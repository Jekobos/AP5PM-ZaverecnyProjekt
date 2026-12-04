import { Component, computed, inject } from '@angular/core';
import { GameService } from '../services/game.service';
import { ShopImageService } from '../services/shop-image.service';
import { GameImageDirective } from '../shared/game-image.directive';
import { GameNumberPipe } from '../shared/game-number.pipe';

@Component({
  selector: 'app-forest-buildings',
  templateUrl: './forest-buildings.component.html',
  styleUrl: './forest-buildings.component.scss',
  imports: [GameImageDirective, GameNumberPipe],
})
export class ForestBuildingsComponent {
  private readonly game = inject(GameService);
  private readonly shopImages = inject(ShopImageService);

  readonly buildings = computed(() =>
    this.game.shopItems()
      .filter((item) => item.category === 'building' && item.owned > 0)
      .map((item) => {
        const visibleBuildings = Math.min(item.owned, 80);
        const intervals = Math.max(1, visibleBuildings - 1);
        return {
          ...item,
          image: this.shopImages.imageFor(item.id, item.image),
          totalEffect: item.value * item.owned,
          sprites: Array.from({ length: visibleBuildings }, (_, order) => ({
            order,
            position: order / intervals,
          })),
        };
      }),
  );
}
