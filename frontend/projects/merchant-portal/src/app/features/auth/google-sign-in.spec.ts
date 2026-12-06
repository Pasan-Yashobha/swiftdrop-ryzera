import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthProvidersService } from '../../core/auth/auth-providers.service';
import { GoogleSignIn, googleErrorMessage } from './google-sign-in';

describe('GoogleSignIn', () => {
  let http: HttpTestingController;

  function create(inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(GoogleSignIn);
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  afterEach(() => http.verify());

  it('shows nothing until Identity answers, then the divider and a link with the Google mark', () => {
    const { fixture, element } = create();
    expect(element.querySelector('a')).toBeNull();

    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();

    const link = element.querySelector('a.btn-google') as HTMLAnchorElement;
    expect(element.querySelector('.auth__divider')?.textContent).toBe('or');
    expect(link.textContent?.trim()).toBe('Continue with Google');
    expect(link.getAttribute('href')).toBe('/api/v1/auth/google?app=merchant');
    expect(link.querySelectorAll('svg path').length).toBe(4);
  });

  it('carries the chosen account type and label on the sign-up page', () => {
    const { fixture, element } = create({ role: 'COURIER', label: 'Sign up with Google' });
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();

    const link = element.querySelector('a.btn-google') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/api/v1/auth/google?app=merchant&role=COURIER');
    expect(link.textContent?.trim()).toBe('Sign up with Google');
  });

  it('stays hidden when Google is off', () => {
    const { fixture, element } = create();
    http.expectOne('/api/v1/auth/providers').flush({ google: false });
    fixture.detectChanges();
    expect(element.querySelector('a')).toBeNull();
  });

  it('stays hidden when Identity cannot be reached, and asks again next time', () => {
    const { fixture, element } = create();
    http.expectOne('/api/v1/auth/providers').flush(null, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(element.querySelector('a')).toBeNull();

    TestBed.inject(AuthProvidersService).load();
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();
    expect(element.querySelector('a.btn-google')).not.toBeNull();
  });

  it('asks Identity only once for several buttons', () => {
    create();
    TestBed.inject(AuthProvidersService).load();
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
  });
});

describe('googleErrorMessage', () => {
  it('knows the five codes Identity sends and nothing else', () => {
    expect(googleErrorMessage('google_unavailable')).toContain('not set up on this server yet');
    expect(googleErrorMessage('google_denied')).toContain('You cancelled Google sign-in');
    expect(googleErrorMessage('google_failed')).toContain('did not work');
    expect(googleErrorMessage('google_unverified')).toContain('not verified');
    expect(googleErrorMessage('google_blocked')).toContain('cannot sign in with Google');
    expect(googleErrorMessage('oauth_denied')).toBeNull();
    expect(googleErrorMessage('constructor')).toBeNull();
    expect(googleErrorMessage(undefined)).toBeNull();
  });
});
