import { Routes } from '@angular/router';
import { authGuard, guestGuard, userAuthGuard } from './core/guards/auth.guard';
import {
  merchantStatusGuard,
  onboardingGuard,
  registeredMerchantGuard,
  statusPageGuard,
} from './core/guards/merchant-status.guard';
import { roleGuard } from './core/guards/role.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

  // Public pages (signed-in merchants are sent on to the dashboard; non-merchants to /welcome).
  {
    path: 'login',
    title: 'Sign in',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'signup',
    title: 'Create account',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/signup.page').then((m) => m.SignupPage),
  },
  {
    path: 'forgot-password',
    title: 'Forgot password',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/forgot-password.page').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'reset-password',
    title: 'Reset password',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/reset-password.page').then((m) => m.ResetPasswordPage),
  },

  // Identity sends the browser here after a Google sign-in; the page restores the session and moves on.
  {
    path: 'auth/callback',
    title: 'Signing in',
    loadComponent: () =>
      import('./features/auth/oauth-callback.page').then((m) => m.OAuthCallbackPage),
  },

  // Home for the roles that have no merchant account (customer, courier, administrator, dispatcher).
  {
    path: 'welcome',
    title: 'Home',
    canActivate: [userAuthGuard],
    loadComponent: () => import('./features/welcome/welcome.page').then((m) => m.WelcomePage),
  },

  // Dispatch console for administrators and dispatchers.
  {
    path: 'admin/dispatch',
    title: 'Dispatch',
    canActivate: [roleGuard('ADMIN', 'DISPATCHER')],
    loadComponent: () =>
      import('./features/dispatch/dispatch-console.page').then((m) => m.DispatchConsolePage),
  },
  {
    path: 'dispatch',
    redirectTo: 'admin/dispatch',
    pathMatch: 'full',
  },

  // Fee estimate, receipts and invoices. Pricing and document administration live in the admin console.
  {
    path: 'estimate',
    title: 'Fee estimate',
    canActivate: [roleGuard('CUSTOMER', 'MERCHANT')],
    loadComponent: () => import('./features/pricing/estimate.page').then((m) => m.EstimatePage),
  },
  {
    path: 'receipts',
    title: 'Receipts',
    canActivate: [roleGuard('CUSTOMER')],
    loadComponent: () => import('./features/documents/receipts.page').then((m) => m.ReceiptsPage),
  },
  {
    path: 'invoices',
    title: 'Invoices',
    canActivate: [roleGuard('MERCHANT')],
    loadComponent: () => import('./features/documents/invoices.page').then((m) => m.InvoicesPage),
  },

  // Public parcel tracking: anyone with a tracking number, no sign-in needed.
  {
    path: 'track',
    title: 'Track a parcel',
    loadComponent: () => import('./features/tracking/track.page').then((m) => m.TrackPage),
  },
  {
    path: 'track/:trackingNo',
    title: 'Track a parcel',
    loadComponent: () => import('./features/tracking/track.page').then((m) => m.TrackPage),
  },

  // Route board for couriers on duty, built for phones.
  {
    path: 'courier',
    title: 'Route board',
    canActivate: [roleGuard('COURIER', 'ADMIN')],
    loadComponent: () =>
      import('./features/courier/courier-pwa.page').then((m) => m.CourierPwaPage),
  },
  {
    path: 'courier-pwa',
    redirectTo: 'courier',
    pathMatch: 'full',
  },

  // Everything below needs a signed-in merchant user. authGuard runs before any child guard.
  {
    path: '',
    canActivate: [authGuard],
    children: [
      {
        path: 'onboarding',
        title: 'Register your business',
        canActivate: [onboardingGuard],
        loadComponent: () =>
          import('./features/onboarding/onboarding.page').then((m) => m.OnboardingPage),
      },
      {
        path: 'status',
        title: 'Application status',
        canActivate: [statusPageGuard],
        loadComponent: () => import('./features/status/status.page').then((m) => m.StatusPage),
      },
      {
        path: 'profile',
        title: 'Profile',
        canActivate: [registeredMerchantGuard],
        loadComponent: () => import('./features/profile/profile.page').then((m) => m.ProfilePage),
      },

      // Only an APPROVED merchant gets past merchantStatusGuard.
      {
        path: '',
        canActivate: [merchantStatusGuard],
        children: [
          {
            path: 'dashboard',
            loadChildren: () =>
              import('./features/dashboard/dashboard.routes').then((m) => m.DASHBOARD_ROUTES),
          },
          {
            path: 'orders',
            loadChildren: () =>
              import('./features/orders/orders.routes').then((m) => m.ORDERS_ROUTES),
          },
          {
            path: 'developers',
            loadChildren: () =>
              import('./features/developers/developers.routes').then((m) => m.DEVELOPERS_ROUTES),
          },
        ],
      },
    ],
  },

  {
    path: '**',
    title: 'Page not found',
    loadComponent: () => import('./features/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
