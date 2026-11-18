import { Component, inject, Signal } from '@angular/core';
import { IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { GameService } from '../services/game.service';

type ProgressGame = {
  readonly points: Signal<number>;
  readonly level?: Signal<number>;
  readonly xp?: Signal<number>;
  readonly nextLevelXp?: Signal<number>;
};

@Component({
  selector: 'app-tab3',
  templateUrl: 'tab3.page.html',
  imports: [IonContent, IonHeader, IonTitle, IonToolbar],
})
export class Tab3Page {
  readonly game: ProgressGame = inject(GameService);
}
