import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ParcelApi } from '../../core/api/parcel.api';
import { PricingApi } from '../../core/api/pricing.api';
import {
  CreateCustomerParcelRequest,
  CustomerParcelDetail,
  DeliveryType,
  ParcelSize,
} from '../../core/models/parcel.model';
import {
  PricingEstimateRequest,
  PricingEstimateResponse,
  PricingZone,
} from '../../core/models/pricing.model';
import {
  compactPhone,
  deliveryTypeLabel,
  formatMoney,
  formatPhone,
  formatTime,
  formatWeight,
  friendlyError,
  sizeLabel,
} from '../../core/util/format';
import { generateId } from '../../core/util/id.util';

/** Weight limits of the price service (above 0, at most 20 kg). */
export const MAX_WEIGHT_KG = 20;

type BookingStep = 'details' | 'review';
type BookingField =
  | 'originZone'
  | 'pickupCity'
  | 'pickupAddress'
  | 'recipientName'
  | 'recipientPhone'
  | 'destinationZone'
  | 'dropoffCity'
  | 'dropoffAddress'
  | 'weight';

interface SizeOption {
  value: ParcelSize;
  title: string;
  text: string;
}

const SIZE_OPTIONS: readonly SizeOption[] = [
  { value: 'SMALL', title: 'Small', text: 'Documents, a phone, a small box' },
  { value: 'MEDIUM', title: 'Medium', text: 'A shoe box to a small bag' },
  { value: 'LARGE', title: 'Large', text: 'Bulky or awkward items' },
];

