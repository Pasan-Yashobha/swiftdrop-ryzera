import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DeliveryType } from '../../core/models/parcel.model';

type LandingTab = 'track' | 'price';

/** The four cities SwiftDrop delivers between (the delivery zones). */
export const CITIES: readonly string[] = ['Colombo', 'Kandy', 'Galle', 'Jaffna'];

/** Highest weight the price service accepts, in kg. */
export const MAX_WEIGHT_KG = 20;

/**
 * Public landing page: photo hero with a track / price card, services, the four cities, what you get, how it works,
 * questions and a closing call to action. Signed-in customers never see it (guestGuard sends them to the overview).
 */
@Component({
  selector: 'app-landing-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './landing.page.css',
  template: `
    <section class="hero">
      <div class="hero__media">
        <img src="img/photos/hero-rider.webp" alt="" width="1920" height="1280" fetchpriority="high" />
      </div>
      <div class="container">
        <div class="hero__content">
          <h1 class="hero__title">Parcels across Sri Lanka, followed from pick-up to the door.</h1>
          <p class="lead">
            Book a rider in Colombo, Kandy, Galle or Jaffna, see the full price before you book and follow every step
            on the tracking page.
          </p>
          <div class="cluster">
            <a class="btn btn-light btn-lg btn--arrow" routerLink="/book">Book a delivery</a>
            <a class="btn btn-outline-light btn-lg" routerLink="/signup">Create an account</a>
          </div>
        </div>
      </div>

      <div class="container" id="track">
        <div class="tabcard">
          <div class="tabcard__tabs" role="tablist" aria-label="Track a parcel or get a price">
            <button
              #trackTab
              class="tabcard__tab"
              type="button"
              role="tab"
              id="tab-track"
              aria-controls="panel-track"
              [attr.aria-selected]="tab() === 'track'"
              [attr.tabindex]="tab() === 'track' ? 0 : -1"
              (click)="selectTab('track')"
              (keydown)="onTabKey($event)"
            >
              <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package-search" /></svg>
              Track a parcel
            </button>
            <button
              #priceTab
              class="tabcard__tab"
              type="button"
              role="tab"
              id="tab-price"
              aria-controls="panel-price"
              [attr.aria-selected]="tab() === 'price'"
              [attr.tabindex]="tab() === 'price' ? 0 : -1"
              (click)="selectTab('price')"
              (keydown)="onTabKey($event)"
            >
              <svg class="icon" aria-hidden="true"><use href="img/icons.svg#receipt" /></svg>
              Get a price
            </button>
          </div>

          <div class="tabcard__panel" role="tabpanel" id="panel-track" aria-labelledby="tab-track" [hidden]="tab() !== 'track'">
            <form class="track-form" novalidate (submit)="onTrack($event)">
              <div class="field">
                <label class="field__label" for="landing-tracking">Tracking number</label>
                <div class="track-form__row">
                  <input
                    #trackingInput
                    id="landing-tracking"
                    class="input"
                    type="text"
                    placeholder="e.g. SD260916RNB0E"
                    autocomplete="off"
                    autocapitalize="characters"
                    spellcheck="false"
                    enterkeyhint="search"
                    aria-describedby="landing-tracking-hint landing-tracking-err"
                    [attr.aria-invalid]="trackError() ? true : null"
                    [value]="trackingNo()"
                    (input)="onTrackingInput($event)"
                  />
                  <button class="btn btn-primary" type="submit">Track parcel</button>
                </div>
                @if (trackError()) {
                  <p class="field__error" id="landing-tracking-err">
                    Enter the tracking number from your booking, for example SD260916RNB0E.
                  </p>
                }
                <p class="field__hint" id="landing-tracking-hint">
                  It starts with SD and is in your booking email. You do not need an account to track.
                </p>
              </div>
            </form>
          </div>

          <div class="tabcard__panel" role="tabpanel" id="panel-price" aria-labelledby="tab-price" [hidden]="tab() !== 'price'">
            <form class="stack stack-5" novalidate (submit)="onPrice($event)">
              <div class="price-grid">
                <div class="field">
                  <label class="field__label" for="price-from">Pick up in <span class="field__req" aria-hidden="true">*</span></label>
                  <select
                    id="price-from"
                    class="input"
                    required
                    aria-describedby="price-from-err"
                    [attr.aria-invalid]="priceTried() && !from() ? true : null"
                    [value]="from()"
                    (change)="from.set($any($event.target).value)"
                  >
                    <option value="">Choose a city</option>
                    @for (city of cities; track city) {
                      <option [value]="city" [selected]="from() === city">{{ city }}</option>
                    }
                  </select>
                  @if (priceTried() && !from()) {
                    <p class="field__error" id="price-from-err">Choose where the rider collects the parcel.</p>
                  }
                </div>
                <div class="field">
                  <label class="field__label" for="price-to">Deliver to <span class="field__req" aria-hidden="true">*</span></label>
                  <select
                    id="price-to"
                    class="input"
                    required
                    aria-describedby="price-to-err"
                    [attr.aria-invalid]="priceTried() && !to() ? true : null"
                    [value]="to()"
                    (change)="to.set($any($event.target).value)"
                  >
                    <option value="">Choose a city</option>
                    @for (city of cities; track city) {
                      <option [value]="city" [selected]="to() === city">{{ city }}</option>
                    }
                  </select>
                  @if (priceTried() && !to()) {
                    <p class="field__error" id="price-to-err">Choose where the parcel goes.</p>
                  }
                </div>
                <div class="field">
                  <label class="field__label" for="price-weight">Weight <span class="field__req" aria-hidden="true">*</span></label>
                  <div class="input-group">
                    <input
                      id="price-weight"
                      class="input"
                      type="text"
                      inputmode="decimal"
                      placeholder="e.g. 1.5"
                      autocomplete="off"
                      required
                      aria-describedby="price-weight-hint price-weight-err"
                      [attr.aria-invalid]="priceTried() && !weightValid() ? true : null"
                      [value]="weight()"
                      (input)="weight.set($any($event.target).value)"
                    />
                    <span class="input-group__affix">kg</span>
                  </div>
                  @if (priceTried() && !weightValid()) {
                    <p class="field__error" id="price-weight-err">Enter a weight above 0 and up to 20 kg, like 1.5.</p>
                  } @else {
                    <p class="field__hint" id="price-weight-hint">Up to 20 kg.</p>
                  }
                </div>
              </div>

              <fieldset class="form-section">
                <legend>Service</legend>
                <div class="option-grid">
                  <label class="option">
                    <input type="radio" name="landing-service" value="STANDARD" [checked]="service() === 'STANDARD'" (change)="service.set('STANDARD')" />
                    <span class="option__body">
                      <span class="option__title">Standard</span>
                      <span class="option__text">The regular fare for the route.</span>
                    </span>
                  </label>
                  <label class="option">
                    <input type="radio" name="landing-service" value="EXPRESS" [checked]="service() === 'EXPRESS'" (change)="service.set('EXPRESS')" />
                    <span class="option__body">
                      <span class="option__title">Express</span>
                      <span class="option__text">Booked as express, with the route's express surcharge.</span>
                    </span>
                  </label>
                </div>
              </fieldset>

              <div class="form-actions">
                <button class="btn btn-primary btn--arrow" type="submit">Get price</button>
                <span class="muted small">Prices are worked out in your account, so we ask you to sign in first.</span>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="services-title">
      <div class="container">
        <div class="section-head">
          <p class="eyebrow">What we deliver</p>
          <h2 class="title-lg" id="services-title">One courier for the envelope on your desk and the boxes from your shop.</h2>
        </div>
        <div class="grid-3">
          <a class="photo-card" routerLink="/book">
            <img src="img/photos/courier-doorstep.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <svg class="icon icon--lg" aria-hidden="true"><use href="img/icons.svg#package-check" /></svg>
            <h3>Door to door</h3>
            <p>A rider collects the parcel from your address and hands it over at the other end.</p>
          </a>
          <a class="photo-card" routerLink="/book">
            <img src="img/photos/van-road.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <svg class="icon icon--lg" aria-hidden="true"><use href="img/icons.svg#truck" /></svg>
            <h3>Between cities</h3>
            <p>Colombo, Kandy, Galle and Jaffna in any direction, standard or express.</p>
          </a>
          <div class="photo-card">
            <img src="img/photos/packing-order.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <svg class="icon icon--lg" aria-hidden="true"><use href="img/icons.svg#store" /></svg>
            <h3>For online shops</h3>
            <p>Shops send orders in bulk through the SwiftDrop business portal, with an API and webhooks.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section section--paper" aria-labelledby="features-title">
      <div class="container features">
        <div class="features__intro stack stack-5">
          <h2 class="title-lg" id="features-title">Everything about your parcel, without having to ask.</h2>
          <p class="lead">The price, the route and each change of status are on your screen and in your inbox.</p>
        </div>
        <div class="features__list">
          <div class="feature">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#receipt" /></svg>
            <h3>The price before you book</h3>
            <p>Base fare, weight, size, any express surcharge and discount, line by line. The price holds for 15 minutes.</p>
          </div>
          <div class="feature">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#route" /></svg>
            <h3>Every step on the tracking page</h3>
            <p>Booked, picked up, in transit, out for delivery, delivered. Anyone with the tracking number can follow it.</p>
          </div>
          <div class="feature">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#mail" /></svg>
            <h3>An email at each turn</h3>
            <p>When the parcel is booked, picked up, out for delivery and delivered, and if a delivery fails or is cancelled.</p>
          </div>
          <div class="feature">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package" /></svg>
            <h3>Three sizes, up to 20 kg</h3>
            <p>Small, medium or large. Pick the one that fits and the price follows.</p>
          </div>
          <div class="feature">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#percent" /></svg>
            <h3>Promo codes</h3>
            <p>Add a code when you book. The discount shows in the price before you confirm.</p>
          </div>
          <div class="feature">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#file-down" /></svg>
            <h3>A receipt for every delivery</h3>
            <p>A PDF receipt arrives by email once the parcel is delivered, and you can download it again later.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="cities-title">
      <div class="container split">
        <div class="stack stack-6">
          <h2 class="title-lg" id="cities-title">Colombo, Kandy, Galle and Jaffna.</h2>
          <p class="lead">
            Book a delivery between any two of the four cities. Each route has its own fare, and you see it before you book.
          </p>
          <div>
            <button type="button" class="btn btn-dark btn--arrow" (click)="openPriceTab()">Get a price</button>
          </div>
        </div>
        <div class="lk-map cities-map">
          <img src="img/lk-dots.svg" alt="" width="223" height="392" loading="lazy" decoding="async" />
          <span class="lk-map__pin" style="--x: 15.6%; --y: 4.6%">Jaffna</span>
          <span class="lk-map__pin" style="--x: 42.9%; --y: 65.1%">Kandy</span>
          <span class="lk-map__pin" style="--x: 8.3%; --y: 74.3%">Colombo</span>
          <span class="lk-map__pin" style="--x: 24.4%; --y: 96.6%">Galle</span>
        </div>
      </div>
      <div class="container">
        <ul class="city-grid" aria-label="The four cities">
          <li class="photo-card city-card">
            <img src="img/photos/colombo.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <h3>Colombo</h3>
            <p>Colombo and its suburbs</p>
          </li>
          <li class="photo-card city-card">
            <img src="img/photos/kandy.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <h3>Kandy</h3>
            <p>Kandy and the hill country</p>
          </li>
          <li class="photo-card city-card">
            <img src="img/photos/galle.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <h3>Galle</h3>
            <p>Galle and the southern coast</p>
          </li>
          <li class="photo-card city-card">
            <img src="img/photos/jaffna.webp" alt="" width="1600" height="1067" loading="lazy" decoding="async" />
            <h3>Jaffna</h3>
            <p>Jaffna and the northern peninsula</p>
          </li>
        </ul>
      </div>
    </section>

    <section class="section section--dark" id="how" aria-labelledby="how-title">
      <div class="container split">
        <div class="stack stack-6">
          <p class="eyebrow">How it works</p>
          <h2 class="title-lg" id="how-title">From booking to the door in four steps.</h2>
          <p class="lead">You only do the first one. Each step after it shows on the tracking page.</p>
        </div>
        <ol class="steps">
          <li><div><h3>Book it</h3><p>Enter both addresses, the parcel size and weight, check the price and confirm.</p></div></li>
          <li><div><h3>A rider collects</h3><p>A rider is assigned and picks the parcel up from your address.</p></div></li>
          <li><div><h3>On the road</h3><p>The parcel travels to the other city and goes out for delivery.</p></div></li>
          <li><div><h3>Delivered</h3><p>It is handed over, you get an email and the receipt, and it stays in your deliveries.</p></div></li>
        </ol>
      </div>
    </section>

    <section class="section" id="faq" aria-labelledby="faq-title">
      <div class="container container--narrow">
        <div class="section-head">
          <h2 class="title-lg" id="faq-title">Questions people ask before booking.</h2>
        </div>
        <div class="accordion">
          <details open>
            <summary>How is the price worked out?</summary>
            <p>
              Every route between the four cities has its own rate: a base fare, a charge per kilogram and a surcharge for
              the parcel size. Express adds a surcharge set for that route, and a promo code takes money off. You see each
              part before you book, and the price holds for 15 minutes.
            </p>
          </details>
          <details>
            <summary>What sizes can I send, and how heavy can a parcel be?</summary>
            <p>
              Up to 20 kg per parcel, in three sizes: small, medium and large. Choose the size that fits the parcel; a larger
              size adds a little to the price.
            </p>
          </details>
          <details>
            <summary>How do I track a parcel?</summary>
            <p>
              Enter the tracking number on the tracking page; no account is needed. The number starts with SD. You see it
              when you book, in your booking email and in My deliveries.
            </p>
          </details>
          <details>
            <summary>Can I cancel a booking?</summary>
            <p>
              Yes, until the rider picks the parcel up, and also while a delivery is rescheduled. Open the delivery in My
              deliveries and choose Cancel booking. Once a parcel is on its way it can no longer be cancelled.
            </p>
          </details>
          <details>
            <summary>What happens if a delivery fails?</summary>
            <p>
              The rider records what went wrong, the delivery shows Delivery failed and you get an email. The parcel is then
              rescheduled, sent out again or returned to you.
            </p>
          </details>
          <details>
            <summary>How do I reach you?</summary>
            <p>
              Email <a href="mailto:hello@swiftdrop.lk">hello&#64;swiftdrop.lk</a>, every day from 8 am to 8 pm. Add the
              tracking number so we can find the parcel straight away.
            </p>
          </details>
        </div>
      </div>
    </section>

    <section class="section section--paper" aria-labelledby="cta-title">
      <div class="container split">
        <div class="stack stack-6">
          <h2 class="title-lg" id="cta-title">Send your first parcel today.</h2>
          <p class="lead">Create an account in a minute, get a price for your route and book a rider.</p>
          <div class="cluster">
            <a class="btn btn-primary btn-lg btn--arrow" routerLink="/signup">Create an account</a>
            <a class="btn btn-secondary btn-lg" routerLink="/login">Sign in</a>
          </div>
        </div>
        <div class="cta-photo">
          <img class="cover" src="img/photos/tuk-tuk.webp" alt="A tuk-tuk on a street in Sri Lanka." width="1600" height="1067" loading="lazy" decoding="async" />
        </div>
      </div>
    </section>
  `,
})
export class LandingPage {
  private readonly router = inject(Router);

