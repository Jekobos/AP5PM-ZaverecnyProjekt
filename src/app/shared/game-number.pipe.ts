import { Pipe, type PipeTransform } from '@angular/core';

const wholeNumber = new Intl.NumberFormat('en-US');
const compactNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

@Pipe({
  name: 'gameNumber',
})
export class GameNumberPipe implements PipeTransform {
  transform(value: number): string {
    return value < 1_000_000 ? wholeNumber.format(value) : compactNumber.format(value);
  }
}