@Component({
  selector: 'app-book-delivery-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './book-delivery.page.css',
  template: `
    <div class="container page">
      @if (bookedParcel(); as parcel) {
        <section class="success" aria-labelledby="success-title">
          <div class="success__body" role="status">
            <svg class="icon success__icon" aria-hidden="true"><use href="img/icons.svg#circle-check" /></svg>
            <h1 id="success-title">Booking confirmed</h1>
            <p class="muted">Your tracking number</p>
            <div class="success__ref">
              <span class="ref">{{ parcel.trackingNumber }}</span>
              <button type="button" class="icon-btn" (click)="copyTracking(parcel.trackingNumber)">
                <svg class="icon" aria-hidden="true"><use href="img/icons.svg#copy" /></svg>
                <span class="visually-hidden">Copy the tracking number</span>
              </button>
            </div>
            <p class="small muted" aria-live="polite">{{ copied() ? 'Copied.' : '' }}</p>
            <p>
              We emailed the tracking number to you. A rider will be assigned to collect the parcel in
              {{ parcel.pickup.city }}.
            </p>
          </div>

          <dl class="details success__facts">
            <dt>Route</dt>
            <dd>{{ parcel.pickup.city }} to {{ parcel.dropoff.city }}</dd>
            <dt>Recipient</dt>
            <dd>{{ parcel.recipient.name }}, {{ phone(parcel.recipient.phone) }}</dd>
            <dt>Parcel</dt>
            <dd>{{ sizeName(parcel.size) }}, {{ weight(parcel.weightKg) }}, {{ service(parcel.deliveryType) }}</dd>
            @if (parcel.pricing; as pr) {
              <dt>Price</dt>
              <dd>{{ money(pr.totalFee, pr.currency) }}</dd>
            }
          </dl>

          <div class="form-actions">
            <a [routerLink]="['/parcels', parcel.id]" class="btn btn-primary btn--arrow">View delivery</a>
            <a routerLink="/track" [queryParams]="{ trackingNo: parcel.trackingNumber }" class="btn btn-secondary">Track parcel</a>
            <button type="button" class="btn btn-ghost" (click)="resetForm()">Book another delivery</button>
          </div>
        </section>
      } @else {
        <header class="page-head">
          <div>
            <p class="muted small">Step {{ step() === 'details' ? 1 : 2 }} of 2</p>
            <h1>{{ step() === 'details' ? 'Book a delivery' : 'Check and book' }}</h1>
            <p class="page-head__lead">
              @if (step() === 'details') {
                Fields marked <span class="field__req" aria-hidden="true">*</span><span class="visually-hidden">with a star</span>
                are required. You see the full price before you book.
              } @else {
                Make sure everything is right. Nothing is booked until you choose Book delivery.
              }
            </p>
          </div>
        </header>

        @if (prefilled()) {
          <div class="alert alert--info">
            <div>We filled in the route, weight and service you chose. Add the addresses and get the price.</div>
          </div>
        }

        <div class="booking">
          <div class="booking__main">
            @if (step() === 'details') {
              <form id="booking-form" class="stack stack-7" novalidate (submit)="goToReview($event)">
                @if (zonesError(); as zErr) {
                  <div class="alert alert--danger" role="alert">
                    <div class="stack stack-3">
                      <div><strong>We could not load the delivery areas</strong>{{ zErr }}</div>
                      <div><button type="button" class="btn btn-secondary btn-sm" (click)="loadZones()">Try again</button></div>
                    </div>
                  </div>
                }

                @if (formError()) {
                  <div #formAlert class="alert alert--danger" role="alert" tabindex="-1">
                    <div><strong>Some details are missing</strong>Check the highlighted fields, then continue.</div>
                  </div>
                }

                <fieldset class="form-section">
                  <legend>Pick-up</legend>
                  <div class="form-grid">
                    <div class="field">
                      <label class="field__label" for="origin-zone">Pick-up area <span class="field__req" aria-hidden="true">*</span></label>
                      <select
                        id="origin-zone"
                        class="input"
                        required
                        aria-describedby="origin-zone-hint"
                        [attr.aria-invalid]="show('originZone', !originZone()) ? true : null"
                        [disabled]="loadingZones() || zones().length === 0"
                        (change)="onOriginZoneChange($any($event.target).value)"
                        (blur)="touch('originZone')"
                      >
                        <option value="" [selected]="!originZone()">{{ loadingZones() ? 'Loading areas' : 'Choose an area' }}</option>
                        @for (zone of zones(); track zone.code) {
                          <option [value]="zone.code" [selected]="zone.code === originZone()">{{ zone.name }}</option>
                        }
                      </select>
                      <p class="field__hint" id="origin-zone-hint">The city the rider collects from. It sets the price.</p>
                    </div>
                    <div class="field">
                      <label class="field__label" for="pickup-city">Town or suburb <span class="field__req" aria-hidden="true">*</span></label>
                      <input
                        id="pickup-city"
                        class="input"
                        type="text"
                        placeholder="e.g. Nugegoda"
                        autocomplete="address-level2"
                        maxlength="100"
                        required
                        aria-describedby="pickup-city-err"
                        [attr.aria-invalid]="show('pickupCity', !pickupCity().trim()) ? true : null"
                        [value]="pickupCity()"
                        (input)="pickupCity.set($any($event.target).value)"
                        (blur)="touch('pickupCity')"
                      />
                      @if (show('pickupCity', !pickupCity().trim())) {
                        <p class="field__error" id="pickup-city-err">Enter the town or suburb of the pick-up address.</p>
                      }
                    </div>
                    <div class="field span-2">
                      <label class="field__label" for="pickup-address">Street address <span class="field__req" aria-hidden="true">*</span></label>
                      <input
                        id="pickup-address"
                        class="input"
                        type="text"
                        placeholder="e.g. 42 Temple Road, near the post office"
                        autocomplete="street-address"
                        maxlength="300"
                        required
                        aria-describedby="pickup-address-hint pickup-address-err"
                        [attr.aria-invalid]="show('pickupAddress', !pickupAddress().trim()) ? true : null"
                        [value]="pickupAddress()"
                        (input)="pickupAddress.set($any($event.target).value)"
                        (blur)="touch('pickupAddress')"
                      />
                      @if (show('pickupAddress', !pickupAddress().trim())) {
                        <p class="field__error" id="pickup-address-err">Enter the house number and street where the rider collects.</p>
                      } @else {
                        <p class="field__hint" id="pickup-address-hint">House number, street and a landmark if the place is hard to find.</p>
                      }
                    </div>
                    <div class="field">
                      <label class="field__label" for="pickup-postal">Postal code <span class="field__opt">(optional)</span></label>
                      <input
                        id="pickup-postal"
                        class="input"
                        type="text"
                        inputmode="numeric"
                        placeholder="e.g. 10250"
                        autocomplete="postal-code"
                        maxlength="16"
                        [value]="pickupPostalCode()"
                        (input)="pickupPostalCode.set($any($event.target).value)"
                      />
                    </div>
                  </div>
                </fieldset>

                <fieldset class="form-section">
                  <legend>Delivery</legend>
                  <div class="form-grid">
                    <div class="field">
                      <label class="field__label" for="recipient-name">Recipient's name <span class="field__req" aria-hidden="true">*</span></label>
                      <input
                        id="recipient-name"
                        class="input"
                        type="text"
                        placeholder="e.g. Nimali Perera"
                        autocomplete="off"
                        maxlength="120"
                        required
                        aria-describedby="recipient-name-err"
                        [attr.aria-invalid]="show('recipientName', recipientName().trim().length < 2) ? true : null"
                        [value]="recipientName()"
                        (input)="recipientName.set($any($event.target).value)"
                        (blur)="touch('recipientName')"
                      />
                      @if (show('recipientName', recipientName().trim().length < 2)) {
                        <p class="field__error" id="recipient-name-err">Enter the name of the person receiving the parcel.</p>
                      }
                    </div>
                    <div class="field">
                      <label class="field__label" for="recipient-phone">Recipient's mobile <span class="field__req" aria-hidden="true">*</span></label>
                      <input
                        id="recipient-phone"
                        class="input"
                        type="tel"
                        inputmode="tel"
                        placeholder="e.g. 077 123 4567"
                        autocomplete="off"
                        required
                        aria-describedby="recipient-phone-hint recipient-phone-err"
                        [attr.aria-invalid]="show('recipientPhone', !isPhoneValid()) ? true : null"
                        [value]="recipientPhone()"
                        (input)="recipientPhone.set($any($event.target).value)"
                        (blur)="touch('recipientPhone')"
                      />
                      @if (show('recipientPhone', !isPhoneValid())) {
                        <p class="field__error" id="recipient-phone-err">Enter a number like 077 123 4567 or +94 77 123 4567.</p>
                      } @else {
                        <p class="field__hint" id="recipient-phone-hint">A local number like 077 123 4567, or with +94.</p>
                      }
                    </div>
                    <div class="field span-2">
                      <label class="field__label" for="recipient-email">Recipient's email <span class="field__opt">(optional)</span></label>
                      <input
                        id="recipient-email"
                        class="input"
                        type="email"
                        inputmode="email"
                        placeholder="e.g. nimali@example.com"
                        autocomplete="off"
                        maxlength="254"
                        aria-describedby="recipient-email-hint"
                        [value]="recipientEmail()"
                        (input)="recipientEmail.set($any($event.target).value)"
                      />
                      <p class="field__hint" id="recipient-email-hint">Saved with the delivery details.</p>
                    </div>
                    <div class="field">
                      <label class="field__label" for="destination-zone">Delivery area <span class="field__req" aria-hidden="true">*</span></label>
                      <select
                        id="destination-zone"
                        class="input"
                        required
                        aria-describedby="destination-zone-hint"
                        [attr.aria-invalid]="show('destinationZone', !destinationZone()) ? true : null"
                        [disabled]="loadingZones() || zones().length === 0"
                        (change)="onDestinationZoneChange($any($event.target).value)"
                        (blur)="touch('destinationZone')"
                      >
                        <option value="" [selected]="!destinationZone()">{{ loadingZones() ? 'Loading areas' : 'Choose an area' }}</option>
                        @for (zone of zones(); track zone.code) {
                          <option [value]="zone.code" [selected]="zone.code === destinationZone()">{{ zone.name }}</option>
                        }
                      </select>
                      <p class="field__hint" id="destination-zone-hint">The city the parcel goes to.</p>
                    </div>
                    <div class="field">
                      <label class="field__label" for="dropoff-city">Town or suburb <span class="field__req" aria-hidden="true">*</span></label>
                      <input
                        id="dropoff-city"
                        class="input"
                        type="text"
                        placeholder="e.g. Peradeniya"
                        autocomplete="off"
                        maxlength="100"
                        required
                        aria-describedby="dropoff-city-err"
                        [attr.aria-invalid]="show('dropoffCity', !dropoffCity().trim()) ? true : null"
                        [value]="dropoffCity()"
                        (input)="dropoffCity.set($any($event.target).value)"
                        (blur)="touch('dropoffCity')"
                      />
                      @if (show('dropoffCity', !dropoffCity().trim())) {
                        <p class="field__error" id="dropoff-city-err">Enter the town or suburb of the delivery address.</p>
                      }
                    </div>
                    <div class="field span-2">
                      <label class="field__label" for="dropoff-address">Street address <span class="field__req" aria-hidden="true">*</span></label>
                      <input
                        id="dropoff-address"
                        class="input"
                        type="text"
                        placeholder="e.g. 15 Lake Drive, second floor"
                        autocomplete="off"
                        maxlength="300"
                        required
                        aria-describedby="dropoff-address-hint dropoff-address-err"
                        [attr.aria-invalid]="show('dropoffAddress', !dropoffAddress().trim()) ? true : null"
                        [value]="dropoffAddress()"
                        (input)="dropoffAddress.set($any($event.target).value)"
                        (blur)="touch('dropoffAddress')"
                      />
                      @if (show('dropoffAddress', !dropoffAddress().trim())) {
                        <p class="field__error" id="dropoff-address-err">Enter the house number and street to deliver to.</p>
                      } @else {
                        <p class="field__hint" id="dropoff-address-hint">House number, street, and floor or flat if there is one.</p>
                      }
                    </div>
                    <div class="field">
                      <label class="field__label" for="dropoff-postal">Postal code <span class="field__opt">(optional)</span></label>
                      <input
                        id="dropoff-postal"
                        class="input"
                        type="text"
                        inputmode="numeric"
                        placeholder="e.g. 20400"
                        autocomplete="off"
                        maxlength="16"
                        [value]="dropoffPostalCode()"
                        (input)="dropoffPostalCode.set($any($event.target).value)"
                      />
                    </div>
                  </div>
                </fieldset>

                <fieldset class="form-section">
                  <legend>Parcel</legend>
                  <div class="stack stack-5">
                    <div class="field">
                      <span class="field__label" id="size-label">Size <span class="field__req" aria-hidden="true">*</span></span>
                      <div class="option-grid" role="radiogroup" aria-labelledby="size-label" aria-describedby="size-hint">
                        @for (option of sizeOptions; track option.value) {
                          <label class="option">
                            <input type="radio" name="parcel-size" [value]="option.value" [checked]="size() === option.value" (change)="onSizeChange(option.value)" />
                            <span class="option__body">
                              <span class="option__title">{{ option.title }}</span>
                              <span class="option__text">{{ option.text }}</span>
                            </span>
                          </label>
                        }
                      </div>
                      <p class="field__hint" id="size-hint">Pick the size that fits. A larger size adds to the price.</p>
                    </div>

                    <div class="form-grid">
                      <div class="field">
                        <label class="field__label" for="parcel-weight">Weight <span class="field__req" aria-hidden="true">*</span></label>
                        <div class="input-group">
                          <input
                            id="parcel-weight"
                            class="input"
                            type="text"
                            inputmode="decimal"
                            placeholder="e.g. 1.5"
                            autocomplete="off"
                            required
                            aria-describedby="parcel-weight-hint parcel-weight-err"
                            [attr.aria-invalid]="show('weight', !isWeightValid()) ? true : null"
                            [value]="weightText()"
                            (input)="onWeightChange($any($event.target).value)"
                            (blur)="touch('weight')"
                          />
                          <span class="input-group__affix">kg</span>
                        </div>
                        @if (show('weight', !isWeightValid())) {
                          <p class="field__error" id="parcel-weight-err">Enter a weight above 0 and up to 20 kg, like 1.5.</p>
                        } @else {
                          <p class="field__hint" id="parcel-weight-hint">Up to 20 kg. A rough figure is fine.</p>
                        }
                      </div>
                      <div class="field">
                        <label class="field__label" for="parcel-description">What is inside <span class="field__opt">(optional)</span></label>
                        <input
                          id="parcel-description"
                          class="input"
                          type="text"
                          placeholder="e.g. Books and a phone charger"
                          autocomplete="off"
                          maxlength="255"
                          aria-describedby="parcel-description-hint"
                          [value]="description()"
                          (input)="description.set($any($event.target).value)"
                        />
                        <p class="field__hint" id="parcel-description-hint">Helps the rider handle it with care.</p>
                      </div>
                      <div class="field span-2">
                        <label class="field__label" for="parcel-notes">Notes for the rider <span class="field__opt">(optional)</span></label>
                        <textarea
                          id="parcel-notes"
                          class="input"
                          rows="3"
                          maxlength="500"
                          placeholder="e.g. Call before you arrive. The gate is blue."
                          aria-describedby="parcel-notes-hint"
                          [value]="notes()"
                          (input)="notes.set($any($event.target).value)"
                        ></textarea>
                        <p class="field__hint" id="parcel-notes-hint">Up to 500 characters.</p>
                      </div>
                    </div>
                  </div>
                </fieldset>

                <fieldset class="form-section">
                  <legend>Service</legend>
                  <div class="stack stack-5">
                    <div class="option-grid" role="radiogroup" aria-label="Service">
                      <label class="option">
                        <input type="radio" name="delivery-type" value="STANDARD" [checked]="deliveryType() === 'STANDARD'" (change)="onDeliveryTypeChange('STANDARD')" />
                        <span class="option__body">
                          <span class="option__title">Standard</span>
                          <span class="option__text">The regular fare for the route.</span>
                        </span>
                      </label>
                      <label class="option">
                        <input type="radio" name="delivery-type" value="EXPRESS" [checked]="deliveryType() === 'EXPRESS'" (change)="onDeliveryTypeChange('EXPRESS')" />
                        <span class="option__body">
                          <span class="option__title">Express</span>
                          <span class="option__text">Booked as express, with the route's express surcharge.</span>
                        </span>
                      </label>
                    </div>
                    <div class="field promo">
                      <label class="field__label" for="promo-code">Promo code <span class="field__opt">(optional)</span></label>
                      <input
                        id="promo-code"
                        class="input"
                        type="text"
                        placeholder="e.g. SAVE10"
                        autocomplete="off"
                        autocapitalize="characters"
                        spellcheck="false"
                        maxlength="40"
                        aria-describedby="promo-code-hint"
                        [value]="promoCode()"
                        (input)="onPromoCodeChange($any($event.target).value)"
                      />
                      <p class="field__hint" id="promo-code-hint">If you have one. The discount shows in the price.</p>
                    </div>
                  </div>
                </fieldset>
              </form>
            } @else {
              <section class="card stack stack-5" aria-labelledby="review-title">
                <h2 #reviewTitle id="review-title" class="card__title" tabindex="-1">Your booking</h2>
                <dl class="details">
                  <dt>Pick-up</dt>
                  <dd>{{ pickupAddress() }}<br />{{ pickupCity() }}{{ pickupPostalCode() ? ' ' + pickupPostalCode() : '' }}, {{ zoneName(originZone()) }}</dd>
                  <dt>Deliver to</dt>
                  <dd>
                    {{ recipientName() }}, {{ phone(recipientPhone()) }}<br />
                    {{ dropoffAddress() }}<br />{{ dropoffCity() }}{{ dropoffPostalCode() ? ' ' + dropoffPostalCode() : '' }}, {{ zoneName(destinationZone()) }}
                    @if (recipientEmail().trim()) {
                      <br /><span class="muted">{{ recipientEmail().trim() }}</span>
                    }
                  </dd>
                  <dt>Parcel</dt>
                  <dd>{{ sizeName(size()) }}, {{ weight(weightKg()) }}</dd>
                  <dt>Service</dt>
                  <dd>{{ service(deliveryType()) }}</dd>
                  @if (description().trim()) {
                    <dt>What is inside</dt>
                    <dd>{{ description().trim() }}</dd>
                  }
                  @if (notes().trim()) {
                    <dt>Notes for the rider</dt>
                    <dd>{{ notes().trim() }}</dd>
                  }
                </dl>
                <div>
                  <button type="button" class="link-button" (click)="backToDetails()">Change details</button>
                </div>
              </section>

              @if (bookingError(); as bErr) {
                <div #bookingAlert class="alert alert--danger" role="alert" tabindex="-1">
                  <div><strong>We could not book this delivery</strong>{{ bErr }}</div>
                </div>
              }

              @if (!currentQuote() || isQuoteExpired()) {
                <div class="alert alert--warning">
                  <div class="stack stack-3">
                    <div><strong>The price needs updating</strong>Prices hold for 15 minutes. Get a new price to book.</div>
                    <div>
                      <button type="button" class="btn btn-secondary btn-sm" [attr.aria-busy]="estimating() ? true : null" [disabled]="estimating()" (click)="onRequestEstimate()">
                        Get a new price
                      </button>
                    </div>
                  </div>
                </div>
              }

              <div class="form-actions review-actions">
                <button
                  type="button"
                  class="btn btn-primary btn-lg"
                  [attr.aria-busy]="submitting() ? true : null"
                  [disabled]="!canConfirmBooking() || submitting()"
                  (click)="onConfirmBooking()"
                >
                  {{ submitting() ? 'Booking' : 'Book delivery' }}
                </button>
                <button type="button" class="btn btn-secondary btn-lg" [disabled]="submitting()" (click)="backToDetails()">Back</button>
              </div>
              <p class="muted small">You can cancel the booking until the rider picks the parcel up.</p>
            }
          </div>

          <aside class="booking__aside" aria-labelledby="price-title">
            <section class="card receipt">
              <h2 id="price-title" class="card__title">Price</h2>
              <p class="receipt__route">
                @if (originZone() && destinationZone()) {
                  <strong>{{ zoneName(originZone()) }} to {{ zoneName(destinationZone()) }}</strong>
                } @else {
                  <strong>Choose both areas</strong>
                }
                <span class="muted small">
                  {{ sizeName(size()) }}{{ isWeightValid() ? ', ' + weight(weightKg()) : '' }}, {{ service(deliveryType()) }}
                </span>
              </p>

              <div aria-live="polite" class="stack stack-3">
                @if (estimating()) {
                  <p class="muted small">Working out the price</p>
                  <div class="skeleton skeleton--rows"></div>
                } @else if (estimateError(); as err) {
                  <div class="alert alert--danger" role="alert"><div>{{ err }}</div></div>
                } @else if (currentQuote(); as quote) {
                  <dl class="receipt__rows">
                    <div><dt>Base fare</dt><dd>{{ money(quote.amounts.baseAmount, quote.currency) }}</dd></div>
                    <div><dt>Weight, {{ weight(weightKg()) }}</dt><dd>{{ money(quote.amounts.weightAmount, quote.currency) }}</dd></div>
                    <div><dt>Size, {{ sizeName(size()) }}</dt><dd>{{ money(quote.amounts.sizeAmount, quote.currency) }}</dd></div>
                    @if (quote.amounts.expressAmount > 0) {
                      <div><dt>Express</dt><dd>{{ money(quote.amounts.expressAmount, quote.currency) }}</dd></div>
                    }
                    @if (quote.amounts.discountAmount > 0) {
                      <div class="receipt__discount">
                        <dt>Promo {{ quote.promoCode || '' }}</dt>
                        <dd>&minus;{{ money(quote.amounts.discountAmount, quote.currency) }}</dd>
                      </div>
                    }
                  </dl>
                  <div class="receipt__total">
                    <span>Total</span>
                    <span>{{ money(quote.amounts.totalAmount, quote.currency) }}</span>
                  </div>
                  @if (isQuoteExpired()) {
                    <p class="receipt__small receipt__small--warn">This price expired at {{ time(quote.expiresAt) }}. Get a new one to book.</p>
                  } @else {
                    <p class="receipt__small">Valid until {{ time(quote.expiresAt) }}. Prices in Sri Lankan rupees.</p>
                  }
                } @else {
                  <p class="muted small">Choose both areas, the size, weight and service, then get the price. It holds for 15 minutes.</p>
                }
              </div>

              @if (step() === 'details') {
                @if (currentQuote() && !isQuoteExpired()) {
                  <button type="submit" form="booking-form" class="btn btn-primary btn-block btn--arrow">Continue</button>
                } @else {
                  <button
                    type="button"
                    class="btn btn-primary btn-block"
                    [attr.aria-busy]="estimating() ? true : null"
                    [disabled]="estimating()"
                    (click)="onGetPriceClick()"
                  >
                    Get price
                  </button>
                }
              }
            </section>
          </aside>
        </div>
      }
    </div>
  `,
})
export class BookDeliveryPage implements OnInit {
  private readonly pricingApi = inject(PricingApi);
  private readonly parcelApi = inject(ParcelApi);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formAlert = viewChild<ElementRef<HTMLElement>>('formAlert');
  private readonly bookingAlert = viewChild<ElementRef<HTMLElement>>('bookingAlert');
  private readonly reviewTitle = viewChild<ElementRef<HTMLElement>>('reviewTitle');

