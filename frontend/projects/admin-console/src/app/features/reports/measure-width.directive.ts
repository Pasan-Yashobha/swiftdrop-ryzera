import { afterNextRender, DestroyRef, Directive, ElementRef, inject, output } from '@angular/core';

/**
 * Emits the content width of the element whenever it changes, so a chart can lay itself out in real pixels.
 *
 *   <div class="chart__box" (appMeasureWidth)="width.set($event)">
 */
@Directive({ selector: '[appMeasureWidth]' })
export class MeasureWidth {
  readonly appMeasureWidth = output<number>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      let last = -1;
      const observer = new ResizeObserver((entries) => {
        const width = Math.floor(entries[0]?.contentRect.width ?? 0);
        if (width > 0 && width !== last) {
          last = width;
          this.appMeasureWidth.emit(width);
        }
      });
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
