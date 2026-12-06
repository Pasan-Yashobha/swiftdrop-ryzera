import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';
import { AuthUser } from '../core/models/auth.model';
import { CustomerHeader } from './customer-header';

describe('CustomerHeader', () => {
  let fixture: ComponentFixture<CustomerHeader>;
  let logout: jasmine.Spy;

  async function setup(user: AuthUser | null): Promise<void> {
    const userSig = signal<AuthUser | null>(user);
    logout = jasmine.createSpy('logout');
    await TestBed.configureTestingModule({
      imports: [CustomerHeader],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: userSig, isAuthenticated: signal(!!user), logout } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CustomerHeader);
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const toggle = () => el().querySelector('.site-header__toggle') as HTMLButtonElement;

  it('shows guest links and a sign-in link when signed out', async () => {
    await setup(null);
    const links = Array.from(el().querySelectorAll('.site-nav__link')).map((a) => a.textContent?.trim());
    expect(links).toEqual(['Track a parcel', 'How it works', 'Questions', 'Create an account']);
    expect(el().querySelector('.site-header__signin')?.textContent).toContain('Sign in');
    expect(el().querySelector('.menu')).toBeNull();
  });

  it('opens and closes the mobile menu with aria-expanded and Escape', async () => {
    await setup(null);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    toggle().click();
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(el().querySelector('.site-header')?.classList).toContain('is-open');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the menu on a click outside the header', async () => {
    await setup(null);
    toggle().click();
    fixture.detectChanges();
    document.body.click();
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the account menu with name, email and sign out when signed in', async () => {
    await setup({ id: 'u', email: 'nimali@example.com', fullName: 'Nimali Perera', role: 'CUSTOMER' });
    const trigger = el().querySelector('.menu__trigger') as HTMLButtonElement;
    expect(trigger.textContent).toContain('NP');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const panel = el().querySelector('#account-menu') as HTMLElement;
    expect(panel.textContent).toContain('nimali@example.com');

    (Array.from(panel.querySelectorAll('button')).find((b) => b.textContent?.includes('Sign out')) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(logout).toHaveBeenCalled();
    expect(el().querySelector('#account-menu')).toBeNull();
  });
});
