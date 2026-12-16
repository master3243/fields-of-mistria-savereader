import { Component, input } from '@angular/core';
import {
  LucideAmphora, LucideArmchair, LucideBug, LucideCookingPot, LucideDynamicIcon,
  LucideFish, LucideGem, LucidePackage, LucidePawPrint, LucidePickaxe,
  LucideScroll, LucideShirt, LucideSprout,
} from '@lucide/angular';
import type { ItemSymbol } from './save-reader';

const icons = {
  fish: LucideFish,
  insect: LucideBug,
  plant: LucideSprout,
  food: LucideCookingPot,
  tool: LucidePickaxe,
  furniture: LucideArmchair,
  animal: LucidePawPrint,
  book: LucideScroll,
  artifact: LucideAmphora,
  material: LucideGem,
  clothing: LucideShirt,
  package: LucidePackage,
};

@Component({
  selector: 'mistria-item-icon',
  imports: [LucideDynamicIcon],
  host: { 'aria-hidden': 'true' },
  template: `
    @if (image(); as source) {
      <img class="item-icon" [src]="source" alt="">
    } @else {
      <svg class="item-placeholder" [lucideIcon]="icons[symbol()]" [size]="16"></svg>
    }
  `,
})
export class ItemIconComponent {
  readonly symbol = input.required<ItemSymbol>();
  readonly image = input<string>();
  protected readonly icons = icons;
}
