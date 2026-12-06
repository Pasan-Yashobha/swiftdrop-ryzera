import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { errorInterceptor } from '../../core/http/error.interceptor';
import { ServiceHealth } from '../../core/models/system.model';
import { buttonByText, element } from '../../core/testing/dom';
import { aServiceHealth } from '../../core/testing/platform-test-data';
import { SystemStatusPage } from './system-status.page';

const URL = '/api/v1/admin/system/health';

describe('SystemStatusPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const healthRequest = () => http.expectOne((r) => r.url === URL && r.method === 'GET');

  function create(services: ServiceHealth[]): ComponentFixture<SystemStatusPage> {
    const fixture = TestBed.createComponent(SystemStatusPage);
    fixture.detectChanges();
    healthRequest().flush(services);
    fixture.detectChanges();
    return fixture;
  }

  function parts(fixture: ComponentFixture<SystemStatusPage>): HTMLElement[] {
    return Array.from(element(fixture).querySelectorAll<HTMLElement>('.part'));
  }

  it('shows every part of the platform by its human name, with its state and speed', () => {
    const fixture = create([
      aServiceHealth({ service: 'audit', status: 'UP', responseMs: 8 }),
      aServiceHealth({ service: 'identity', status: 'UP', responseMs: 12 }),
    ]);

    const items = parts(fixture);
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Audit log');
    expect(items[0].textContent).toContain('Working');
    expect(items[0].textContent).toContain('Answered in 8 ms');
    expect(items[1].textContent).toContain('Sign-in and accounts');
    const text = element(fixture).textContent ?? '';
    expect(text).toContain('Everything is working');
    expect(text).toContain('2 of 2 parts are working');
    expect(text).toContain('Last checked at');
    expect(text).not.toMatch(/identity|audit\b|\bUP\b/);
  });

  it('puts a part that is down first and says how many need attention', () => {
    const fixture = create([
      aServiceHealth({ service: 'identity' }),
      aServiceHealth({ service: 'audit', status: 'DOWN', responseMs: 2000 }),
      aServiceHealth({ service: 'merchant' }),
    ]);

    const items = parts(fixture);
    expect(items[0].classList).toContain('part--down');
    expect(items[0].textContent).toContain('Audit log');
    expect(items[0].textContent).toContain('Not responding');
    expect(items[0].textContent).toContain('No answer');
    expect(items[1].classList).not.toContain('part--down');
    expect(element(fixture).textContent).toContain('1 part needs attention');
    expect(element(fixture).textContent).toContain('2 of 3 parts are working');
    expect(element(fixture).querySelector('.overview--bad')).not.toBeNull();
  });

  it('says so when the check lists no part of the platform', () => {
    const fixture = create([]);

    expect(element(fixture).textContent).toContain('Nothing to report yet');
    expect(parts(fixture).length).toBe(0);
  });

  it('checks again when asked', () => {
    const fixture = create([aServiceHealth()]);

    buttonByText(fixture, 'Check now').click();
    healthRequest().flush([aServiceHealth({ service: 'identity', status: 'DOWN' })]);
    fixture.detectChanges();

    expect(parts(fixture)[0].textContent).toContain('Not responding');
  });

  it('shows a message and a Try again button when the check fails', () => {
    const fixture = TestBed.createComponent(SystemStatusPage);
    fixture.detectChanges();
    healthRequest().flush({ message: 'Boom' }, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();

    expect(element(fixture).querySelector('app-error-alert [role="alert"]')).not.toBeNull();

    buttonByText(fixture, 'Try again').click();
    healthRequest().flush([aServiceHealth()]);
    fixture.detectChanges();

    expect(parts(fixture).length).toBe(1);
  });
});
