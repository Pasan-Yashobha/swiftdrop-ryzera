import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { AuthService } from './core/auth/auth.service';
import { customerAuthGuard } from './core/guards/auth.guard';
import { AuthUser } from './core/models/auth.model';

@Component({ template: '<p>Page</p>' })
class BlankPage {}

describe('Customer App Shell', () => {
  const signedIn = signal(false);
  const customer: AuthUser = { id: 'u-1', email: 'nimal@example.test', fullName: 'Nimal Perera', role: 'CUSTOMER' };

  beforeEach(async () => {
    signedIn.set(false);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: 'dashboard', canActivate: [customerAuthGuard], component: BlankPage },
          { path: 'track', component: BlankPage },
          { path: 'login', component: BlankPage },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: signedIn,
            isCustomer: signedIn,
            initialized: signal(true),
            user: signal<AuthUser | null>(customer),
            logout: jasmine.createSpy('logout'),
          },
        },
      ],
    }).compileComponents();
  });

  async function visit(url: string) {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('should create the customer application shell', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('mounts the delivery assistant once on a signed-in page', async () => {
    signedIn.set(true);
    const page = await visit('/dashboard');

    expect(page.querySelectorAll('app-chat-widget').length).toBe(1);
    expect(page.querySelector('#assistant-launcher')?.textContent).toContain('Ask SwiftDrop');
  });

  it('keeps the assistant off public pages, even for a signed-in customer', async () => {
    signedIn.set(true);
    const page = await visit('/track');

    expect(page.querySelector('app-chat-widget')).toBeNull();
  });

  it('keeps the assistant away from guests', async () => {
    const page = await visit('/login');

    expect(page.querySelector('app-chat-widget')).toBeNull();
  });
});
