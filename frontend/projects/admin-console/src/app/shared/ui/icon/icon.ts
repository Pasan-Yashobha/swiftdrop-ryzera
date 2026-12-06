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
 * One line icon from the shared sprite (`img/icons.svg`), decorative by default. Angular refuses a bound `href` on
 * `<use>`, so the attribute is set through the renderer. The name must be an id from the sprite.
 *
 *   <app-icon name="package" />
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'app-icon' },
  template: `<svg class="icon" aria-hidden="true" focusable="false"><use #use /></svg>`,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
    }
  `,
})
export class Icon {
  readonly name = input.required<string>();

  private readonly use = viewChild.required<ElementRef<SVGUseElement>>('use');

  private readonly renderer = inject(Renderer2);

  constructor() {
    effect(() => {
      const safeName = this.name().replace(/[^a-z0-9-]/gi, '');
      this.renderer.setAttribute(this.use().nativeElement, 'href', `img/icons.svg#${safeName}`);
    });
  }
}
