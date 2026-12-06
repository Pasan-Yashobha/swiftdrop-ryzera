import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { AuthUser } from '../../core/models/auth.model';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  let component: LoginPage;
  let fixture: ComponentFixture<LoginPage>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let router: Router;

  const mockUser: AuthUser = {
    id: 'user-1',
    email: 'test@swiftdrop.lk',
    fullName: 'Test User',
    role: 'CUSTOMER',
  };

  beforeEach(async () => {
    authServiceSpy = jasmine.createSpyObj('AuthService', ['login']);

    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: authServiceSpy },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ returnUrl: '/history' })),
          },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.returnValue(Promise.resolve(true));

    fixture = TestBed.createComponent(LoginPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates the login page', () => {
    expect(component).toBeTruthy();
  });

  it('submits valid credentials and navigates to returnUrl on success', () => {
    authServiceSpy.login.and.returnValue(of(mockUser));

    component['email'].set('test@swiftdrop.lk');
    component['password'].set('Password123!');

    component['onSubmit'](new Event('submit'));

    expect(authServiceSpy.login).toHaveBeenCalledWith({
      email: 'test@swiftdrop.lk',
      password: 'Password123!',
    });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/history');
  });

  it('displays error message when login fails with 401', () => {
    const errorResponse = new HttpErrorResponse({ status: 401, error: { message: 'Invalid credentials' } });
    authServiceSpy.login.and.returnValue(throwError(() => errorResponse));

    component['email'].set('wrong@swiftdrop.lk');
    component['password'].set('Password123!');

    component['onSubmit'](new Event('submit'));

    expect(component['errorMessage']()).toBe('The email or password you entered is incorrect.');
    expect(component['loading']()).toBeFalse();
  });
  it('shows inline errors and does not call the API when the form is incomplete', () => {
    component['email'].set('not-an-email');
    component['onSubmit'](new Event('submit'));
    fixture.detectChanges();

    expect(authServiceSpy.login).not.toHaveBeenCalled();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Enter the email you signed up with');
    expect(text).toContain('Enter your password');
  });

  it('puts server errors in a focusable danger alert without internals', () => {
    authServiceSpy.login.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    component['email'].set('test@swiftdrop.lk');
    component['password'].set('Password123!');

    component['onSubmit'](new Event('submit'));
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('.alert--danger[role="alert"]') as HTMLElement;
    expect(alert).toBeTruthy();
    expect(alert.getAttribute('tabindex')).toBe('-1');
    expect(alert.textContent).toContain('We could not reach SwiftDrop');
    expect(alert.textContent).not.toContain('Identity');
  });

  it('toggles password visibility', () => {
    const input = fixture.nativeElement.querySelector('#login-password') as HTMLInputElement;
    const toggle = fixture.nativeElement.querySelector('.password__toggle') as HTMLButtonElement;
    expect(input.getAttribute('type')).toBe('password');
    toggle.click();
    fixture.detectChanges();
    expect(input.getAttribute('type')).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the return address on the link to the sign-up form', () => {
    const link = fixture.nativeElement.querySelector('a[href^="/signup"]') as HTMLAnchorElement;
    expect(link.textContent).toContain('Create an account');
    expect(decodeURIComponent(link.getAttribute('href') ?? '')).toContain('returnUrl=/history');
  });
});

describe('LoginPage after a Google sign-in', () => {
  async function open(params: Record<string, string>, googleOn = false) {
    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: jasmine.createSpyObj('AuthService', ['login']) },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap(params)) } },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));
    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    const providers = TestBed.inject(HttpTestingController).expectOne('/api/v1/auth/providers');
    providers.flush({ google: googleOn });
    fixture.detectChanges();
    return { fixture, navigate, element: fixture.nativeElement as HTMLElement };
  }

  const cases: [string, string][] = [
    ['google_unavailable', 'Google sign-in is not set up on this server yet. Sign in with your email and password.'],
    ['google_denied', 'You cancelled Google sign-in. Try again, or use your email and password.'],
    ['google_failed', 'Google sign-in did not work. Try again, or use your email and password.'],
    [
      'google_unverified',
      'Your Google email address is not verified. Verify it with Google, or use your email and password.',
    ],
    ['google_blocked', 'This account cannot sign in with Google. Use your email and password.'],
  ];

  for (const [code, message] of cases) {
    it(`explains ${code} in one alert and removes it from the address`, async () => {
      const { element, navigate } = await open({ error: code });

      const alerts = element.querySelectorAll('[role="alert"]');
      expect(alerts.length).toBe(1);
      expect(alerts[0].textContent).toContain(message);
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { error: null }, queryParamsHandling: 'merge', replaceUrl: true }),
      );
    });
  }

  it('ignores an unknown code but still removes it', async () => {
    const { element, navigate } = await open({ error: '<script>' });
    expect(element.querySelector('[role="alert"]')).toBeNull();
    expect(navigate).toHaveBeenCalled();
  });

  it('offers Google only when the server has it set up', async () => {
    const off = await open({});
    expect(off.element.textContent).not.toContain('Continue with Google');
    TestBed.resetTestingModule();

    const on = await open({}, true);
    const link = on.element.querySelector('a[href*="/auth/google"]') as HTMLAnchorElement;
    expect(link.textContent).toContain('Continue with Google');
    expect(link.getAttribute('href')).toBe('/api/v1/auth/google?app=customer');
    expect(on.navigate).not.toHaveBeenCalled();
  });
});
