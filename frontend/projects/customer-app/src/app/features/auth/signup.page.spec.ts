import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { AuthUser } from '../../core/models/auth.model';
import { SignupPage } from './signup.page';

describe('SignupPage', () => {
  let component: SignupPage;
  let fixture: ComponentFixture<SignupPage>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let router: Router;

  const mockUser: AuthUser = {
    id: 'user-2',
    email: 'newcustomer@swiftdrop.lk',
    fullName: 'New Customer',
    role: 'CUSTOMER',
  };

  beforeEach(async () => {
    authServiceSpy = jasmine.createSpyObj('AuthService', ['signup']);

    await TestBed.configureTestingModule({
      imports: [SignupPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: authServiceSpy },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.returnValue(Promise.resolve(true));

    fixture = TestBed.createComponent(SignupPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates the signup page', () => {
    expect(component).toBeTruthy();
  });

  it('validates password matching before allowing submission', () => {
    component['fullName'].set('New Customer');
    component['email'].set('newcustomer@swiftdrop.lk');
    component['password'].set('Password123!');
    component['confirmPassword'].set('DifferentPassword!');

    expect(component['passwordsMatch']()).toBeFalse();
    expect(component['canSubmit']()).toBeFalse();

    component['confirmPassword'].set('Password123!');
    expect(component['passwordsMatch']()).toBeTrue();
    expect(component['canSubmit']()).toBeTrue();
  });

  it('submits registration and navigates to /dashboard on success', () => {
    authServiceSpy.signup.and.returnValue(of(mockUser));

    component['fullName'].set('New Customer');
    component['email'].set('newcustomer@swiftdrop.lk');
    component['phone'].set('+94771234567');
    component['password'].set('Password123!');
    component['confirmPassword'].set('Password123!');

    component['onSubmit'](new Event('submit'));

    expect(authServiceSpy.signup).toHaveBeenCalledWith({
      fullName: 'New Customer',
      email: 'newcustomer@swiftdrop.lk',
      phone: '+94771234567',
      password: 'Password123!',
    });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('displays conflict message when email is already registered (409)', () => {
    const errorResponse = new HttpErrorResponse({ status: 409, error: { message: 'Email taken' } });
    authServiceSpy.signup.and.returnValue(throwError(() => errorResponse));

    component['fullName'].set('New Customer');
    component['email'].set('existing@swiftdrop.lk');
    component['password'].set('Password123!');
    component['confirmPassword'].set('Password123!');

    component['onSubmit'](new Event('submit'));

    expect(component['errorMessage']()).toContain('An account with this email already exists');
    expect(component['loading']()).toBeFalse();
  });

  it('normalizes local Sri Lankan phone format 07xxxxxxxx to +947xxxxxxxx on submit', () => {
    authServiceSpy.signup.and.returnValue(of(mockUser));

    component['fullName'].set('Minothma Sithumini');
    component['email'].set('minothma@example.com');
    component['phone'].set('0719319477');
    component['password'].set('Password123!');
    component['confirmPassword'].set('Password123!');

    expect(component['isPhoneValid']()).toBeTrue();
    expect(component['canSubmit']()).toBeTrue();

    component['onSubmit'](new Event('submit'));

    expect(authServiceSpy.signup).toHaveBeenCalledWith({
      fullName: 'Minothma Sithumini',
      email: 'minothma@example.com',
      phone: '+94719319477',
      password: 'Password123!',
    });
  });

  it('displays detailed validation messages from backend error response', () => {
    const errorResponse = new HttpErrorResponse({
      status: 400,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        details: [{ field: 'phone', message: 'Phone must be a valid E.164 phone number, e.g. +94771234567' }],
      },
    });
    authServiceSpy.signup.and.returnValue(throwError(() => errorResponse));

    component['fullName'].set('New Customer');
    component['email'].set('customer@swiftdrop.lk');
    component['phone'].set('+94771234567');
    component['password'].set('Password123!');
    component['confirmPassword'].set('Password123!');

    component['onSubmit'](new Event('submit'));

    expect(component['errorMessage']()).toContain('Phone must be a valid E.164 phone number');
  });
  it('shows how to fix each field after an incomplete submit and does not call the API', () => {
    component['email'].set('nimali@');
    component['password'].set('short');
    component['confirmPassword'].set('other');

    component['onSubmit'](new Event('submit'));
    fixture.detectChanges();

    expect(authServiceSpy.signup).not.toHaveBeenCalled();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Enter your name, at least 2 characters.');
    expect(text).toContain('Enter an email address like nimali@example.com.');
    expect(text).toContain('Use 8 to 100 characters.');
    expect(text).toContain('The two passwords do not match.');
  });

  it('states the password rule from the validator in the hint', () => {
    expect(fixture.nativeElement.querySelector('#signup-password-hint').textContent).toContain('8 to 100 characters');
    expect(fixture.nativeElement.querySelector('#signup-password').getAttribute('autocomplete')).toBe('new-password');
  });

  it('accepts a Sri Lankan number with spaces', () => {
    component['phone'].set('077 123 4567');
    expect(component['isPhoneValid']()).toBeTrue();
  });
});

describe('SignupPage with a return address', () => {
  it('goes back to the prefilled booking form after the account is created', async () => {
    const authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['signup']);
    authServiceSpy.signup.and.returnValue(
      of({ id: 'user-3', email: 'a@example.com', fullName: 'A B', role: 'CUSTOMER' } as AuthUser),
    );
    await TestBed.configureTestingModule({
      imports: [SignupPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: authServiceSpy },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ returnUrl: '/book?from=Colombo&to=Kandy' }) },
            queryParamMap: of(convertToParamMap({ returnUrl: '/book?from=Colombo&to=Kandy' })),
          },
        },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    spyOn(router, 'navigateByUrl').and.returnValue(Promise.resolve(true));
    const fixture = TestBed.createComponent(SignupPage);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    component['fullName'].set('A B');
    component['email'].set('a@example.com');
    component['password'].set('Password123!');
    component['confirmPassword'].set('Password123!');
    component['onSubmit'](new Event('submit'));

    expect(router.navigateByUrl).toHaveBeenCalledWith('/book?from=Colombo&to=Kandy');
  });
});

describe('SignupPage with Google sign-in set up', () => {
  it('offers "Continue with Google" for a customer account under the form', async () => {
    await TestBed.configureTestingModule({
      imports: [SignupPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: jasmine.createSpyObj('AuthService', ['signup']) },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SignupPage);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const link = element.querySelector('a[href*="/auth/google"]') as HTMLAnchorElement;
    expect(link.textContent).toContain('Continue with Google');
    expect(link.getAttribute('href')).toBe('/api/v1/auth/google?app=customer&role=CUSTOMER');
    const form = element.querySelector('form') as HTMLFormElement;
    expect(form.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
