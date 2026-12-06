import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { MerchantStore } from '../core/merchant/merchant.store';
import { firstName, initials, roleLabel } from '../shared/util/present';
import { StatusBadge } from '../shared/ui/status-badge/status-badge';
import { BrandMark } from './brand-mark';
import { homePathFor, navLinksFor } from './nav-links';

/**
 * The floating site header: white logo tile and red bar with the role-aware navigation, which collapses behind a
 * menu button below 64rem, plus the account menu (name, role in words, merchant application status, sign out).
 * Both panels close on navigation, on Escape and on a click elsewhere.
 */
@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive, StatusBadge, BrandMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app-header.html',
  styleUrl: './app-header.css',
  host: {
    '(document:keydown.escape)': 'closeAll(true)',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class AppHeader {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(MerchantStore);

  protected readonly menuOpen = signal(false);
  protected readonly accountOpen = signal(false);

  protected readonly links = computed(() =>
    navLinksFor(this.auth.isAuthenticated() ? this.auth.role() : null, this.store.status()),
  );
  protected readonly homePath = computed(() =>
    homePathFor(this.auth.isAuthenticated() ? this.auth.role() : null, this.store.status()),
  );
  protected readonly roleText = computed(() => roleLabel(this.auth.role()));
  protected readonly firstName = computed(() => firstName(this.auth.user()?.fullName));
  protected readonly initials = computed(() => initials(this.auth.user()?.fullName) || '?');
  protected readonly isMerchant = computed(() => this.auth.role() === 'MERCHANT');
  protected readonly hasBusiness = computed(() => this.isMerchant() && this.store.status() !== null);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.closeAll(false));
  }

  protected toggleMenu(): void {
    this.accountOpen.set(false);
    this.menuOpen.update((open) => !open);
  }

  protected toggleAccount(): void {
    this.menuOpen.set(false);
    this.accountOpen.update((open) => !open);
  }

  protected closeAll(restoreFocus: boolean): void {
    const wasOpen = this.menuOpen() || this.accountOpen();
    const toggle = this.accountOpen() ? '.menu__trigger' : '.site-header__toggle';
    this.menuOpen.set(false);
    this.accountOpen.set(false);
    if (restoreFocus && wasOpen) {
      this.host.nativeElement.querySelector<HTMLElement>(toggle)?.focus();
    }
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.closeAll(false);
    }
  }

  protected logout(): void {
    this.closeAll(false);
    this.auth.logout();
  }
}