  /**
   * The Idempotency-Key of the latest booking submission. Submitting the same booking again (a retry after
   * a timeout or network error) reuses it, so the backend cannot create duplicate parcels; changing anything starts a new attempt.
   */
  private attempt: { fingerprint: string; idempotencyKey: string } | null = null;

  /** City names or codes handed over by the landing page, applied once the zones are loaded. */
  private pendingRoute: { from: string | null; to: string | null } | null = null;

  protected readonly sizeOptions = SIZE_OPTIONS;
  protected readonly step = signal<BookingStep>('details');
  protected readonly prefilled = signal(false);
  protected readonly copied = signal(false);

  // Delivery Zones
  protected readonly zones = signal<PricingZone[]>([]);
  protected readonly loadingZones = signal(false);
  protected readonly zonesError = signal<string | null>(null);

  // Recipient Information
  protected readonly recipientName = signal('');
  protected readonly recipientPhone = signal('');
  protected readonly recipientEmail = signal('');

  // Pickup Location
  protected readonly originZone = signal('');
  protected readonly pickupCity = signal('');
  protected readonly pickupAddress = signal('');
  protected readonly pickupPostalCode = signal('');

  // Dropoff Location
  protected readonly destinationZone = signal('');
  protected readonly dropoffCity = signal('');
  protected readonly dropoffAddress = signal('');
  protected readonly dropoffPostalCode = signal('');

