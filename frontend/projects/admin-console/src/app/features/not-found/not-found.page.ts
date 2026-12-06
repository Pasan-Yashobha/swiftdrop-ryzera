import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Any address the console does not know. */
@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../auth/auth-layout.css',
  template: `
    <div class="auth">
      <main class="auth__panel">
        <a class="auth__brand" routerLink="/admin" aria-label="SwiftDrop admin home">
          <svg class="brand-mark" aria-hidden="true" viewBox="0 0 32 32">
            <path d="M17 4 28 10v12L17 28 6 22V10z" fill="currentColor" />
            <path class="brand-mark__fold" d="M6 10l11 6 11-6M17 16v12" stroke-width="1.6" fill="none" stroke-linejoin="round" />
            <path d="M1 12.5h3.5M2.5 16.5H5M0.5 20.5H4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
          <span class="brand-word">Swift<span>Drop</span></span>
          <span class="auth__brand-tag">Admin</span>
        </a>

        <div class="auth__inner">
          <header class="auth__head">
            <h1>Page not found</h1>
            <p>
              There is no console page at this address. It may have moved, or the link was copied only in part.
            </p>
          </header>
          <div class="cluster">
            <a class="btn btn-primary" routerLink="/admin">Back to the console</a>
          </div>
        </div>
      </main>

      <div class="auth__media">
        <img
          class="cover"
          src="img/photos/sorting-hub.webp"
          alt=""
          width="1600"
          height="899"
          fetchpriority="high"
        />
        <p class="auth__caption">Parcels on the sorting floor, on their way to the right road.</p>
      </div>
    </div>
  `,
})
export class NotFoundPage {}