  private readonly trackTab = viewChild<ElementRef<HTMLButtonElement>>('trackTab');
  private readonly priceTab = viewChild<ElementRef<HTMLButtonElement>>('priceTab');
  private readonly trackingInput = viewChild<ElementRef<HTMLInputElement>>('trackingInput');

  protected readonly cities = CITIES;
  protected readonly tab = signal<LandingTab>('track');

  // Track a parcel
  protected readonly trackingNo = signal('');
  protected readonly trackError = signal(false);

  // Get a price
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly weight = signal('');
  protected readonly service = signal<DeliveryType>('STANDARD');
  protected readonly priceTried = signal(false);

  protected readonly weightValid = computed(() => {
    const w = Number(this.weight().trim().replace(',', '.'));
    return this.weight().trim() !== '' && Number.isFinite(w) && w > 0 && w <= MAX_WEIGHT_KG;
  });

  protected selectTab(tab: LandingTab): void {
    this.tab.set(tab);
  }

  /** Arrow keys, Home and End move between the two tabs (WAI-ARIA tabs pattern). */
  protected onTabKey(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let next: LandingTab;
    if (event.key === 'Home') next = 'track';
    else if (event.key === 'End') next = 'price';
    else next = this.tab() === 'track' ? 'price' : 'track';
    this.tab.set(next);
    (next === 'track' ? this.trackTab() : this.priceTab())?.nativeElement.focus();
  }

