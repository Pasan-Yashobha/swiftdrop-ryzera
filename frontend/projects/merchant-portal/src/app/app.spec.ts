import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { AuthService } from './core/auth/auth.service';
import { MerchantStore } from './core/merchant/merchant.store';
import { buttonByText, element, query } from './core/testing/dom';
import { aMerchant, aSession } from './core/testing/test-data';

@Component({ template: '<input id="page-input" />' })
class BlankPage {}

describe('App shell', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<App>;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'first', component: BlankPage },
          { path: 'second', component: BlankPage },
          { path: 'track/:trackingNo', component: BlankPage },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(App);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function signInWith(status: 'APPROVED' | 'PENDING' | null): void {
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    TestBed.inject(AuthService).login({ email: 'a@b.lk', password: 'x' }).subscribe();
    http.expectOne('/api/v1/auth/login').flush(aSession());
    if (status) {
      TestBed.inject(MerchantStore).refresh().subscribe();
      http.expectOne('/api/v1/merchants/me').flush(aMerchant({ status }));
    }
    fixture.detectChanges();
  }

  const links = () =>
    Array.from(element(fixture).querySelectorAll('#site-nav a')).map((a) => a.textContent?.trim());

  it('provides a skip link, a focusable main landmark, a footer and the notification region', () => {
    expect(query(fixture, 'a.skip-link').textContent).toContain('Skip to main content');
    expect(query(fixture, 'main#main').getAttribute('tabindex')).toBe('-1');
    expect(query(fixture, 'footer').textContent).toContain('hello@swiftdrop.lk');
    expect(query(fixture, 'footer').textContent).toContain('Every day, 8 am to 8 pm');
    expect(query(fixture, '[aria-live="polite"]')).toBeTruthy();
  });

  it('moves focus to the main area from the skip link without navigating', () => {
    const event = new MouseEvent('click', { cancelable: true, bubbles: true });

    query(fixture, 'a.skip-link').dispatchEvent(event);

    expect(event.defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(query(fixture, 'main'));
  });

  describe('focus after navigation', () => {
    let router: Router;

    beforeEach(async () => {
      router = TestBed.inject(Router);
      await router.navigateByUrl('/first');
    });

    it('stays where it is on the first navigation', () => {
      expect(document.activeElement).not.toBe(query(fixture, 'main'));
    });

    it('moves to the main area when the page changes', async () => {
      await router.navigateByUrl('/second');

      expect(document.activeElement).toBe(query(fixture, 'main'));
    });

    it('keeps focus when only the query string or fragment changes', async () => {
      fixture.detectChanges();
      const input = query<HTMLInputElement>(fixture, '#page-input');
      input.focus();

      await router.navigateByUrl('/first?search=ab');
      await router.navigateByUrl('/first?search=ab#section');

      expect(document.activeElement).toBe(input);
    });
  });

  it('shows the public tracking page inside the portal header and footer', async () => {
    await TestBed.inject(Router).navigateByUrl('/track/SD260916RNB0E');
    fixture.detectChanges();

    expect(element(fixture).querySelector('app-header')).not.toBeNull();
    expect(element(fixture).querySelector('footer')).not.toBeNull();
    expect(query(fixture, 'main#main').classList).not.toContain('main--fullscreen');
  });

  it('offers tracking, sign in and sign up to visitors', () => {
    expect(links()).toEqual(['Track a parcel', 'Sign in', 'Create account']);
    expect(element(fixture).querySelector('.menu__trigger')).toBeNull();
  });

  it('shows the full navigation, the role in words and the application status to an approved merchant', () => {
    signInWith('APPROVED');

    expect(links()).toEqual(['Dashboard', 'Orders', 'Fee estimate', 'Invoices', 'Developers']);
    expect(query(fixture, '.menu__trigger').textContent).toContain('Merchant');
    expect(query(fixture, '.menu__trigger').textContent).not.toContain('MERCHANT');
    expect(query(fixture, '#account-menu app-status-badge').textContent).toContain('Approved');
  });

  it('limits a pending merchant to the status page', () => {
    signInWith('PENDING');

    expect(links()).toEqual(['Application status']);
    expect(query(fixture, '#account-menu app-status-badge').textContent).toContain('Pending');
  });

  it('points a merchant without a business to onboarding', () => {
    signInWith(null);

    expect(links()).toEqual(['Register your business']);
  });

  function signInAs(role: 'CUSTOMER' | 'ADMIN'): void {
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    TestBed.inject(AuthService).login({ email: 'a@b.lk', password: 'x' }).subscribe();
    http.expectOne('/api/v1/auth/login').flush(aSession({ user: { ...aSession().user, role } }));
    fixture.detectChanges();
  }

  it('gives a customer tracking, the fee estimate, receipts and the assistant', () => {
    signInAs('CUSTOMER');

    expect(links()).toEqual(['Home', 'Track a parcel', 'Fee estimate', 'Receipts']);
    expect(query(fixture, '.menu__trigger').textContent).toContain('Customer');
    expect(element(fixture).querySelector('app-chat-widget')).toBeTruthy();
  });

  it('gives an admin the dispatch console only (pricing and documents are in the admin console)', () => {
    signInAs('ADMIN');

    expect(links()).toEqual(['Home', 'Dispatch console']);
    expect(query(fixture, '.menu__trigger').textContent).toContain('Administrator');
    expect(element(fixture).querySelector('app-chat-widget')).toBeNull();
  });

  it('collapses the navigation behind a menu button that reports its state', () => {
    const toggle = query(fixture, '.site-header__toggle');
    expect(toggle.getAttribute('aria-controls')).toBe('site-nav');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    fixture.detectChanges();

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(query(fixture, '.site-header').classList).toContain('is-open');
  });

  it('closes the menu with Escape and gives focus back to the menu button', () => {
    const toggle = query(fixture, '.site-header__toggle');
    toggle.click();
    fixture.detectChanges();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(query(fixture, '.site-header').classList).not.toContain('is-open');
    expect(document.activeElement).toBe(toggle);
  });

  it('closes the menu after moving to another page', async () => {
    query(fixture, '.site-header__toggle').click();
    fixture.detectChanges();

    await TestBed.inject(Router).navigateByUrl('/first');
    fixture.detectChanges();

    expect(query(fixture, '.site-header').classList).not.toContain('is-open');
  });

  it('signs the user out', () => {
    signInWith('APPROVED');

    query(fixture, '.menu__trigger').click();
    fixture.detectChanges();
    buttonByText(fixture, 'Sign out').click();
    http.expectOne('/api/v1/auth/logout').flush(null);
    fixture.detectChanges();

    expect(TestBed.inject(AuthService).isAuthenticated()).toBeFalse();
    expect(links()).toEqual(['Track a parcel', 'Sign in', 'Create account']);
  });
});
