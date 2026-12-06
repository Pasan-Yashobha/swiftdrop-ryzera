import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map, Subscription, switchMap } from 'rxjs';
import { ParcelApi } from '../../core/api/parcel.api';
import { ReceiptApi } from '../../core/api/receipt.api';
import { CustomerParcelDetail, ParcelStatusHistoryDto } from '../../core/models/parcel.model';
import { ReceiptMetadata } from '../../core/models/receipt.model';
import {
  actorLabel,
  deliveryTypeLabel,
  formatDateTime,
  formatMoney,
  formatPhone,
  formatWeight,
  friendlyError,
  progressIndex,
  PROGRESS_STAGES,
  shortRef,
  sizeLabel,
  statusBadgeClass,
  statusLabel,
} from '../../core/util/format';

/** Statuses the Parcel service lets a customer cancel from (its state machine allows CANCELLED from these). */
const CANCELLABLE = ['CREATED', 'ASSIGNED', 'RESCHEDULED'];

@Component({
  selector: 'app-parcel-details-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './parcel-details.page.css',
  template: `
    <div class="container page">
      <a class="back-link" routerLink="/history">
        <svg class="icon" aria-hidden="true"><use href="img/icons.svg#arrow-left" /></svg>
        My deliveries
      </a>

      <header class="page-head">
        <div>
          @if (parcel(); as p) {
            <p class="muted small">Delivery</p>
            <h1 class="detail-title"><span class="ref">{{ p.trackingNumber }}</span></h1>
            <p class="page-head__lead">{{ p.pickup.city }} to {{ p.dropoff.city }}, booked {{ dateTime(p.createdAt) }}</p>
          } @else {
            <h1>Delivery details</h1>
          }
        </div>
        @if (parcel(); as p) {
          <span class="badge badge--dot detail-badge" [class]="badge(p.status)">{{ label(p.status) }}</span>
        }
      </header>

      @if (cancelSuccess(); as successMsg) {
        <div class="alert alert--success" role="status">
          <div><strong>Booking cancelled</strong>{{ successMsg }}</div>
        </div>
      }

      @if (loading()) {
        <div class="detail-grid" aria-busy="true">
          <span class="visually-hidden">Loading the delivery</span>
          <div class="stack">
            <div class="skeleton skeleton--block"></div>
            <div class="skeleton skeleton--tall"></div>
          </div>
          <div class="skeleton skeleton--block"></div>
        </div>
      }

      @if (isUnauthorized()) {
        <div class="alert alert--warning" role="alert">
          <div class="stack stack-3">
            <div><strong>Sign in to see this delivery</strong>Your session has ended, or this delivery belongs to another account.</div>
            <div>
              <a routerLink="/login" [queryParams]="{ returnUrl: '/parcels/' + parcelId() }" class="btn btn-secondary btn-sm">Sign in</a>
            </div>
          </div>
        </div>
      }

      @if (isNotFound()) {
        <div class="empty">
          <svg class="icon" aria-hidden="true"><use href="img/icons.svg#package-x" /></svg>
          <h2 class="card__title">We could not find that delivery</h2>
          <p>It may have been booked from another account. Your own bookings are all in My deliveries.</p>
          <a routerLink="/history" class="btn btn-secondary">Go to My deliveries</a>
        </div>
      }

      @if (error(); as err) {
        <div class="alert alert--danger" role="alert">
          <div class="stack stack-3">
            <div><strong>We could not load this delivery</strong>{{ err }}</div>
            <div><button type="button" class="btn btn-secondary btn-sm" (click)="loadParcel(parcelId())">Try again</button></div>
          </div>
        </div>
      }

      @if (!loading() && parcel(); as p) {
        @if (p.status === 'FAILED' && p.failureReason) {
          <div class="alert alert--warning">
            <div><strong>The rider could not deliver it</strong>{{ p.failureReason }}</div>
          </div>
        }

        <div class="detail-grid">
          <div class="stack stack-6">
            @if (progress(); as step) {
              <section class="card" aria-label="Progress">
                <ol class="progress-steps">
                  @for (stage of stages; track stage; let i = $index) {
                    <li [class.is-done]="i < step.index || step.done" [class.is-current]="i === step.index && !step.done">
                      {{ stage }}
                    </li>
                  }
                </ol>
              </section>
            }

            <section class="card stack stack-5" aria-labelledby="facts-title">
              <h2 id="facts-title" class="card__title">Details</h2>
              <dl class="details">
                <dt>Pick-up</dt>
                <dd>{{ p.pickup.addressLine }}<br />{{ p.pickup.city }}{{ p.pickup.postalCode ? ' ' + p.pickup.postalCode : '' }}</dd>
                <dt>Deliver to</dt>
                <dd>
                  {{ p.recipient.name }}, {{ phone(p.recipient.phone) }}<br />
                  {{ p.dropoff.addressLine }}<br />{{ p.dropoff.city }}{{ p.dropoff.postalCode ? ' ' + p.dropoff.postalCode : '' }}
                  @if (p.recipient.email) {
                    <br /><span class="muted">{{ p.recipient.email }}</span>
                  }
                </dd>
                <dt>Parcel</dt>
                <dd>{{ size(p.size) }}, {{ weight(p.weightKg) }}</dd>
                <dt>Service</dt>
                <dd>{{ service(p.deliveryType) }}</dd>
                @if (p.description) {
                  <dt>What is inside</dt>
                  <dd>{{ p.description }}</dd>
                }
                @if (p.notes) {
                  <dt>Notes for the rider</dt>
                  <dd>{{ p.notes }}</dd>
                }
                <dt>Rider</dt>
                <dd>{{ p.courierId ? 'A rider is assigned to this delivery.' : 'Not assigned yet.' }}</dd>
                @if (p.deliveredAt) {
                  <dt>Delivered</dt>
                  <dd>{{ dateTime(p.deliveredAt) }}</dd>
                }
              </dl>
            </section>

            <section class="card stack stack-5" aria-labelledby="history-title">
              <h2 id="history-title" class="card__title">History</h2>
              @if (history().length === 0) {
                <p class="muted">Nothing has happened to this delivery yet.</p>
              } @else {
                <ol class="timeline">
                  @for (entry of history(); track entry.sequenceNumber; let first = $first) {
                    <li class="timeline__item" [class.timeline__item--current]="first" [class.timeline__item--done]="!first">
                      <strong>{{ label(entry.toStatus) }}</strong>
                      <div class="timeline__time">
                        {{ dateTime(entry.occurredAt) }}@if (actor(entry.actorRole); as who) {<span>, {{ who }}</span>}
                      </div>
                      @if (entry.notes) {
                        <p class="small">{{ entry.notes }}</p>
                      }
                    </li>
                  }
                </ol>
              }
            </section>
          </div>

          <aside class="stack stack-6">
            @if (p.pricing; as pr) {
              <section class="card receipt" aria-labelledby="price-title">
                <h2 id="price-title" class="card__title">Price</h2>
                <dl class="receipt__rows">
                  <div><dt>Base fare</dt><dd>{{ money(pr.baseAmount, pr.currency) }}</dd></div>
                  <div><dt>Weight, {{ weight(p.weightKg) }}</dt><dd>{{ money(pr.weightAmount, pr.currency) }}</dd></div>
                  <div><dt>Size, {{ size(p.size) }}</dt><dd>{{ money(pr.sizeAmount, pr.currency) }}</dd></div>
                  @if (pr.expressAmount > 0) {
                    <div><dt>Express</dt><dd>{{ money(pr.expressAmount, pr.currency) }}</dd></div>
                  }
                  @if (pr.discountAmount > 0) {
                    <div class="receipt__discount"><dt>Discount</dt><dd>&minus;{{ money(pr.discountAmount, pr.currency) }}</dd></div>
                  }
                </dl>
                <div class="receipt__total">
                  <span>Total</span>
                  <span>{{ money(pr.totalFee, pr.currency) }}</span>
                </div>
              </section>
            }

            @if (p.status === 'DELIVERED') {
              <section class="card stack" aria-labelledby="receipt-title">
                <h2 id="receipt-title" class="card__title">Receipt</h2>
                <p class="muted small">A PDF receipt for this delivery. We also emailed it to you.</p>
                <div>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    data-testid="download-receipt-btn"
                    [attr.aria-busy]="downloadingReceipt() ? true : null"
                    [disabled]="downloadingReceipt()"
                    (click)="downloadReceipt()"
                  >
                    <svg class="icon" aria-hidden="true"><use href="img/icons.svg#download" /></svg>
                    <span>{{ downloadingReceipt() ? 'Downloading receipt' : 'Download receipt' }}</span>
                  </button>
                </div>
                @if (receiptError()) {
                  <div class="alert alert--danger" role="alert">
                    <div class="stack stack-3">
                      <div>{{ receiptError() }}</div>
                      <div>
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          data-testid="retry-receipt-btn"
                          [disabled]="downloadingReceipt()"
                          (click)="downloadReceipt()"
                        >
                          Try again
                        </button>
                      </div>
                    </div>
                  </div>
                }
              </section>
            }

            <section class="card stack" aria-labelledby="share-title">
              <h2 id="share-title" class="card__title">Share tracking</h2>
              <p class="muted small">Anyone with the tracking number can follow this parcel, no account needed.</p>
              <div>
                <a class="link-arrow share-link" routerLink="/track" [queryParams]="{ trackingNo: p.trackingNumber }">Open the tracking page</a>
              </div>
            </section>

            @if (canCancel()) {
              <section class="card stack cancel-card" aria-labelledby="cancel-title">
                <h2 id="cancel-title" class="card__title">Cancel this booking</h2>
                <p class="muted small">You can cancel until the rider picks the parcel up.</p>
                @if (cancelError(); as cancelErr) {
                  <div class="alert alert--danger" role="alert">
                    <div>{{ cancelErr }}</div>
                  </div>
                }
                <div>
                  <button
                    type="button"
                    class="btn btn-danger"
                    data-testid="cancel-delivery-btn"
                    [disabled]="cancelling()"
                    (click)="openCancelConfirm()"
                  >
                    Cancel booking
                  </button>
                </div>
              </section>
            } @else if (cancelError(); as cancelErr) {
              <div class="alert alert--danger" role="alert">
                <div>{{ cancelErr }}</div>
              </div>
            }

            <details class="tech">
              <summary>Technical details</summary>
              <div class="tech__body">
                <p class="muted small">Give this reference to support if they ask for it.</p>
                <div class="tech__row">
                  <span>Delivery reference</span>
                  <code class="code">{{ short(p.id) }}</code>
                  <button type="button" class="icon-btn" (click)="copyId(p.id)">
                    <svg class="icon" aria-hidden="true"><use href="img/icons.svg#copy" /></svg>
                    <span class="visually-hidden">Copy the delivery reference</span>
                  </button>
                </div>
                <p class="small muted" aria-live="polite">{{ copied() ? 'Copied.' : '' }}</p>
              </div>
            </details>
          </aside>
        </div>
      }

      @if (parcel(); as p) {
        <dialog #cancelDialog class="cancel-dialog" aria-labelledby="cancel-dialog-title" (close)="onDialogClosed()" (cancel)="onDialogCancel($event)">
          <div class="dialog__head">
            <h2 id="cancel-dialog-title" class="card__title">Cancel booking {{ p.trackingNumber }}?</h2>
          </div>
          <div class="dialog__body stack">
            <p>The rider will not collect this parcel. You cannot undo this.</p>
            <div class="field">
              <label class="field__label" for="cancel-reason-input">Reason <span class="field__opt">(optional)</span></label>
              <textarea
                id="cancel-reason-input"
                class="input"
                rows="3"
                maxlength="500"
                placeholder="e.g. I sent it another way"
                aria-describedby="cancel-reason-hint"
                [value]="cancelReason()"
                (input)="cancelReason.set($any($event.target).value)"
                [disabled]="cancelling()"
              ></textarea>
              <p class="field__hint" id="cancel-reason-hint">Up to 500 characters. It is saved with the delivery.</p>
            </div>
          </div>
          <div class="dialog__foot">
            <button
              type="button"
              class="btn btn-secondary"
              data-testid="cancel-abort-btn"
              [disabled]="cancelling()"
              (click)="closeCancelConfirm()"
            >
              Keep booking
            </button>
            <button
              type="button"
              class="btn btn-danger"
              data-testid="cancel-confirm-btn"
              [attr.aria-busy]="cancelling() ? true : null"
              [disabled]="cancelling()"
              (click)="confirmCancellation()"
            >
              {{ cancelling() ? 'Cancelling' : 'Cancel booking' }}
            </button>
          </div>
        </dialog>
      }
    </div>
  `,
})
export class ParcelDetailsPage implements OnInit {
  readonly id = input<string>();

