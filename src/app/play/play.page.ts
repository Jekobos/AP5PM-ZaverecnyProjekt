import { Component, inject, Signal } from '@angular/core';
import { IonButton, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { GameService } from '../services/game.service';

type PlayGame = {
  readonly points: Signal<number>;
  readonly pointsPerTap?: Signal<number>;
  readonly pointsPerSecond?: Signal<number>;
  tapMycelium(): void;
};

@Component({
  selector: 'app-play',
  templateUrl: './play.page.html',
  styleUrls: ['./play.page.scss'],
  imports: [IonButton, IonContent, IonHeader, IonTitle, IonToolbar],
})
export class PlayPage {
  readonly game: PlayGame = inject(GameService);
}
