import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NotAuthorisedPage } from '../features/auth/not-authorised.page';
import { signIn } from '../core/testing/auth';
import { buttonByText, element, query } from '../core/testing/dom';
import { AdminShell } from './admin-shell';
import { ADMIN_NAV } from './admin-nav';

describe('AdminShell', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function create(): ComponentFixture<AdminShell> {
    const fixture = TestBed.createComponent(AdminShell);
    fixture.detectChanges();
    return fixture;
  }

  const links = (fixture: ComponentFixture<AdminShell>) =>
    Array.from(element(fixture).querySelectorAll('nav[aria-label="Admin"] a'));

  it('lists every navigation item, grouped, and the signed-in admin in plain words', () => {
    signIn(http);
    const fixture = create();

    const expected = ADMIN_NAV.flatMap((section) => section.items);
    expect(links(fixture).map((link) => link.textContent?.trim())).toEqual(expected.map((i) => i.label));
    expect(links(fixture).map((link) => link.getAttribute('href'))).toEqual(expected.map((i) => i.path));
    const headings = Array.from(element(fixture).querySelectorAll('nav[aria-label="Admin"] h2'));
    expect(headings.map((h) => h.textContent?.trim())).toEqual(ADMIN_NAV.map((s) => s.heading));

    const text = element(fixture).textContent ?? '';
    expect(text).toContain('Kasun Silva');
    expect(text).toContain('Administrator');
    expect(text).not.toContain('ADMIN');
  });

  it('lists only reports for a signed-in dispatcher', () => {
    signIn(http, 'DISPATCHER');
    const fixture = create();

    expect(links(fixture).map((link) => link.textContent?.trim())).toEqual(['Reports']);
    expect(links(fixture).map((link) => link.getAttribute('href'))).toEqual(['/admin/reports']);
    expect(element(fixture).textContent).toContain('Dispatcher');
  });

  it('opens the menu drawer, and closes it again with Escape', () => {
    signIn(http);
    const fixture = create();
    const toggle = query<HTMLButtonElement>(fixture, 'button[aria-controls="admin-sidebar"]');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(query(fixture, '.app-shell').classList).toContain('is-open');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(query(fixture, '.app-shell').classList).not.toContain('is-open');
  });

  it('closes the drawer when the scrim is clicked', () => {
    signIn(http);
    const fixture = create();
    query<HTMLButtonElement>(fixture, 'button[aria-controls="admin-sidebar"]').click();
    fixture.detectChanges();

    query<HTMLElement>(fixture, '.app-scrim').click();
    fixture.detectChanges();

    expect(query(fixture, '.app-shell').classList).not.toContain('is-open');
  });

  it('signs out through Identity', () => {
    signIn(http);
    const fixture = create();

    buttonByText(fixture, 'Sign out').click();
    http.expectOne('/api/v1/auth/logout').flush(null);

    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/login'], undefined);
  });
});

describe('NotAuthorisedPage', () => {
  it('tells a signed-in non-admin, in plain words, that the console is not for their role', () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    signIn(http, 'MERCHANT');

    const fixture = TestBed.createComponent(NotAuthorisedPage);
    fixture.detectChanges();

    const alert = element(fixture).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('not open to your account');
    expect(alert?.textContent).toContain('with a merchant account');
    expect(alert?.textContent).not.toContain('MERCHANT');
    expect(element(fixture).querySelector('h1')?.textContent).toContain('Not authorised');
    http.verify();
    sessionStorage.clear();
  });
});
