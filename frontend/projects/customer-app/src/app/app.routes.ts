import { Routes } from '@angular/router';
import { customerAuthGuard, guestGuard } from './core/guards/auth.guard';

/**
 * `data.flush` marks pages that open with a photo (hero, banner or the sign-in photo) and sit right under the
 * floating header; every other page leaves room for it.
 */
export const routes: Routes = [
  {
    // Guests see the landing page; a signed-in customer is sent to the overview (guestGuard).
    path: '',
    pathMatch: 'full',
    title: 'SwiftDrop | Parcel delivery across Sri Lanka',
    canActivate: [guestGuard],
    data: { flush: true },
    loadComponent: () => import('./features/landing/landing.page').then((m) => m.LandingPage),
  },
  {
    path: 'login',
    title: 'Sign in | SwiftDrop',
    canActivate: [guestGuard],
    data: { flush: true },
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'signup',
    title: 'Create an account | SwiftDrop',
    canActivate: [guestGuard],
    data: { flush: true },
    loadComponent: () => import('./features/auth/signup.page').then((m) => m.SignupPage),
  },
  {
    // The server sends the browser here after a Google sign-in; the page restores the session and moves on.
    path: 'auth/callback',
    title: 'Signing in | SwiftDrop',
    loadComponent: () =>
      import('./features/auth/oauth-callback.page').then((m) => m.OAuthCallbackPage),
  },
  {
    path: 'dashboard',
    title: 'Overview | SwiftDrop',
    canActivate: [customerAuthGuard],
    loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
  },
  {
    path: 'book',
    title: 'Book a delivery | SwiftDrop',
    canActivate: [customerAuthGuard],
    loadComponent: () =>
      import('./features/booking/book-delivery.page').then((m) => m.BookDeliveryPage),
  },
  {
    path: 'history',
    title: 'My deliveries | SwiftDrop',
    canActivate: [customerAuthGuard],
    loadComponent: () =>
      import('./features/history/delivery-history.page').then((m) => m.DeliveryHistoryPage),
  },
  {
    path: 'track',
    title: 'Track a parcel | SwiftDrop',
    data: { flush: true },
    loadComponent: () =>
      import('./features/tracking/track-parcel.page').then((m) => m.TrackParcelPage),
  },
  {
    path: 'parcels/:id',
    title: 'Delivery details | SwiftDrop',
    canActivate: [customerAuthGuard],
    loadComponent: () =>
      import('./features/details/parcel-details.page').then((m) => m.ParcelDetailsPage),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
