import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { routes } from '../../app.routes';
import { OAuthCallbackPage } from './oauth-callback.page';

describe('OAuthCallbackPage', () => {
  function open(state: { authenticated: boolean; initialized: boolean; hydrate?: Observable<boolean> }) {
    const hydrateFromCookie = jasmine.createSpy('hydrateFromCookie').and.returnValue(state.hydrate ?? of(false));
    TestBed.configureTestingModule({
      imports: [OAuthCallbackPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: signal(state.authenticated),
            initialized: signal(state.initialized),
            hydrateFromCookie,
          },
        },
      ],
    });
    const router = TestBed.inject(Router);
    const navigateByUrl = spyOn(router, 'navigateByUrl').and.returnValue(Promise.resolve(true));
    const navigate = spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));
    const fixture = TestBed.createComponent(OAuthCallbackPage);
    fixture.detectChanges();
    return { fixture, navigate, navigateByUrl, hydrateFromCookie, element: fixture.nativeElement as HTMLElement };
  }

  it('shows a spinner with "Signing you in" in a status region', () => {
    const { element } = open({ authenticated: false, initialized: false, hydrate: new Observable<boolean>() });
    const status = element.querySelector('[role="status"]') as HTMLElement;
    expect(status.textContent?.trim()).toBe('Signing you in');
    expect(status.querySelector('.spinner')?.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelectorAll('h1').length).toBe(1);
  });

  it('goes to the overview when start-up already restored the session', () => {
    const { navigateByUrl, hydrateFromCookie } = open({ authenticated: true, initialized: true });
    expect(navigateByUrl).toHaveBeenCalledWith('/dashboard', { replaceUrl: true });
    expect(hydrateFromCookie).not.toHaveBeenCalled();
  });

  it('restores the session itself when start-up has not run yet', () => {
    const { navigateByUrl, hydrateFromCookie } = open({ authenticated: false, initialized: false, hydrate: of(true) });
    expect(hydrateFromCookie).toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/dashboard', { replaceUrl: true });
  });

  it('sends the person back to sign in with a message when there is no session', () => {
    const { navigate, hydrateFromCookie } = open({ authenticated: false, initialized: true });
    expect(hydrateFromCookie).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { error: 'google_failed' },
      replaceUrl: true,
    });
  });

  it('also when restoring the session fails', () => {
    const { navigate } = open({ authenticated: false, initialized: false, hydrate: of(false) });
    expect(navigate).toHaveBeenCalledWith(['/login'], jasmine.objectContaining({ queryParams: { error: 'google_failed' } }));
  });
});

describe('customer app routes', () => {
  it('opens the Google landing page at /auth/callback without a guard', async () => {
    const route = routes.find((r) => r.path === 'auth/callback');
    expect(route).toBeDefined();
    expect(route?.canActivate).toBeUndefined();
    expect(await route?.loadComponent?.()).toBe(OAuthCallbackPage);
  });
});
