import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  Renderer2,
  viewChild,
} from '@angular/core';

/**
 * A Lucide line icon from the shared sprite (`img/icons.svg`). Angular treats a bound `href` on `<use>` as an
 * unsafe resource URL, so the reference is set through Renderer2. Decorative: hidden from screen readers.
 *
 *   <app-icon name="package" />
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg class="icon" [class.icon--lg]="size() === 'lg'" aria-hidden="true" focusable="false">
    <use #use />
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
  `,
})
export class Icon {
  /** The symbol id in the sprite, for example `package-search`. */
  readonly name = input.required<string>();
  readonly size = input<'md' | 'lg'>('md');

  private readonly use = viewChild.required<ElementRef<SVGUseElement>>('use');
  private readonly renderer = inject(Renderer2);

  constructor() {
    effect(() => {
      this.renderer.setAttribute(this.use().nativeElement, 'href', `img/icons.svg#${this.name()}`);
    });
  }
}