  private readonly route = inject(ActivatedRoute);
  private readonly parcelApi = inject(ParcelApi);
  private readonly receiptApi = inject(ReceiptApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cancelDialog = viewChild<ElementRef<HTMLDialogElement>>('cancelDialog');
  private receiptSub?: Subscription;

  protected readonly stages = PROGRESS_STAGES;
  protected readonly parcelId = signal<string>('');
  readonly parcel = signal<CustomerParcelDetail | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly isUnauthorized = signal(false);
  protected readonly isNotFound = signal(false);
  protected readonly copied = signal(false);

  readonly downloadingReceipt = signal(false);
  readonly receiptError = signal<string | null>(null);

  readonly showCancelConfirm = signal(false);
  readonly cancelReason = signal('');
  readonly cancelling = signal(false);
  readonly cancelSuccess = signal<string | null>(null);
  readonly cancelError = signal<string | null>(null);

  readonly canCancel = computed(() => {
    const p = this.parcel();
    return !!p && CANCELLABLE.includes(p.status);
  });

  /** Newest event first. */
  protected readonly history = computed<ParcelStatusHistoryDto[]>(() =>
    [...(this.parcel()?.history ?? [])].sort((a, b) => b.sequenceNumber - a.sequenceNumber),
  );

  protected readonly progress = computed(() => {
    const status = this.parcel()?.status;
    const index = progressIndex(status);
    return index === null ? null : { index, done: status === 'DELIVERED' };
  });

  protected readonly label = statusLabel;
  protected readonly badge = statusBadgeClass;
  protected readonly dateTime = formatDateTime;
  protected readonly money = formatMoney;
  protected readonly weight = formatWeight;
  protected readonly size = sizeLabel;
  protected readonly service = deliveryTypeLabel;
  protected readonly phone = formatPhone;
  protected readonly actor = actorLabel;
  protected readonly short = shortRef;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.receiptSub?.unsubscribe();
    });
  }

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const pid = params.get('id') || this.id();
      if (pid) {
        this.parcelId.set(pid);
        this.loadParcel(pid);
      }
    });
  }

  protected loadParcel(id: string): void {
    if (!id) return;

    this.receiptSub?.unsubscribe();
    this.receiptSub = undefined;
    this.downloadingReceipt.set(false);
    this.receiptError.set(null);

    this.loading.set(true);
    this.error.set(null);
    this.isUnauthorized.set(false);
    this.isNotFound.set(false);

    this.parcelApi
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.parcel.set(data);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (err instanceof HttpErrorResponse) {
            if (err.status === 401 || err.status === 403) {
              this.isUnauthorized.set(true);
              return;
            }
            if (err.status === 404 || err.status === 400) {
              this.isNotFound.set(true);
              return;
            }
          }
          this.error.set(friendlyError(err, 'Check your connection and try again.'));
        },
      });
  }

  openCancelConfirm(): void {
    this.cancelReason.set('');
    this.cancelError.set(null);
    this.cancelSuccess.set(null);
    this.showCancelConfirm.set(true);
    const dialog = this.cancelDialog()?.nativeElement;
    if (dialog && !dialog.open && typeof dialog.showModal === 'function') {
      dialog.showModal();
    }
  }

  closeCancelConfirm(): void {
    if (this.cancelling()) return;
    this.showCancelConfirm.set(false);
    this.cancelReason.set('');
    this.closeDialog();
  }

  /** Escape closes the native dialog: keep the signal in step. */
  protected onDialogClosed(): void {
    this.showCancelConfirm.set(false);
  }

  /** While the request runs, Escape must not close the dialog. */
  protected onDialogCancel(event: Event): void {
    if (this.cancelling()) event.preventDefault();
  }

  confirmCancellation(): void {
    const currentParcel = this.parcel();
    if (!currentParcel || !this.canCancel() || this.cancelling()) return;

    this.cancelling.set(true);
    this.cancelError.set(null);
    this.cancelSuccess.set(null);

    this.parcelApi
      .cancel(currentParcel.id, this.cancelReason())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.cancelling.set(false);
          this.showCancelConfirm.set(false);
          this.closeDialog();
          this.parcel.set(updated);
          this.cancelSuccess.set(`${updated.trackingNumber} has been cancelled. The rider will not collect it.`);
        },
        error: (err: unknown) => {
          this.cancelling.set(false);
          this.showCancelConfirm.set(false);
          this.closeDialog();
          if (err instanceof HttpErrorResponse) {
            if (err.status === 409) {
              this.cancelError.set(
                friendlyError(err, 'This booking can no longer be cancelled. The rider may already have picked it up.'),
              );
              this.loadParcel(currentParcel.id);
              return;
            }
            if (err.status === 403) {
              this.cancelError.set('Only the account that booked this delivery can cancel it.');
              return;
            }
          }
          this.cancelError.set(friendlyError(err, 'We could not cancel the booking. Check your connection and try again.'));
        },
      });
  }

  protected copyId(id: string): void {
    const done = () => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(id).then(done, () => undefined);
    }
  }

  downloadReceipt(): void {
    const currentParcel = this.parcel();
    if (!currentParcel || currentParcel.status !== 'DELIVERED') {
      return;
    }

    if (this.downloadingReceipt()) {
      return;
    }

    this.downloadingReceipt.set(true);
    this.receiptError.set(null);

    this.receiptSub?.unsubscribe();
    this.receiptSub = this.receiptApi
      .getByParcel(currentParcel.id)
      .pipe(
        switchMap((metadata: ReceiptMetadata) =>
          this.receiptApi.download(metadata.id).pipe(map((blob: Blob) => ({ blob, metadata }))),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ blob, metadata }) => {
          this.downloadingReceipt.set(false);
          this.triggerBlobDownload(blob, metadata.receiptNo);
        },
        error: (err: unknown) => {
          this.downloadingReceipt.set(false);
          this.handleReceiptError(err);
        },
      });
  }

  triggerBlobDownload(blob: Blob, receiptNo?: string): void {
    const rawNo = receiptNo?.trim() || 'delivered';
    const safeNo = rawNo.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `receipt-${safeNo}.pdf`;

    if (
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      window.URL &&
      typeof window.URL.createObjectURL === 'function'
    ) {
      const objectUrl = window.URL.createObjectURL(blob);
      let link: HTMLAnchorElement | null = null;
      try {
        link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
      } finally {
        if (link && link.parentNode) {
          link.parentNode.removeChild(link);
        }
        setTimeout(() => {
          if (typeof window !== 'undefined' && window.URL && typeof window.URL.revokeObjectURL === 'function') {
            window.URL.revokeObjectURL(objectUrl);
          }
        }, 1000);
      }
    }
  }

  protected handleReceiptError(err: unknown): void {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401 || err.status === 403) {
        this.receiptError.set('Your session has ended. Sign in again to download the receipt.');
        return;
      }
      if (err.status === 404) {
        this.receiptError.set(
          'The receipt is not ready yet. It is made shortly after delivery, so try again in a few minutes.',
        );
        return;
      }
      if (err.status === 0) {
        this.receiptError.set('We could not reach SwiftDrop. Check your connection and try again.');
        return;
      }
    }
    this.receiptError.set(friendlyError(err, 'We could not download the receipt. Try again in a moment.'));
  }

  private closeDialog(): void {
    const dialog = this.cancelDialog()?.nativeElement;
    if (dialog?.open) dialog.close();
  }
}