  /** "Get a price" further down the page opens the price tab in the hero card. */
  protected openPriceTab(): void {
    this.tab.set('price');
    const tab = this.priceTab()?.nativeElement;
    tab?.scrollIntoView({ block: 'center' });
    tab?.focus({ preventScroll: true });
  }

  protected onTrackingInput(event: Event): void {
    this.trackingNo.set((event.target as HTMLInputElement).value);
    this.trackError.set(false);
  }

  protected onTrack(event: Event): void {
    event.preventDefault();
    const no = this.trackingNo().replace(/\s+/g, '').toUpperCase();
    if (!no) {
      this.trackError.set(true);
      this.trackingInput()?.nativeElement.focus();
      return;
    }
    void this.router.navigate(['/track'], { queryParams: { trackingNo: no } });
  }

  /**
   * Prices need an account, so this hands the choices to the booking form as query parameters. A guest goes through
   * sign-in first; the guard keeps the parameters in the return address.
   */
  protected onPrice(event: Event): void {
    event.preventDefault();
    this.priceTried.set(true);
    if (!this.from() || !this.to() || !this.weightValid()) {
      const firstInvalid = !this.from() ? 'price-from' : !this.to() ? 'price-to' : 'price-weight';
      document.getElementById(firstInvalid)?.focus();
      return;
    }
    void this.router.navigate(['/book'], {
      queryParams: {
        from: this.from(),
        to: this.to(),
        weight: Number(this.weight().trim().replace(',', '.')),
        service: this.service(),
      },
    });
  }
}
