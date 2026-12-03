import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService } from '../../core/auth/auth.service';
import { UserRole } from '../../core/models/auth.model';
import { aSession } from '../../core/testing/test-data';
import { FakeEventSource } from '../../core/testing/fake-event-source';
import { EVENT_SOURCE_FACTORY } from '../../core/tracking/tracking.api';

@Component({ standalone: true, template: 'Navigation destination' })
class NavigationDestination {}

describe('Dispatcher console route authorization', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let router: Router;

  beforeEach(async () => {
    sessionStorage.clear();
    FakeEventSource.reset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          // The real dispatch route and its alias, including their guard and lazy page.
          ...routes.filter((route) => route.path === 'admin/dispatch' || route.path === 'dispatch'),
          { path: 'login', component: NavigationDestination },
          { path: 'welcome', component: NavigationDestination },
          { path: 'dashboard', component: NavigationDestination },
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: EVENT_SOURCE_FACTORY, useValue: FakeEventSource.factory },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // The console loads its board as soon as it opens; these specs only check who gets in.
    http.match(() => true);
    http.verify();
    sessionStorage.clear();
  });

  function signIn(role: UserRole): void {
    TestBed.inject(AuthService).login({ email: 'test@example.invalid', password: 'x' }).subscribe();
    http.expectOne('/api/v1/auth/login').flush(aSession({ user: { ...aSession().user, role } }));
  }

  it('sends anonymous visitors to the login page and never calls the dispatch API', async () => {
    await harness.navigateByUrl('/admin/dispatch');

    expect(router.url).toBe('/login?returnUrl=%2Fadmin%2Fdispatch');
    http.expectNone((request) => request.url.startsWith('/api/v1/dispatch/'));
  });

  for (const path of ['/admin/dispatch', '/dispatch']) {
    for (const role of ['DISPATCHER', 'ADMIN'] as const) {
      it(`opens the console at ${path} for a ${role}, which asks for its live-stream ticket with its token`, async () => {
        signIn(role);

        await harness.navigateByUrl(path);

        expect(router.url).toBe('/admin/dispatch');
        const ticket = http.expectOne('/api/v1/dispatch/stream-ticket');
        expect(ticket.request.method).toBe('POST');
        expect(ticket.request.headers.get('Authorization')).toBe(
          `Bearer ${aSession().accessToken}`,
        );
      });
    }

    for (const role of ['CUSTOMER', 'COURIER', 'MERCHANT'] as const) {
      it(`keeps a ${role} out of ${path} before any dispatch request`, async () => {
        signIn(role);

        await harness.navigateByUrl(path);

        expect(router.url).toBe(role === 'MERCHANT' ? '/dashboard' : '/welcome');
        http.expectNone((request) => request.url.startsWith('/api/v1/dispatch/'));
      });
    }
  }
});
