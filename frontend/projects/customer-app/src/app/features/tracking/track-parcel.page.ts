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
import { ActivatedRoute, Router } from '@angular/router';
import { TrackingApi } from '../../core/api/tracking.api';
import { PublicTrackingResponse, TrackingMilestone } from '../../core/models/tracking.model';
import {
  formatDateTime,
  progressIndex,
  PROGRESS_STAGES,
  statusBadgeClass,
  statusLabel,
} from '../../core/util/format';

export const NOT_FOUND_MESSAGE = 'We could not find that parcel. Check the tracking number and try again.';

/** Public tracking: anyone with a tracking number (SD + 11 letters and digits) can follow a parcel. */
@Component({
  selector: 'app-track-parcel-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './track-parcel.page.css',
  template: `
    <section class="page-banner">
      <img src="img/photos/van-road.webp" alt="" width="1600" height="1067" fetchpriority="high" />
      <div class="container">
        <h1>Track a parcel</h1>
        <p>Enter the tracking number to see where the parcel is and every step so far. No account needed.</p>
      </div>
    </section>

    <div class="container page track">
      <form class="card track__form" novalidate (submit)="onTrackSubmit($event)">
        <div class="field">
          <label class="field__label" for="tracking-number-input">Tracking number</label>
          <div class="track__row">
            <input
              #trackingInput
              id="tracking-number-input"
              class="input ref track__input"
              type="text"
              placeholder="e.g. SD260916RNB0E"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              enterkeyhint="search"
              maxlength="32"
              aria-describedby="tracking-hint tracking-err"
              [attr.aria-invalid]="inputError() ? true : null"
              [value]="trackingNumber()"
              (input)="onInputChange($event)"
            />
            <button type="submit" class="btn btn-primary" [attr.aria-busy]="loading() ? true : null" [disabled]="loading()">
              {{ loading() ? 'Tracking' : 'Track parcel' }}
            </button>
          </div>
          @if (inputError()) {
            <p class="field__error" id="tracking-err">Enter the tracking number, for example SD260916RNB0E.</p>
          }
          <p class="field__hint" id="tracking-hint">
            It starts with SD and is in your booking email. Letters and numbers only.
          </p>
        </div>
      </form>

      <div class="track__result" aria-live="polite">
        @if (loading()) {
          <div class="card stack" aria-busy="true">
            <span class="visually-hidden">Looking up the parcel</span>
            <div class="skeleton skeleton--line"></div>
            <div class="skeleton skeleton--short"></div>
            <div class="skeleton skeleton--block"></div>
          </div>
        } @else if (error(); as err) {
          <div class="alert alert--danger" role="alert">
            <div><strong>{{ notFound() ? 'Parcel not found' : 'Tracking is not available right now' }}</strong>{{ err }}</div>
          </div>
        } @else if (result(); as res) {
          <article class="card result" aria-labelledby="result-title">
            <header class="result__head">
              <div>
                <p class="muted small">Tracking number</p>
                <h2 id="result-title" class="ref result__ref">{{ res.trackingNumber }}</h2>
              </div>
              <span class="badge badge--dot result__badge" [class]="badge(res.status)">{{ label(res.status) }}</span>
            </header>

            <dl class="details">
              <dt>From</dt>
              <dd>{{ res.pickupCity }}</dd>
              <dt>To</dt>
              <dd>{{ res.dropoffCity }}</dd>
              <dt>Booked</dt>
              <dd>{{ dateTime(res.createdAt) }}</dd>
              @if (res.deliveredAt) {
                <dt>Delivered</dt>
                <dd>{{ dateTime(res.deliveredAt) }}</dd>
              }
            </dl>

            @if (progress(); as step) {
              <ol class="progress-steps" aria-label="Delivery progress">
                @for (stage of stages; track stage; let i = $index) {
                  <li [class.is-done]="i < step.index || step.done" [class.is-current]="i === step.index && !step.done">
                    {{ stage }}
                  </li>
                }
              </ol>
            }

            <section class="stack" aria-labelledby="history-title">
              <h3 id="history-title">History</h3>
              @if (milestones().length === 0) {
                <p class="muted">Booked. The next step shows here once a rider picks the parcel up.</p>
              } @else {
                <ol class="timeline">
                  @for (m of milestones(); track $index; let first = $first) {
                    <li class="timeline__item" [class.timeline__item--current]="first" [class.timeline__item--done]="!first">
                      <strong>{{ label(m.status) }}</strong>
                      <div class="timeline__time">{{ dateTime(m.occurredAt) }}</div>
                      @if (m.notes) {
                        <p class="small">{{ m.notes }}</p>
                      }
                    </li>
                  }
                </ol>
              }
            </section>
          </article>
        }
      </div>
    </div>
  `,
})
export class TrackParcelPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly trackingApi = inject(TrackingApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly trackingInput = viewChild<ElementRef<HTMLInputElement>>('trackingInput');

  protected readonly stages = PROGRESS_STAGES;
  protected readonly trackingNumber = signal('');
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notFound = signal(false);
  protected readonly inputError = signal(false);
  protected readonly result = signal<PublicTrackingResponse | null>(null);

  /** Newest event first. */
  protected readonly milestones = computed<TrackingMilestone[]>(() =>
    [...(this.result()?.milestones ?? [])].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
    ),
  );

  protected readonly progress = computed(() => {
    const status = this.result()?.status;
    const index = progressIndex(status);
    return index === null ? null : { index, done: status === 'DELIVERED' };
  });

  protected readonly label = statusLabel;
  protected readonly badge = statusBadgeClass;
  protected readonly dateTime = formatDateTime;

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const qTracking = clean(params.get('trackingNo'));
      if (qTracking) {
        this.trackingNumber.set(qTracking);
        this.executeTrack(qTracking);
      }
    });
  }

  protected onInputChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.trackingNumber.set(input.value.toUpperCase());
    this.inputError.set(false);
  }

  protected onTrackSubmit(event?: Event): void {
    event?.preventDefault();
    const no = clean(this.trackingNumber());
    if (!no) {
      this.inputError.set(true);
      this.trackingInput()?.nativeElement.focus();
      return;
    }
    this.trackingNumber.set(no);
    // Keep the number in the address so the result can be shared and survives a reload.
    void this.router.navigate([], { relativeTo: this.route, queryParams: { trackingNo: no }, replaceUrl: true });
    if (this.route.snapshot?.queryParamMap?.get('trackingNo') === no) {
      this.executeTrack(no);
    }
  }

  private executeTrack(no: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.notFound.set(false);
    this.result.set(null);

    this.trackingApi
      .track(no)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.result.set(data);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (err instanceof HttpErrorResponse && (err.status === 404 || err.status === 400)) {
            this.notFound.set(true);
            this.error.set(NOT_FOUND_MESSAGE);
            return;
          }
          this.error.set('We could not look up the parcel just now. Check your connection and try again in a moment.');
        },
      });
  }
}

/** Upper case, without spaces or dashes people copy along. */
function clean(value: string | null | undefined): string {
  return (value ?? '').replace(/[\s-]+/g, '').toUpperCase();
}
