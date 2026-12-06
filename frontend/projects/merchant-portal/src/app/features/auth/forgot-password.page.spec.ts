import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { API_BASE_URL } from '../../core/config/app-config';
import { buttonByText, element, inputByLabel, query, type } from '../../core/testing/dom';
import { ForgotPasswordPage } from './forgot-password.page';

describe('ForgotPasswordPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<ForgotPasswordPage>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '/api/v1' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ForgotPasswordPage);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('renders the email field and the send button', () => {
    expect(inputByLabel(fixture, 'Email')).toBeTruthy();
    expect(buttonByText(fixture, 'Send reset link')).toBeTruthy();
  });

  it('validates email before calling the server', () => {
    buttonByText(fixture, 'Send reset link').click();
    fixture.detectChanges();

    http.expectNone('/api/v1/auth/forgot-password');
    expect(element(fixture).textContent).toContain('Email is required.');
  });

  it('sends the reset link and confirms it without echoing server text', () => {
    type(inputByLabel(fixture, 'Email'), 'merchant@swiftdrop.com');
    buttonByText(fixture, 'Send reset link').click();
    fixture.detectChanges();

    const req = http.expectOne('/api/v1/auth/forgot-password');
    expect(req.request.body).toEqual({ email: 'merchant@swiftdrop.com' });
    req.flush({ message: 'If an account with that email exists, we have sent a password reset link.' });
    fixture.detectChanges();

    expect(element(fixture).textContent).toContain('If an account with merchant@swiftdrop.com exists');
    expect(element(fixture).textContent).toContain('Back to sign in');
  });

  it('opens the public tracking page for a quick track number', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const trackInput = query<HTMLInputElement>(fixture, '#quickTrackInputForgot');
    trackInput.value = ' sd-7777-9999 ';
    buttonByText(fixture, 'Track').click();
    fixture.detectChanges();

    expect(navigate).toHaveBeenCalledWith(['/track', 'SD-7777-9999']);
  });

  it('asks for a real tracking number in quick track', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate');
    query<HTMLInputElement>(fixture, '#quickTrackInputForgot').value = 'hello';
    buttonByText(fixture, 'Track').click();
    fixture.detectChanges();

    expect(navigate).not.toHaveBeenCalled();
    expect(element(fixture).textContent).toContain('Enter a tracking number such as SD260916RNB0E.');
  });
});

