import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { MerchantStore } from '../../core/merchant/merchant.store';
import { UserRole } from '../../core/models/auth.model';
import { openTrackingPage } from '../../core/tracking/quick-track';
import { StatusBadge } from '../../shared/ui/status-badge/status-badge';
import { firstName, roleLabel } from '../../shared/util/present';

interface Banner {
  photo: string;
  width: number;
  height: number;
  line: string;
}

const BANNERS: Readonly<Record<UserRole, Banner>> = {
  CUSTOMER: {
    photo: 'img/photos/courier-doorstep.webp',
    width: 1600,
    height: 1067,
    line: 'Follow a parcel, check a price before you book, or find the receipt for a delivery.',
  },
  MERCHANT: {
    photo: 'img/photos/packing-order.webp',
    width: 1600,
    height: 1068,
    line: 'Your orders, invoices and developer tools are all in the menu above.',
  },
  COURIER: {
    photo: 'img/photos/hero-rider.webp',
    width: 1920,
    height: 1369,
    line: 'Your route board lists the parcels assigned to you today, stop by stop.',
  },
  DISPATCHER: {
    photo: 'img/photos/van-road.webp',
    width: 1600,
    height: 1067,
    line: 'The dispatch console shows parcels waiting for a courier and the riders on duty.',
  },
  ADMIN: {
    photo: 'img/photos/van-road.webp',
    width: 1600,
    height: 1067,
    line: 'The dispatch console shows parcels waiting for a courier and the riders on duty.',
  },
};

/** "Good morning" before noon, "Good afternoon" until 6 pm, "Good evening" after, in Sri Lanka time. */
export function greetingFor(now: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Colombo' }).format(now),
  );
  if (hour < 12) {
    return 'Good morning';
  }
  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

/**
 * Home page after sign-in for every role: a greeting by first name over a photograph, then the two or three things
 * this person does next, each with a real destination. Nothing on it is made up.
 */
@Component({
  selector: 'app-welcome-page',
  imports: [RouterLink, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './welcome.page.html',
  styleUrl: './welcome.page.css',
})
export class WelcomePage {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(MerchantStore);
  private readonly router = inject(Router);

  protected readonly role = computed<UserRole>(() => this.auth.role() ?? 'CUSTOMER');
  protected readonly roleText = computed(() => roleLabel(this.role()));
  protected readonly name = computed(() => firstName(this.auth.user()?.fullName));
  protected readonly greeting = computed(() => {
    const name = this.name();
    return name ? `${greetingFor()}, ${name}.` : `${greetingFor()}.`;
  });
  protected readonly banner = computed(() => BANNERS[this.role()]);

  constructor() {
    if (this.auth.role() === 'MERCHANT') {
      // Merchants reach this page only by typing its address; their card depends on the business application.
      this.store.ensureLoaded().subscribe({ error: () => undefined });
    }
  }

  /** Message under the tracking field when the value cannot be a tracking number. */
  protected readonly trackError = signal<string | null>(null);

  protected track(event: Event, value: string): void {
    event.preventDefault();
    this.trackError.set(openTrackingPage(this.router, value));
  }

  protected signOut(): void {
    this.auth.logout();
  }
}
