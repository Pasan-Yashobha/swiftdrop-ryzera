import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { AdminMerchant } from '../../core/models/merchant.model';
import { StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { TechnicalDetails } from '../../shared/ui/technical-details/technical-details';
import { formatDateTime, formatPhone } from '../../shared/util/format';

export type MerchantDecision = 'approve' | 'reject' | 'suspend' | 'reinstate';

export interface MerchantDecisionRequest {
  merchant: AdminMerchant;
  decision: MerchantDecision;
}

/**
 * Everything a merchant told us when applying, its current status and the last decision, with the decisions its
 * status allows. The page owns the decisions (it confirms first); this dialog only asks for them.
 */
@Component({
  selector: 'app-merchant-detail-dialog',
  imports: [StatusBadge, TechnicalDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../shared/ui/dialog.css'],
  styles: `
    .merchant-facts {
      row-gap: var(--space-1);
    }

    .merchant-facts dd {
      margin-bottom: var(--space-3);
    }

    .decision {
      padding: var(--space-4);
      border-left: 3px solid var(--color-border-strong);
      background: var(--sd-paper);
    }

    .decision p + p {
      margin-top: var(--space-1);
    }
  `,
  template: `
    <dialog
      #dialog
      class="dialog dialog--wide dialog--sections"
      aria-labelledby="merchant-dialog-title"
      (close)="onClosed()"
    >
      @if (merchant(); as m) {
        <div class="dialog__head">
          <div class="dialog__title-block">
            <h2 id="merchant-dialog-title">{{ m.businessName }}</h2>
            <div><app-status-badge [status]="m.status" /></div>
          </div>
          <button type="button" class="icon-btn dialog__close" (click)="close()">
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#x" /></svg>
            <span class="visually-hidden">Close</span>
          </button>
        </div>

        <div class="dialog__body">
          @if (m.decisionReason) {
            <div class="decision">
              <p><strong>{{ m.status === 'SUSPENDED' ? 'Why it was suspended' : 'Why it was rejected' }}</strong></p>
              <p>{{ m.decisionReason }}</p>
            </div>
          }

          <section class="dialog__section" aria-labelledby="merchant-business-title">
            <h3 id="merchant-business-title">Business</h3>
            <dl class="details merchant-facts">
              <dt>Registration number</dt>
              <dd>{{ m.businessRegNo || 'Not given' }}</dd>
              <dt>Address</dt>
              <dd>{{ address(m) || 'Not given' }}</dd>
              <dt>Website</dt>
              <dd>{{ m.website || 'Not given' }}</dd>
            </dl>
          </section>

          <section class="dialog__section" aria-labelledby="merchant-contact-title">
            <h3 id="merchant-contact-title">Contact</h3>
            <dl class="details merchant-facts">
              <dt>Email</dt>
              <dd><a [href]="'mailto:' + m.contactEmail">{{ m.contactEmail }}</a></dd>
              <dt>Mobile</dt>
              <dd>{{ m.contactPhone ? phone(m.contactPhone) : 'Not given' }}</dd>
            </dl>
          </section>

          <section class="dialog__section" aria-labelledby="merchant-history-title">
            <h3 id="merchant-history-title">History</h3>
            <dl class="details merchant-facts">
              <dt>Applied</dt>
              <dd>{{ date(m.createdAt) }}</dd>
              @if (m.decidedAt) {
                <dt>Last decision</dt>
                <dd>{{ date(m.decidedAt) }}</dd>
              }
              <dt>Order limit</dt>
              <dd>{{ m.rateLimitPerMinute }} orders a minute through the API</dd>
            </dl>
          </section>

          <app-technical-details
            [items]="[
              { label: 'Merchant reference', value: m.id },
              { label: 'Owner account reference', value: m.ownerUserId },
              { label: 'Decided by account', value: m.decidedBy },
            ]"
          />
        </div>

        <div class="dialog__foot">
          <button type="button" class="btn btn-ghost" (click)="close()">Close</button>
          @switch (m.status) {
            @case ('PENDING') {
              <button type="button" class="btn btn-danger" [disabled]="busy()" (click)="ask(m, 'reject')">Reject</button>
              <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="ask(m, 'approve')">Approve</button>
            }
            @case ('REJECTED') {
              <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="ask(m, 'approve')">Approve</button>
            }
            @case ('APPROVED') {
              <button type="button" class="btn btn-danger" [disabled]="busy()" (click)="ask(m, 'suspend')">Suspend</button>
            }
            @case ('SUSPENDED') {
              <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="ask(m, 'reinstate')">
                Reinstate
              </button>
            }
          }
        </div>
      }
    </dialog>
  `,
})
export class MerchantDetailDialog {
  /** Whether a decision for the open merchant is in flight (owned by the page). */
  readonly busy = input(false);
  readonly decide = output<MerchantDecisionRequest>();

  protected readonly merchant = signal<AdminMerchant | null>(null);
  protected readonly date = formatDateTime;
  protected readonly phone = formatPhone;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private returnFocusTo: HTMLElement | null = null;

  get isOpen(): boolean {
    return this.dialog().nativeElement.open;
  }

  /** The merchant shown, or null while closed. */
  get current(): AdminMerchant | null {
    return this.merchant();
  }

  open(merchant: AdminMerchant, trigger: HTMLElement | null = null): void {
    this.returnFocusTo = trigger;
    this.merchant.set(merchant);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  /** Takes in a merchant the page received after a decision. */
  update(merchant: AdminMerchant): void {
    if (this.merchant()?.id === merchant.id) {
      this.merchant.set(merchant);
    }
  }

  protected address(merchant: AdminMerchant): string {
    return [merchant.addressLine, merchant.city].filter(Boolean).join(', ');
  }

  protected ask(merchant: AdminMerchant, decision: MerchantDecision): void {
    this.decide.emit({ merchant, decision });
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog closes, including Escape. */
  protected onClosed(): void {
    this.merchant.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }
}
