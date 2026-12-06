import { ChangeDetectionStrategy, Component } from '@angular/core';

/** The SwiftDrop mark (box with speed lines) and word mark. Inherits the surrounding link's colours. */
@Component({
  selector: 'app-brand-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="brand-mark" aria-hidden="true" viewBox="0 0 32 32" focusable="false">
      <path d="M17 4 28 10v12L17 28 6 22V10z" fill="currentColor" />
      <path
        d="M6 10l11 6 11-6M17 16v12"
        stroke="white"
        stroke-width="1.6"
        fill="none"
        stroke-linejoin="round"
      />
      <path
        d="M1 12.5h3.5M2.5 16.5H5M0.5 20.5H4.5"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
    </svg>
    <span class="brand-word">Swift<span>Drop</span></span>
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
    }
  `,
})
export class BrandMark {}
