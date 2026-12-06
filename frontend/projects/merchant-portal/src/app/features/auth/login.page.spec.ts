import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService } from '../../core/auth/auth.service';
import { APP_CONFIG } from '../../core/config/app-config';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { aSession } from '../../core/testing/test-data';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  let http: HttpTestingController;
  let router: Router;

  function create(
    options: {
      devLogin?: boolean;
      returnUrl?: string;
      reason?: string;
      error?: string;
      google?: boolean;
    } = {},
  ) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor, authInterceptor])),
        provideHttpClientTesting(),
        {
          provide: APP_CONFIG,
          useValue: { production: false, apiBase: '/api/v1', devLogin: options.devLogin ?? false },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    spyOn(router, 'navigate').and.resolveTo(true);
    const fixture = TestBed.createComponent(LoginPage);
    if (options.returnUrl) {
      fixture.componentRef.setInput('returnUrl', options.returnUrl);
    }
    if (options.reason) {
      fixture.componentRef.setInput('reason', options.reason);
    }
    if (options.error) {
      fixture.componentRef.setInput('error', options.error);
    }
    fixture.detectChanges();
    http.expectOne('/api/v1/auth/providers').flush({ google: options.google ?? false });
    fixture.detectChanges();
    return fixture;
  }

  function fillAndSubmit(
    fixture: ReturnType<typeof create>,
    email = 'owner@lankacrafts.example',
    password = 'Secret123',
  ): void {
    type(inputByLabel(fixture, 'Email'), email);
    type(inputByLabel(fixture, 'Password'), password);
    buttonByText(fixture, 'Sign in').click();
  }

  afterEach(() => http.verify());

  it('renders email and password inputs and a submit button', () => {
    const fixture = create();

    expect(inputByLabel(fixture, 'Email')).toBeTruthy();
    expect(inputByLabel(fixture, 'Password')).toBeTruthy();
    expect(buttonByText(fixture, 'Sign in')).toBeTruthy();
  });

  it('validates required fields before submitting', () => {
    const fixture = create();

    buttonByText(fixture, 'Sign in').click();
    fixture.detectChanges();

    expect(http.match('/api/v1/auth/login')).toEqual([]);
    expect(element(fixture).textContent).toContain('Email is required.');
    expect(element(fixture).textContent).toContain('Password is required.');
  });

  it('signs in and navigates to the dashboard by default', () => {
    const fixture = create();

    fillAndSubmit(fixture);
    const request = http.expectOne('/api/v1/auth/login');
    expect(request.request.body).toEqual({
      email: 'owner@lankacrafts.example',
      password: 'Secret123',
    });
    request.flush(aSession());

    expect(TestBed.inject(AuthService).isAuthenticated()).toBeTrue();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('honours a safe returnUrl after sign-in', () => {
    const fixture = create({ returnUrl: '/orders?status=PENDING' });

    fillAndSubmit(fixture);
    http.expectOne('/api/v1/auth/login').flush(aSession());

    expect(router.navigateByUrl).toHaveBeenCalledWith('/orders?status=PENDING');
  });

  it('ignores unsafe returnUrl values (open redirect defense)', () => {
    const fixture = create({ returnUrl: 'https://attacker.example/phish' });

    fillAndSubmit(fixture);
    http.expectOne('/api/v1/auth/login').flush(aSession());

    expect(router.navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('shows invalid credentials errors clearly', () => {
    const fixture = create();

    fillAndSubmit(fixture);
    http
      .expectOne('/api/v1/auth/login')
      .flush(
        { code: 'INVALID_CREDENTIALS', message: 'The email or password is incorrect.' },
        { status: 401, statusText: 'Unauthorized' },
      );
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('The email or password is incorrect.');
  });

  it('moves focus to the error message so it is read out', async () => {
    const fixture = create();
    document.body.appendChild(fixture.nativeElement);

    fillAndSubmit(fixture);
    http
      .expectOne('/api/v1/auth/login')
      .flush({ code: 'INVALID_CREDENTIALS' }, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    await fixture.whenStable();

    const alert = query(fixture, '#login-error');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(document.activeElement).toBe(alert);
    fixture.nativeElement.remove();
  });

  it('links to account creation and password reset', () => {
    const fixture = create();
    const hrefs = Array.from(element(fixture).querySelectorAll('a')).map((a) => a.getAttribute('href'));

    expect(hrefs).toContain('/signup');
    expect(hrefs).toContain('/forgot-password');
  });

  it('shows account lockout messages from the server', () => {
    const fixture = create();

    fillAndSubmit(fixture);
    http
      .expectOne('/api/v1/auth/login')
      .flush(
        { code: 'ACCOUNT_LOCKED', message: 'Too many attempts. Account locked for 15 minutes.' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('Too many attempts');
  });

  it('shows a generic message on 5xx errors without leaking internals', () => {
    const fixture = create();

    fillAndSubmit(fixture);
    http
      .expectOne('/api/v1/auth/login')
      .flush({ message: 'database connection failed' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('Something went wrong on our side');
    expect(element(fixture).textContent).not.toContain('stack trace');
  });

  it('redirects accounts that are not merchants to the welcome hub', () => {
    const fixture = create();

    fillAndSubmit(fixture);
    http
      .expectOne('/api/v1/auth/login')
      .flush(aSession({ user: { ...aSession().user, role: 'CUSTOMER' } }));
    fixture.detectChanges();

    expect(TestBed.inject(AuthService).isAuthenticated()).toBeTrue();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/welcome');
  });

  it('tells users whose session expired', () => {
    const fixture = create({ reason: 'expired' });

    expect(element(fixture).textContent).toContain('Your session expired');
  });

  const googleErrors: [string, string][] = [
    ['google_unavailable', 'Google sign-in is not set up on this server yet. Sign in with your email and password.'],
    ['google_denied', 'You cancelled Google sign-in. Try again, or use your email and password.'],
    ['google_failed', 'Google sign-in did not work. Try again, or use your email and password.'],
    [
      'google_unverified',
      'Your Google email address is not verified. Verify it with Google, or use your email and password.',
    ],
    ['google_blocked', 'This account cannot sign in with Google. Use your email and password.'],
  ];

  for (const [code, message] of googleErrors) {
    it(`explains ${code} in one alert and removes it from the address`, () => {
      const fixture = create({ error: code });

      const alerts = element(fixture).querySelectorAll('[role="alert"]');
      expect(alerts.length).toBe(1);
      expect(alerts[0].textContent?.trim()).toBe(message);
      expect(router.navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { error: null }, queryParamsHandling: 'merge', replaceUrl: true }),
      );
    });
  }

  it('keeps the Google message after the code has left the address', () => {
    const fixture = create({ error: 'google_denied' });
    fixture.componentRef.setInput('error', undefined);
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('You cancelled Google sign-in');
  });

  it('ignores an unknown error code but still removes it', () => {
    const fixture = create({ error: 'csrf_detected' });

    expect(element(fixture).querySelector('[role="alert"]')).toBeNull();
    expect(router.navigate).toHaveBeenCalled();
  });

  it('offers Google sign-in for the portal only when Identity has it set up', () => {
    expect(element(create()).querySelector('a.btn-google')).toBeNull();
    TestBed.resetTestingModule();

    const link = query<HTMLAnchorElement>(create({ google: true }), 'a.btn-google');
    expect(link.textContent?.trim()).toBe('Continue with Google');
    expect(link.getAttribute('href')).toBe('/api/v1/auth/google?app=merchant');
  });

  it('opens the public tracking page for a quick track number', () => {
    const fixture = create();
    const navigate = router.navigate as jasmine.Spy;
    const trackInput = query<HTMLInputElement>(fixture, '#quickTrackInputLogin');
    trackInput.value = ' sd-9999-1234 ';
    buttonByText(fixture, 'Track').click();
    fixture.detectChanges();

    expect(navigate).toHaveBeenCalledWith(['/track', 'SD-9999-1234']);
  });

  it('asks for a real tracking number in quick track', () => {
    const fixture = create();
    const navigate = router.navigate as jasmine.Spy;
    query<HTMLInputElement>(fixture, '#quickTrackInputLogin').value = 'hello';
    buttonByText(fixture, 'Track').click();
    fixture.detectChanges();

    expect(navigate).not.toHaveBeenCalled();
    expect(element(fixture).textContent).toContain('Enter a tracking number such as SD260916RNB0E.');
  });
});

