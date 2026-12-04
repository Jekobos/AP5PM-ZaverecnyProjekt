import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { imageOutline } from 'ionicons/icons';
import { FirebaseAuthService } from '../services/firebase-auth.service';
import { GameAudioService } from '../services/game-audio.service';
import { GameService } from '../services/game.service';
import { ShopImageService } from '../services/shop-image.service';
import { GameImageDirective } from '../shared/game-image.directive';
import { GameNumberPipe } from '../shared/game-number.pipe';

type PurchaseReceipt = {
  itemId: string;
  paid: number;
  owned: number;
};

@Component({
  selector: 'app-forest-shop',
  templateUrl: './forest-shop.component.html',
  styleUrl: './forest-shop.component.scss',
  imports: [GameImageDirective, GameNumberPipe, IonIcon],
})
export class ForestShopComponent {
  private readonly audio = inject(GameAudioService);
  private readonly router = inject(Router);
  private readonly purchaseReceipts = signal<PurchaseReceipt[]>([]);
  private photoSelection?: { id: string; name: string; uid: string };

  readonly game = inject(GameService);
  readonly userId = inject(FirebaseAuthService).userId;
  readonly shopImages = inject(ShopImageService);
  readonly shopMessage = signal('');
  readonly photoSaving = signal(false);
  readonly offers = computed(() => {
    const receipts = this.purchaseReceipts();
    return [
      {
        ...this.game.gnome,
        price: this.game.gnomePrice(),
        owned: this.game.gnomeCount(),
      },
      ...this.game.shopItems(),
    ].map((offer) => ({
      ...offer,
      image: this.shopImages.imageFor(offer.id, offer.image),
      receipts: receipts.filter((receipt) => receipt.itemId === offer.id),
    }));
  });

  constructor() {
    addIcons({ imageOutline });
    effect(() => {
      if (this.game.xp() === 0) {
        this.shopMessage.set('');
        this.purchaseReceipts.set([]);
      }
    });
  }

  buy(itemId: string): void {
    const offer = this.offers().find((item) => item.id === itemId);
    if (!offer || offer.price === null) {
      return;
    }

    const purchased = itemId === this.game.gnome.id ? this.game.buyGnome() : this.game.buyItem(itemId);
    this.shopMessage.set(
      purchased ? `Purchased ${offer.name}.` : `Could not buy ${offer.name}.`,
    );
    if (purchased) {
      const receipt = { itemId, paid: offer.price, owned: offer.owned + 1 };
      this.purchaseReceipts.update((receipts) => [...receipts.slice(-7), receipt]);
      this.audio.playPurchase(itemId);
    }
  }

  finishPurchase(receipt: PurchaseReceipt): void {
    this.purchaseReceipts.update((receipts) => receipts.filter((current) => current !== receipt));
  }

  choosePhoto(offer: { id: string; name: string }, input: HTMLInputElement): void {
    const uid = this.userId();
    if (!uid) {
      void this.router.navigateByUrl('/tabs/account');
      return;
    }

    this.photoSelection = { id: offer.id, name: offer.name, uid };
    input.click();
  }

  async selectPhoto(input: HTMLInputElement): Promise<void> {
    const selection = this.photoSelection;
    const photo = input.files?.item(0);
    this.photoSelection = undefined;
    input.value = '';
    if (!selection || !photo || selection.uid !== this.userId() || this.photoSaving()) {
      return;
    }

    this.photoSaving.set(true);
    this.shopMessage.set(`Saving photo for ${selection.name}…`);
    try {
      await this.shopImages.savePhoto(selection.id, photo);
      if (selection.uid === this.userId()) {
        this.shopMessage.set(`Saved photo for ${selection.name}.`);
      }
    } catch (error) {
      if (selection.uid === this.userId()) {
        this.shopMessage.set(error instanceof Error ? error.message : 'Could not save your shop photo.');
      }
    } finally {
      this.photoSaving.set(false);
    }
  }
}
