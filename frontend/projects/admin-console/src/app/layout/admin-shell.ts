import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { distinctUntilChanged, filter, map, skip } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { Icon } from '../shared/ui/icon/icon';
import { initials } from '../shared/util/format';
import { roleLabel } from '../shared/util/labels';
import { ADMIN_NAV } from './admin-nav';

/** The sidebar is always visible from this width; below it, it is a drawer. Matches the shared `.app-shell`. */
const DESKTOP_QUERY = '(min-width: 64rem)';

/**
 * Signed-in layout: the ink sidebar with the grouped navigation (ADMIN_NAV, filtered by role) and the signed-in
 * person, a top bar with the menu button below 64rem, and the routed page.
 */
@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-shell.html',
  styleUrl: './admin-shell.css',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class AdminShell {
  protected readonly auth = inject(AuthService);
  protected readonly sections = computed(() => {
    const role = this.auth.role();
    return ADMIN_NAV.map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (!item.roles || item.roles.length === 0) {
          return role === 'ADMIN';
        }
        return role ? item.roles.includes(role as 'ADMIN' | 'DISPATCHER') : false;
      }),
    })).filter((section) => section.items.length > 0);
  });
  protected readonly userInitials = computed(() => initials(this.auth.user()?.fullName));
  protected readonly userRole = computed(() => roleLabel(this.auth.role()));

  /** Below 64rem only: whether the navigation drawer is open. */
  protected readonly navOpen = signal(false);
  /** True from 64rem, where the sidebar is always shown. */
  protected readonly isDesktop = signal(true);
  /** The drawer is closed and off screen, so its links must not take focus. */
  protected readonly sidebarHidden = computed(() => !this.isDesktop() && !this.navOpen());
  /** The drawer covers the page, so the page must not take focus. */
  protected readonly pageCovered = computed(() => !this.isDesktop() && this.navOpen());

  private readonly main = viewChild<ElementRef<HTMLElement>>('main');
  private readonly sidebar = viewChild<ElementRef<HTMLElement>>('sidebar');
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  private readonly router = inject(Router);

  constructor() {
    // After each page change, close the drawer and move focus to the page so keyboard and screen reader users
    // start at the top. Query string changes (filters, tabs) keep focus where it is.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        map((event) => event.urlAfterRedirects.split(/[?#]/)[0]),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.navOpen.set(false);
        this.focusMain();
      });

    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof window.matchMedia !== 'function') {
        return;
      }
      const query = window.matchMedia(DESKTOP_QUERY);
      const update = () => {
        this.isDesktop.set(query.matches);
        if (query.matches) {
          this.navOpen.set(false);
        }
      };
      update();
      query.addEventListener('change', update);
      destroyRef.onDestroy(() => query.removeEventListener('change', update));
    });
  }

  protected toggleNav(): void {
    if (this.navOpen()) {
      this.closeNav();
      return;
    }
    this.navOpen.set(true);
    // Wait for the drawer to lose `inert`, then put focus on the first link.
    setTimeout(() => this.sidebar()?.nativeElement.querySelector<HTMLElement>('a[href]')?.focus());
  }

  /** Closes the drawer and gives focus back to the menu button. */
  protected closeNav(): void {
    if (!this.navOpen()) {
      return;
    }
    this.navOpen.set(false);
    setTimeout(() => this.menuButton()?.nativeElement.focus());
  }

  protected onEscape(): void {
    // A modal dialog handles its own Escape.
    if (document.querySelector('dialog[open]')) {
      return;
    }
    this.closeNav();
  }

  protected signOut(): void {
    this.auth.logout();
  }

  /** The skip link cannot be a plain #fragment link: with <base href="/"> it would reload the root route. */
  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.focusMain();
  }

  private focusMain(): void {
    this.main()?.nativeElement.focus({ preventScroll: true });
  }
}
