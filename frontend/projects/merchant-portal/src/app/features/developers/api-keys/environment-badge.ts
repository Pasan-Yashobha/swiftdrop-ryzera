import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CredentialEnvironment } from '../../../core/models/credential.model';
import { Icon } from '../../../shared/ui/icon/icon';

interface EnvironmentPresentation {
  label: string;
  icon: string;
}

const PRESENTATIONS: Readonly<Record<CredentialEnvironment, EnvironmentPresentation>> = {
  LIVE: { label: 'Live', icon: 'truck' },
  TEST: { label: 'Test', icon: 'code' },
};

/** The environment in words, for example "Test" or "Live", never the raw enum value. */
export function environmentLabel(environment: CredentialEnvironment): string {
  return PRESENTATIONS[environment].label;
}

/**
 * Live / Test marker for a credential. The word and an icon are always shown, so colour is never the only signal:
 * live is ink (real deliveries), test is a quiet outline.
 */
@Component({
  selector: 'app-environment-badge',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="env" [class.env--live]="environment() === 'LIVE'"
    ><app-icon [name]="presentation().icon" /><span class="env__label">{{
      presentation().label
    }}</span></span
  >`,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    .env {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.15rem 0.55rem;
      border: 1px solid var(--sd-line-strong);
      background: var(--sd-white);
      color: var(--sd-ink);
      font-size: var(--text-sm);
      font-weight: 500;
      line-height: 1.4;
      white-space: nowrap;
    }
    .env--live {
      border-color: var(--sd-ink);
      background: var(--sd-ink);
      color: var(--sd-white);
    }
  `,
})
export class EnvironmentBadge {
  readonly environment = input.required<CredentialEnvironment>();
  protected readonly presentation = computed(() => PRESENTATIONS[this.environment()]);
}