  // Package Specifications
  protected readonly weightKg = signal<number>(0);
  /** What the person typed in the weight field, so the field is never rewritten while typing. */
  protected readonly weightText = signal('');
  protected readonly size = signal<ParcelSize>('SMALL');
  protected readonly deliveryType = signal<DeliveryType>('STANDARD');
  protected readonly description = signal('');
  protected readonly notes = signal('');
  protected readonly promoCode = signal('');

  // Pricing & Booking State
  protected readonly currentQuote = signal<PricingEstimateResponse | null>(null);
  protected readonly estimating = signal(false);
  protected readonly estimateError = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly bookingError = signal<string | null>(null);
  protected readonly bookedParcel = signal<CustomerParcelDetail | null>(null);

  // Inline errors appear after a field was left or after a continue attempt.
  protected readonly touched = signal<Partial<Record<BookingField, boolean>>>({});
  protected readonly submitted = signal(false);
  protected readonly priceTried = signal(false);
  protected readonly formError = signal(false);

  /** The clock, ticking so a price that runs out while the page is open shows as expired. */
  private readonly now = signal(Date.now());

  // Validation Computeds
  protected readonly isPhoneValid = computed(() => {
    const p = compactPhone(this.recipientPhone());
    return /^\+?[0-9]{9,15}$/.test(p);
  });

