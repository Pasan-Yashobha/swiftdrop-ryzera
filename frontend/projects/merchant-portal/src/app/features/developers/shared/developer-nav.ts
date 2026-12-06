import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Icon } from '../../../shared/ui/icon/icon';

export interface DeveloperLink {
  path: string;
  label: string;
  icon: string;
}

/** The three developer pages, in the order a new integration needs them. */
export const DEVELOPER_LINKS: readonly DeveloperLink[] = [
  { path: '/developers/keys', label: 'API keys', icon: 'key-round' },
  { path: '/developers/webhooks', label: 'Webhooks', icon: 'webhook' },
  { path: '/developers/docs', label: 'Documentation', icon: 'file-text' },
];

/**
 * Sub-navigation shared by the developer pages, built on the shared `.tabs` underline. The current page carries
 * `aria-current="page"`, so the marker is never colour alone for assistive technology.
 */
@Component({
  selector: 'app-developer-nav',
  imports: [RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="tabs dev-nav" aria-label="Developer tools">
      @for (link of links; track link.path) {
        <a
          class="tabs__tab dev-nav__link"
          [routerLink]="link.path"
          routerLinkActive="is-current"
          ariaCurrentWhenActive="page"
        >
          <app-icon [name]="link.icon" />
          {{ link.label }}
        </a>
      }
    </nav>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .dev-nav {
      gap: var(--space-6);
    }
    .dev-nav__link {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2.75rem;
      text-decoration: none;
    }
    .dev-nav__link:hover {
      text-decoration: none;
    }
    .dev-nav__link[aria-current='page'] {
      border-bottom-color: var(--sd-red);
      color: var(--sd-ink);
    }
    /* Phones: the three labels fit side by side without the icons. */
    @media (max-width: 35.99rem) {
      .dev-nav {
        gap: var(--space-5);
      }
      .dev-nav__link app-icon {
        display: none;
      }
    }
  `,
})
export class DeveloperNav {
  protected readonly links = DEVELOPER_LINKS;
}
