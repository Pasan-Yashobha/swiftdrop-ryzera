import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { openTrackingPage } from '../../core/tracking/quick-track';
import { BrandMark } from '../../layout/brand-mark';

/**
 * Frame of the sign-in, sign-up and password pages: the form column (brand tile, the page's own content, a small
 * "track without an account" box and the contact line) and, from 64rem, a full-height photograph on the right.
 */
@Component({
  selector: 'app-auth-shell',
  imports: [RouterLink, BrandMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './auth.css',
  template: `
    <div class="auth">
      <div class="auth__panel">
        <div class="auth__top">
          <a class="auth__brand" routerLink="/login" aria-label="SwiftDrop sign in">
            <app-brand-mark />
          </a>
          <a class="link-arrow auth__toplink" routerLink="/track">Track a parcel</a>
        </div>

        <div class="auth__body">
          <ng-content />
        </div>

        <div class="auth__foot">
          <form class="auth__track" role="search" (submit)="track($event, trackInput.value)">
            <label class="field__label" [for]="trackId()">Have a tracking number?</label>
            <div class="auth__track-row">
              <input
                #trackInput
                class="input"
                type="text"
                [id]="trackId()"
                placeholder="e.g. SD260916RNB0E"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                enterkeyhint="go"
                [attr.aria-describedby]="trackId() + '-hint'"
                [attr.aria-invalid]="trackError() ? 'true' : null"
              />
              <button type="submit" class="btn btn-secondary">Track</button>
            </div>
            @if (trackError(); as message) {
              <p class="field__error" [id]="trackId() + '-hint'" role="alert">{{ message }}</p>
            } @else {
              <p class="field__hint" [id]="trackId() + '-hint'">
                Follow a parcel without signing in.
              </p>
            }
          </form>
          <p class="auth__contact">
            Need help? <a href="mailto:hello@swiftdrop.lk">hello&#64;swiftdrop.lk</a>, every day,
            8 am to 8 pm.
          </p>
        </div>
      </div>

      <div class="auth__media">
        <img
          src="img/photos/auth-portrait.webp"
          alt=""
          width="1100"
          height="1467"
          fetchpriority="high"
        />
        <div class="auth__caption">
          <p class="auth__headline">{{ headline() }}</p>
          <p class="auth__sub">Colombo, Kandy, Galle and Jaffna.</p>
        </div>
      </div>
    </div>
  `,
})
export class AuthShell {
  /** Id of the quick track input; unique per page. */
  readonly trackId = input.required<string>();
  /** The line printed over the photograph. */
  readonly headline = input('Parcels across Sri Lanka, from pick-up to the door.');

  protected readonly trackError = signal<string | null>(null);

  private readonly router = inject(Router);

  protected track(event: Event, value: string): void {
    event.preventDefault();
    this.trackError.set(openTrackingPage(this.router, value));
  }
}