  protected readonly isRecipientValid = computed(() => {
    return this.recipientName().trim().length >= 2 && this.isPhoneValid();
  });

  protected readonly isPickupValid = computed(() => {
    return (
      this.pickupAddress().trim().length > 0 &&
      this.pickupCity().trim().length > 0 &&
      !!this.originZone()
    );
  });

  protected readonly isDropoffValid = computed(() => {
    return (
      this.dropoffAddress().trim().length > 0 &&
      this.dropoffCity().trim().length > 0 &&
      !!this.destinationZone()
    );
  });

  protected readonly isWeightValid = computed(() => {
    const w = this.weightKg();
    return typeof w === 'number' && !isNaN(w) && w > 0 && w <= MAX_WEIGHT_KG;
  });

  protected readonly canRequestEstimate = computed(() => {
    return (
      !!this.originZone() &&
      !!this.destinationZone() &&
      this.isWeightValid() &&
      !this.estimating()
    );
  });

  protected readonly isQuoteExpired = computed(() => {
    const quote = this.currentQuote();
    if (!quote) return false;
    return this.now() >= new Date(quote.expiresAt).getTime();
  });

  protected readonly canConfirmBooking = computed(() => {
    return (
      !!this.currentQuote() &&
      !this.isQuoteExpired() &&
      this.isRecipientValid() &&
      this.isPickupValid() &&
      this.isDropoffValid() &&
      !this.submitting() &&
      !this.estimating()
    );
  });

