import { Component, inject, Signal, signal } from '@angular/core';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { GameService } from '../services/game.service';

type ShopItem = {
  readonly id: string;
  readonly name: string;
  readonly category: 'upgrade' | 'building';
  readonly price: number;
  readonly owned: number;
  readonly tapBonus: number;
};

type ShopGame = {
  readonly points: Signal<number>;
  readonly shopItems?: Signal<readonly ShopItem[]>;
  readonly gnomeCount?: Signal<number>;
  readonly gnomePrice?: Signal<number>;
  readonly pointsPerSecond?: Signal<number>;
  buyItem?(itemId: string): boolean;
  buyGnome?(): boolean;
};

@Component({
  selector: 'app-tab2',
  templateUrl: 'tab2.page.html',
  imports: [IonButton, IonContent, IonHeader, IonItem, IonLabel, IonList, IonTitle, IonToolbar],
})
export class Tab2Page {
  readonly game: ShopGame = inject(GameService);
  readonly purchaseMessage = signal('');

  buy(item: ShopItem): void {
    const purchased = this.game.buyItem?.(item.id);
    this.purchaseMessage.set(
      purchased ? `Purchased ${item.name}.` : `Could not buy ${item.name}.`,
    );
  }

  buyGnome(): void {
    const purchased = this.game.buyGnome?.();
    this.purchaseMessage.set(
      purchased ? 'Purchased a forest gnome.' : 'Could not buy a forest gnome.',
    );
  }
}
