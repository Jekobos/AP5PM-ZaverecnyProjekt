import { Directive, input } from '@angular/core';

@Directive({
  selector: 'img[appGameImage]',
  host: {
    '[src]': 'appGameImage() || placeholder',
    '(error)': 'showPlaceholder($event)',
  },
})
export class GameImageDirective {
  readonly appGameImage = input<string | null>();
  readonly placeholder = 'assets/ui/placeholder.png';

  showPlaceholder(event: Event): void {
    const image = event.target as HTMLImageElement;
    if (image.getAttribute('src') !== this.placeholder) {
      image.src = this.placeholder;
    }
  }
}