  protected readonly money = formatMoney;
  protected readonly time = formatTime;
  protected readonly weight = formatWeight;
  protected readonly service = deliveryTypeLabel;
  protected readonly phone = formatPhone;
  protected readonly sizeName = sizeLabel;

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 15000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  ngOnInit(): void {
    this.applyQueryPrefill();
    this.loadZones();
  }

  protected zoneName(code: string): string {
    return this.zones().find((z) => z.code === code)?.name ?? '';
  }

  /** An error shows once the field was left, or after Get price / Continue. */
  protected show(field: BookingField, invalid: boolean): boolean {
    if (!invalid) return false;
    const pricingField = field === 'originZone' || field === 'destinationZone' || field === 'weight';
    return this.submitted() || (pricingField && this.priceTried()) || !!this.touched()[field];
  }

  protected touch(field: BookingField): void {
    this.touched.update((t) => ({ ...t, [field]: true }));
  }

  protected loadZones(): void {
    this.loadingZones.set(true);
    this.zonesError.set(null);

    this.pricingApi
      .getZones()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => {
          this.zones.set(zones);
          this.loadingZones.set(false);
          this.applyPendingRoute(zones);
          if (zones.length > 0) {
            if (!this.originZone()) {
              this.originZone.set(zones[0].code);
            }
            if (!this.destinationZone()) {
              this.destinationZone.set(zones.length > 1 ? zones[1].code : zones[0].code);
            }
          }
        },
        error: () => {
          this.loadingZones.set(false);
          this.zonesError.set('Check your connection and try again.');
        },
      });
  }

  // Field change handlers that invalidate existing quotes
  protected onOriginZoneChange(zoneCode: string): void {
    this.originZone.set(zoneCode);
    this.invalidateQuote();
  }

  protected onDestinationZoneChange(zoneCode: string): void {
    this.destinationZone.set(zoneCode);
    this.invalidateQuote();
  }

  protected onWeightChange(val: string): void {
    this.weightText.set(val);
    const num = parseFloat(val.replace(',', '.'));
    this.weightKg.set(isNaN(num) ? 0 : num);
    this.invalidateQuote();
  }

  protected onSizeChange(sizeVal: ParcelSize): void {
    this.size.set(sizeVal);
    this.invalidateQuote();
  }

  protected onDeliveryTypeChange(typeVal: DeliveryType): void {
    this.deliveryType.set(typeVal);
    this.invalidateQuote();
  }

  protected onPromoCodeChange(promo: string): void {
    this.promoCode.set(promo.trim().toUpperCase());
    this.invalidateQuote();
  }

  private invalidateQuote(): void {
    this.estimateError.set(null);
    if (this.currentQuote()) {
      this.currentQuote.set(null);
    }
  }

  /** Get price: show what is missing for a price, or ask for one. */
  protected onGetPriceClick(): void {
    this.priceTried.set(true);
    if (!this.canRequestEstimate()) {
      const first = !this.originZone() ? 'origin-zone' : !this.destinationZone() ? 'destination-zone' : 'parcel-weight';
      document.getElementById(first)?.focus();
      return;
    }
    this.onRequestEstimate();
  }

  // Calculate upfront price quote
  protected onRequestEstimate(): void {
    if (!this.canRequestEstimate() || this.estimating()) {
      return;
    }

    this.estimating.set(true);
    this.estimateError.set(null);
    this.bookingError.set(null);

    const req: PricingEstimateRequest = {
      originZone: this.originZone(),
      destinationZone: this.destinationZone(),
      weightKg: Math.round(this.weightKg() * 1000) / 1000,
      sizeClass: this.size(),
      deliveryType: this.deliveryType(),
      promoCode: this.promoCode().trim() || null,
    };

    this.pricingApi
      .estimate(req)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (quote) => {
          this.now.set(Date.now());
          this.currentQuote.set(quote);
          this.estimating.set(false);
        },
        error: (err: unknown) => {
          this.estimating.set(false);
          this.estimateError.set(this.estimateMessage(err));
        },
      });
  }

  private estimateMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401 || err.status === 403) {
        return 'Your session has ended. Sign in again to get a price.';
      }
      if (err.status === 422 || err.status === 400) {
        const fallback = this.promoCode().trim()
          ? 'We could not price this route with that promo code. Check the code, or remove it, and try again.'
          : 'We cannot price this route right now. Choose other areas or try again later.';
        return friendlyError(err, fallback);
      }
    }
    return friendlyError(err, 'We could not work out the price. Check your connection and try again.');
  }

  /** Continue: check the details, then show the review step. */
  protected goToReview(event?: Event): void {
    event?.preventDefault();
    this.submitted.set(true);
    if (!this.isPickupValid() || !this.isRecipientValid() || !this.isDropoffValid() || !this.isWeightValid()) {
      this.formError.set(true);
      setTimeout(() => this.formAlert()?.nativeElement.focus());
      return;
    }
    if (!this.currentQuote() || this.isQuoteExpired()) {
      this.onGetPriceClick();
      return;
    }
    this.formError.set(false);
    this.bookingError.set(null);
    this.step.set('review');
    this.scrollToTop();
    setTimeout(() => this.reviewTitle()?.nativeElement.focus());
  }

  protected backToDetails(): void {
    this.step.set('details');
    this.scrollToTop();
  }

  private idempotencyKeyFor(request: CreateCustomerParcelRequest): string {
    const fingerprint = JSON.stringify(request);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { fingerprint, idempotencyKey: generateId() };
    }
    return this.attempt.idempotencyKey;
  }

  // Confirm booking with accepted quote
  protected onConfirmBooking(): void {
    const quote = this.currentQuote();
    if (!quote || !this.canConfirmBooking() || this.submitting()) {
      return;
    }

    if (this.isQuoteExpired()) {
      this.showBookingError('Your price has expired. Get a new price before booking.');
      this.currentQuote.set(null);
      return;
    }

    this.submitting.set(true);
    this.bookingError.set(null);

    const bookingRequest: CreateCustomerParcelRequest = {
      recipient: {
        name: this.recipientName().trim(),
        phone: compactPhone(this.recipientPhone()),
        email: this.recipientEmail().trim() || null,
      },
      pickup: {
        addressLine: this.pickupAddress().trim(),
        city: this.pickupCity().trim(),
        postalCode: this.pickupPostalCode().trim() || null,
      },
      dropoff: {
        addressLine: this.dropoffAddress().trim(),
        city: this.dropoffCity().trim(),
        postalCode: this.dropoffPostalCode().trim() || null,
      },
      weightKg: this.weightKg(),
      size: this.size(),
      deliveryType: this.deliveryType(),
      description: this.description().trim() || null,
      notes: this.notes().trim() || null,
      quoteId: quote.quoteId,
    };

    const idempotencyKey = this.idempotencyKeyFor(bookingRequest);

    this.parcelApi
      .create(bookingRequest, idempotencyKey)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (parcel) => {
          this.attempt = null;
          this.submitting.set(false);
          this.bookedParcel.set(parcel);
          this.currentQuote.set(null); // prevent duplicate booking
          this.scrollToTop();
        },
        error: (err: unknown) => {
          this.submitting.set(false);
          if (err instanceof HttpErrorResponse) {
            if (err.status === 409) {
              if (err.error?.code === 'IDEMPOTENCY_KEY_IN_USE') {
                this.showBookingError('This booking is currently being processed. Wait a moment, then check My deliveries.');
                return;
              }
              this.showBookingError('The price expired or has already been accepted. Get a new price and book again.');
              this.currentQuote.set(null);
              return;
            }
            if (err.status === 410) {
              this.showBookingError('The price expired or has already been accepted. Get a new price and book again.');
              this.currentQuote.set(null);
              return;
            }
            if (err.status === 422) {
              if (err.error?.code === 'IDEMPOTENCY_KEY_REUSED') {
                this.showBookingError('A booking attempt conflict occurred. Get a new price and try again.');
                this.attempt = null;
                return;
              }
              this.showBookingError(friendlyError(err, 'Some details were not accepted. Go back, check them and try again.'));
              return;
            }
            if (err.status === 401 || err.status === 403) {
              this.showBookingError('Your session has ended. Sign in again to book this delivery.');
              return;
            }
          }
          this.showBookingError(
            friendlyError(err, 'We could not reach SwiftDrop. Check your connection and try again; you will not be booked twice.'),
          );
        },
      });
  }

  protected resetForm(): void {
    this.attempt = null;
    this.step.set('details');
    this.prefilled.set(false);
    this.bookedParcel.set(null);
    this.currentQuote.set(null);
    this.estimateError.set(null);
    this.bookingError.set(null);
    this.formError.set(false);
    this.submitted.set(false);
    this.priceTried.set(false);
    this.touched.set({});
    this.recipientName.set('');
    this.recipientPhone.set('');
    this.recipientEmail.set('');
    this.pickupAddress.set('');
    this.pickupCity.set('');
    this.pickupPostalCode.set('');
    this.dropoffAddress.set('');
    this.dropoffCity.set('');
    this.dropoffPostalCode.set('');
    this.weightKg.set(0);
    this.weightText.set('');
    this.size.set('SMALL');
    this.deliveryType.set('STANDARD');
    this.description.set('');
    this.notes.set('');
    this.promoCode.set('');
    this.scrollToTop();
  }

  protected copyTracking(trackingNumber: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(trackingNumber).then(
        () => {
          this.copied.set(true);
          setTimeout(() => this.copied.set(false), 2000);
        },
        () => undefined,
      );
    }
  }

  protected formatExpiryTime(expiresAtString: string): string {
    return formatTime(expiresAtString);
  }

  /**
   * Reads what the landing page handed over: `from`, `to` (city names or zone codes), `weight` (kg), `service`
   * (STANDARD or EXPRESS) and `size` (SMALL, MEDIUM or LARGE).
   */
  private applyQueryPrefill(): void {
    const params = this.route.snapshot?.queryParamMap;
    if (!params) return;
    let used = false;

    const from = params.get('from');
    const to = params.get('to');
    if (from || to) {
      this.pendingRoute = { from, to };
      used = true;
    }

    const weightParam = params.get('weight');
    const w = weightParam === null ? NaN : Number(weightParam);
    if (Number.isFinite(w) && w > 0 && w <= MAX_WEIGHT_KG) {
      this.weightKg.set(w);
      this.weightText.set(String(w));
      used = true;
    }

    const service = params.get('service')?.toUpperCase();
    if (service === 'STANDARD' || service === 'EXPRESS') {
      this.deliveryType.set(service);
      used = true;
    }

    const size = params.get('size')?.toUpperCase();
    if (size === 'SMALL' || size === 'MEDIUM' || size === 'LARGE') {
      this.size.set(size);
      used = true;
    }

    this.prefilled.set(used);
  }

  private applyPendingRoute(zones: PricingZone[]): void {
    if (!this.pendingRoute) return;
    const find = (value: string | null) => {
      const v = (value ?? '').trim().toLowerCase();
      return v ? zones.find((z) => z.code.toLowerCase() === v || z.name.toLowerCase() === v) : undefined;
    };
    const origin = find(this.pendingRoute.from);
    const destination = find(this.pendingRoute.to);
    if (origin) this.originZone.set(origin.code);
    if (destination) this.destinationZone.set(destination.code);
    this.pendingRoute = null;
  }

  private showBookingError(message: string): void {
    this.bookingError.set(message);
    setTimeout(() => this.bookingAlert()?.nativeElement.focus());
  }

  private scrollToTop(): void {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0 });
    }
  }
}
