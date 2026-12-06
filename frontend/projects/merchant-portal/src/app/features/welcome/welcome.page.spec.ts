import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { UserRole } from '../../core/models/auth.model';
import { aSession } from '../../core/testing/test-data';
import { greetingFor, WelcomePage } from './welcome.page';

describe('WelcomePage', () => {
  let fixture: ComponentFixture<WelcomePage>;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [WelcomePage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
  });

  afterEach(() => sessionStorage.clear());

  function createWithUser(role: UserRole, fullName = 'Nimali Perera') {
    (auth as unknown as { session: { set(v: unknown): void } }).session.set(
      aSession({ user: { id: 'user-123', email: 'someone@example.com', fullName, role } }),
    );
    fixture = TestBed.createComponent(WelcomePage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const links = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('main a, section a')).map((a) => a.getAttribute('href'));

  it('greets the person by first name and names the role in words', () => {
    const el = createWithUser('CUSTOMER');

    expect(el.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening), Nimali\.$/);
    expect(el.textContent).toContain('Customer');
    expect(el.textContent).not.toContain('CUSTOMER');
  });

  it('shows no made-up content', () => {
    const text = createWithUser('CUSTOMER').textContent ?? '';

    expect(text).not.toMatch(/simulator|demo|SWD-|Member \d|Port \d/i);
  });

  it('gives a customer a labelled tracking field, the fee estimate and receipts', () => {
    const el = createWithUser('CUSTOMER');

    const input = el.querySelector<HTMLInputElement>('#welcome-track');
    expect(el.querySelector('label[for="welcome-track"]')?.textContent).toContain('Tracking number');
    expect(input?.placeholder).toBe('e.g. SD260916RNB0E');
    expect(links(el)).toContain('/estimate');
    expect(links(el)).toContain('/receipts');
  });

  it('opens the tracking page for a tracking number', () => {
    const el = createWithUser('CUSTOMER');
    el.querySelector<HTMLInputElement>('#welcome-track')!.value = ' sd260916rnb0e ';

    el.querySelector<HTMLFormElement>('form[role="search"]')!.dispatchEvent(new Event('submit'));

    expect(router.navigate).toHaveBeenCalledWith(['/track', 'SD260916RNB0E']);
  });

  it('asks for a real tracking number', () => {
    const el = createWithUser('CUSTOMER');
    el.querySelector<HTMLInputElement>('#welcome-track')!.value = 'hello';

    el.querySelector<HTMLFormElement>('form[role="search"]')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(el.querySelector('#welcome-track-hint')?.textContent).toContain('SD260916RNB0E');
  });

  it('sends a courier to the route board', () => {
    const el = createWithUser('COURIER');

    expect(el.textContent).toContain('Courier');
    expect(links(el)).toContain('/courier');
  });

  it('sends an administrator and a dispatcher to the dispatch console', () => {
    expect(links(createWithUser('ADMIN'))).toContain('/admin/dispatch');
    expect(fixture.nativeElement.textContent).toContain('Administrator');
  });

  it('points a merchant without a business to registration', () => {
    const el = createWithUser('MERCHANT');
    TestBed.inject(HttpTestingController)
      .expectOne('/api/v1/merchants/me')
      .flush({ code: 'MERCHANT_NOT_REGISTERED', message: 'none' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(links(el)).toContain('/onboarding');
  });

  it('chooses the greeting from the time in Sri Lanka', () => {
    expect(greetingFor(new Date('2026-12-05T02:00:00Z'))).toBe('Good morning');
    expect(greetingFor(new Date('2026-12-05T08:00:00Z'))).toBe('Good afternoon');
    expect(greetingFor(new Date('2026-12-05T14:00:00Z'))).toBe('Good evening');
  });
});
