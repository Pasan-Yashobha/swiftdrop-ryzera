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
import { initials } from '../core/util/format';

/**
 * The floating site header: white logo tile, red bar with the main links, the primary action and, once signed in,
 * the account menu. Below 64rem the links collapse into a menu that closes on Escape and on navigation.
 */
@Component({
  selector: 'app-customer-header',
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-header.html',
  styleUrl: './customer-header.css',
  host: {
    '(document:keydown.escape)': 'closeAll()',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class CustomerHeader {
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly menuOpen = signal(false);
  protected readonly accountOpen = signal(false);

  readonly isAuthenticated = this.auth.isAuthenticated;
  readonly user = this.auth.user;
  protected readonly userInitials = computed(() => initials(this.user()?.fullName));

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.closeAll());
  }

  protected toggleMenu(): void {
    this.accountOpen.set(false);
    this.menuOpen.update((open) => !open);
  }

  protected toggleAccount(): void {
    this.menuOpen.set(false);
    this.accountOpen.update((open) => !open);
  }

  protected closeAll(): void {
    this.menuOpen.set(false);
    this.accountOpen.set(false);
  }

  protected onDocumentClick(event: Event): void {
    const target = event.target as Node | null;
    if (target && !this.host.nativeElement.contains(target)) {
      this.closeAll();
    }
  }

  protected onSignOut(): void {
    this.closeAll();
    this.auth.logout();
  }
}
