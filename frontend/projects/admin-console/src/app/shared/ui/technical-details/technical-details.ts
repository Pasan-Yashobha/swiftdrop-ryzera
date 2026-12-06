import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { shortRef } from '../../util/format';

export interface TechnicalItem {
  label: string;
  value: string | null | undefined;
}

/** Values up to this length are short enough to read in full (a sequence number, a code). */
const SHORT_ENOUGH = 12;

/**
 * Support-only references (record ids, event ids, hashes) inside a closed `Technical details` disclosure. Long values
 * are shortened to their first 8 characters; the copy button copies the whole value. Items without a value are left
 * out, and nothing renders when no item has one.
 */
@Component({
  selector: 'app-technical-details',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rows().length > 0) {
      <details class="tech">
        <summary class="tech__summary">
          <svg class="icon tech__chevron" aria-hidden="true"><use href="img/icons.svg#chevron-right" /></svg>
          {{ summary() }}
        </summary>
        <p class="tech__intro">{{ intro() }}</p>
        <dl class="tech__list">
          @for (row of rows(); track row.label) {
            <div class="tech__row">
              <dt>{{ row.label }}</dt>
              <dd>
                <span class="ref" [attr.title]="row.short !== row.value ? 'Shortened, copy for the full value' : null">{{
                  row.short
                }}</span>
                <button
                  type="button"
                  class="icon-btn tech__copy"
                  [attr.aria-label]="'Copy ' + row.label.toLowerCase()"
                  (click)="copy(row.label, row.value)"
                >
                  <svg class="icon" aria-hidden="true">
                    @if (copied() === row.label) {
                      <use href="img/icons.svg#check" />
                    } @else {
                      <use href="img/icons.svg#copy" />
                    }
                  </svg>
                </button>
              </dd>
            </div>
          }
        </dl>
        <p class="visually-hidden" aria-live="polite">{{ announcement() }}</p>
      </details>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .tech {
      border-top: 1px solid var(--color-border);
    }

    .tech__summary {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2.75rem;
      color: var(--color-text-muted);
      font-size: var(--text-sm);
      font-weight: 500;
      list-style: none;
      cursor: pointer;
    }

    .tech__summary::-webkit-details-marker {
      display: none;
    }

    .tech__summary:hover {
      color: var(--sd-ink);
    }

    .tech__chevron {
      transition: transform var(--dur-1) var(--ease);
    }

    .tech[open] .tech__chevron {
      transform: rotate(90deg);
    }

    .tech__intro {
      margin-bottom: var(--space-3);
      color: var(--color-text-muted);
      font-size: var(--text-sm);
    }

    .tech__list {
      display: grid;
      margin: 0;
    }

    .tech__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-1) var(--space-4);
      padding-block: var(--space-1);
      border-top: 1px solid var(--color-border);
    }

    .tech__row dt {
      color: var(--color-text-muted);
      font-size: var(--text-sm);
    }

    .tech__row dd {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
    }

    .tech__copy {
      width: 2.75rem;
      height: 2.75rem;
    }
  `,
})
export class TechnicalDetails {
  readonly items = input.required<readonly TechnicalItem[]>();
  readonly summary = input('Technical details');
  readonly intro = input('For support. Copy a reference when you report a problem.');

  protected readonly copied = signal<string | null>(null);
  protected readonly announcement = signal('');

  protected readonly rows = computed(() =>
    this.items()
      .filter((item): item is TechnicalItem & { value: string } => !!item.value)
      .map((item) => ({
        label: item.label,
        value: item.value,
        short: item.value.length > SHORT_ENOUGH ? shortRef(item.value) : item.value,
      })),
  );

  protected copy(label: string, value: string): void {
    const done = () => {
      this.copied.set(label);
      this.announcement.set(`${label} copied.`);
    };
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clipboard) {
      this.announcement.set('Copying is not available in this browser.');
      return;
    }
    clipboard.writeText(value).then(done, () =>
      this.announcement.set('Copying is not available in this browser.'),
    );
  }
}
