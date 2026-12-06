import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { OAuthCallbackPage } from './oauth-callback.page';

describe('OAuthCallbackPage', () => {
  function open(hydrate: Observable<boolean>, merchant = true) {
    TestBed.configureTestingModule({
      imports: [OAuthCallbackPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { hydrateFromCookie: () => hydrate, isMerchant: signal(merchant) },
        },
      ],
    });
    const router = TestBed.inject(Router);
    const navigateByUrl = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);
    const fixture = TestBed.createComponent(OAuthCallbackPage);
    fixture.detectChanges();
    return { navigate, navigateByUrl, element: fixture.nativeElement as HTMLElement };
  }

  it('shows a spinner with "Signing you in" in a status region while it works', () => {
    const { element, navigate, navigateByUrl } = open(new Observable<boolean>());
    const status = element.querySelector('[role="status"]') as HTMLElement;

    expect(status.textContent?.trim()).toBe('Signing you in');
    expect(status.querySelector('.spinner')?.getAttribute('aria-hidden')).toBe('true');
    expect(element.querySelectorAll('h1').length).toBe(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('takes a merchant to the dashboard, whose guards pick onboarding or status when needed', () => {
    const { navigateByUrl } = open(of(true));
    expect(navigateByUrl).toHaveBeenCalledWith('/dashboard', { replaceUrl: true });
  });

  it('takes every other role to its home page', () => {
    const { navigateByUrl } = open(of(true), false);
    expect(navigateByUrl).toHaveBeenCalledWith('/welcome', { replaceUrl: true });
  });

  it('goes back to sign in with a message when no session could be restored', () => {
    const { navigate, navigateByUrl } = open(of(false));
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { error: 'google_failed' },
      replaceUrl: true,
    });
  });
});
