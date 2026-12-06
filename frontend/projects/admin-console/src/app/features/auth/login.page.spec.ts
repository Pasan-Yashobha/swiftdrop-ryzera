import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { APP_CONFIG, AppConfig } from '../../core/config/app-config';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { buttonByText, element, query, type } from '../../core/testing/dom';
import { aSession } from '../../core/testing/test-data';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  let http: HttpTestingController;
  let router: Router;

  function create(devLogin: boolean): ComponentFixture<LoginPage> {
    const config: AppConfig = { production: false, apiBase: '/api/v1', devLogin };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        { provide: APP_CONFIG, useValue: config },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.resolveTo(true);
    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  it('signs an admin in and goes to the return URL', () => {
    const fixture = create(false);
    fixture.componentRef.setInput('returnUrl', '/admin/webhooks');

    type(query<HTMLInputElement>(fixture, '#login-email'), 'ops@swiftdrop.example');
    type(query<HTMLInputElement>(fixture, '#login-password'), 'Secret123');
    buttonByText(fixture, 'Sign in').click();
    http.expectOne('/api/v1/auth/login').flush(aSession());

    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/webhooks');
  });

  it('sends a non-admin to the not-authorised page', () => {
    const fixture = create(false);

    type(query<HTMLInputElement>(fixture, '#login-email'), 'shop@example.com');
    type(query<HTMLInputElement>(fixture, '#login-password'), 'Secret123');
    buttonByText(fixture, 'Sign in').click();
    http.expectOne('/api/v1/auth/login').flush(aSession({}, 'MERCHANT'));

    expect(router.navigateByUrl).toHaveBeenCalledWith('/not-authorised');
  });

  function signInAsDispatcher(fixture: ComponentFixture<LoginPage>): void {
    type(query<HTMLInputElement>(fixture, '#login-email'), 'dispatch@swiftdrop.example');
    type(query<HTMLInputElement>(fixture, '#login-password'), 'Secret123');
    buttonByText(fixture, 'Sign in').click();
    http.expectOne('/api/v1/auth/login').flush(aSession({}, 'DISPATCHER'));
  }

  it('sends a dispatcher to the reports dashboard instead of the not-authorised page', () => {
    const fixture = create(false);

    signInAsDispatcher(fixture);

    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/reports');
  });

  it('takes a dispatcher back to the reports page they came from', () => {
    const fixture = create(false);
    fixture.componentRef.setInput('returnUrl', '/admin/reports?from=2026-11-01');

    signInAsDispatcher(fixture);

    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/reports?from=2026-11-01');
  });

  it('ignores a return URL the dispatcher is not allowed to open', () => {
    const fixture = create(false);
    fixture.componentRef.setInput('returnUrl', '/admin/webhooks');

    signInAsDispatcher(fixture);

    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/reports');
  });

  it('shows a clear message for wrong credentials', () => {
    const fixture = create(false);

    type(query<HTMLInputElement>(fixture, '#login-email'), 'ops@swiftdrop.example');
    type(query<HTMLInputElement>(fixture, '#login-password'), 'nope');
    buttonByText(fixture, 'Sign in').click();
    http
      .expectOne('/api/v1/auth/login')
      .flush({ code: 'UNAUTHORIZED', message: 'Bad credentials' }, { status: 401, statusText: 'x' });
    fixture.detectChanges();

    expect(query(fixture, '[role="alert"]').textContent).toContain(
      'The email or password is incorrect.',
    );
  });

  it('shows field errors that say how to fix them, and sends nothing, when the form is incomplete', () => {
    const fixture = create(false);

    type(query<HTMLInputElement>(fixture, '#login-email'), 'ops@');
    buttonByText(fixture, 'Sign in').click();
    fixture.detectChanges();

    expect(query(fixture, '#login-email-error').textContent).toContain('Enter a full email address');
    expect(query(fixture, '#login-password-error').textContent).toContain('Enter your password.');
    expect(query(fixture, '#login-email').getAttribute('aria-invalid')).toBe('true');
    http.expectNone('/api/v1/auth/login');
  });

  it('shows and hides the password', () => {
    const fixture = create(false);
    const password = query<HTMLInputElement>(fixture, '#login-password');
    expect(password.type).toBe('password');

    query<HTMLButtonElement>(fixture, '.password__toggle').click();
    fixture.detectChanges();

    expect(password.type).toBe('text');
    expect(query(fixture, '.password__toggle').getAttribute('aria-pressed')).toBe('true');
  });

  it('hides the dev sign-in unless the environment enables it', () => {
    const fixture = create(false);

    expect(element(fixture).textContent).not.toContain('Developer sign-in');
  });

  it('dev sign-in gets an ADMIN token for the chosen subject', () => {
    const fixture = create(true);

    type(query<HTMLInputElement>(fixture, '#dev-subject'), 'admin-7');
    buttonByText(fixture, 'Sign in with a development token').click();
    const request = http.expectOne('/api/v1/dev/tokens');
    expect(request.request.body).toEqual({ sub: 'admin-7', role: 'ADMIN' });
    request.flush({ accessToken: 'dev', expiresIn: 3600 });

    expect(TestBed.inject(AuthService).isAdmin()).toBeTrue();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/notifications');
  });
});
