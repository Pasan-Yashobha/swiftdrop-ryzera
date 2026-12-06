import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { GoogleSignIn, googleErrorMessage } from './google-sign-in';

describe('GoogleSignIn', () => {
  function create(signup = false) {
    TestBed.configureTestingModule({
      imports: [GoogleSignIn],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(GoogleSignIn);
    fixture.componentRef.setInput('signup', signup);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http, element: fixture.nativeElement as HTMLElement };
  }

  it('shows nothing until the server answers', () => {
    const { element, http } = create();
    expect(element.textContent?.trim()).toBe('');
    http.expectOne('/api/v1/auth/providers');
  });

  it('shows the divider and a full-page link with the Google mark when Google is set up', () => {
    const { fixture, element, http } = create();
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();

    const link = element.querySelector('a') as HTMLAnchorElement;
    expect(element.textContent).toContain('or');
    expect(link.textContent?.trim()).toBe('Continue with Google');
    expect(link.getAttribute('href')).toBe('/api/v1/auth/google?app=customer');
    expect(link.classList).toContain('btn');
    expect(link.querySelectorAll('svg path').length).toBe(4);
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('asks for a customer account on the sign-up page', () => {
    const { fixture, element, http } = create(true);
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/api/v1/auth/google?app=customer&role=CUSTOMER',
    );
  });

  it('stays hidden when Google is off or the server cannot be reached', () => {
    const off = create();
    off.http.expectOne('/api/v1/auth/providers').flush({ google: false });
    off.fixture.detectChanges();
    expect(off.element.querySelector('a')).toBeNull();
    TestBed.resetTestingModule();

    const down = create();
    down.http.expectOne('/api/v1/auth/providers').flush(null, { status: 503, statusText: 'Unavailable' });
    down.fixture.detectChanges();
    expect(down.element.querySelector('a')).toBeNull();
  });
});

describe('googleErrorMessage', () => {
  it('knows the five codes the server sends and nothing else', () => {
    expect(googleErrorMessage('google_denied')).toContain('You cancelled Google sign-in');
    expect(googleErrorMessage('google_unavailable')).toContain('not set up on this server yet');
    expect(googleErrorMessage('google_failed')).toContain('did not work');
    expect(googleErrorMessage('google_unverified')).toContain('not verified');
    expect(googleErrorMessage('google_blocked')).toContain('cannot sign in with Google');
    expect(googleErrorMessage('toString')).toBeNull();
    expect(googleErrorMessage('')).toBeNull();
    expect(googleErrorMessage(null)).toBeNull();
  });
});
