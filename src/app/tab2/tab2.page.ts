import { Component, inject, signal } from '@angular/core';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonThumbnail,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { GameService } from '../services/game.service';

@Component({
  selector: 'app-tab2',
  templateUrl: 'tab2.page.html',
  imports: [IonButton, IonContent, IonHeader, IonItem, IonLabel, IonList, IonThumbnail, IonTitle, IonToolbar],
})
export class Tab2Page {
  readonly game = inject(GameService);
  readonly purchaseMessage = signal('');

  buy(itemId: string, itemName: string): void {
    const purchased = this.game.buyItem(itemId);
    this.purchaseMessage.set(
      purchased ? `Purchased ${itemName}.` : `Could not buy ${itemName}.`,
    );
  }

  buyGnome(): void {
    const purchased = this.game.buyGnome();
    this.purchaseMessage.set(
      purchased ? 'Purchased a forest gnome.' : 'Could not buy a forest gnome.',
    );
  }
}
