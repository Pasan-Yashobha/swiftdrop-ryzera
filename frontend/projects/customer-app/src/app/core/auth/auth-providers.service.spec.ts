import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthProvidersService } from './auth-providers.service';

describe('AuthProvidersService', () => {
  let service: AuthProvidersService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AuthProvidersService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('offers Google only after the server said so, and asks once', () => {
    expect(service.google()).toBeFalse();
    service.load();
    service.load();
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    expect(service.google()).toBeTrue();
  });

  it('treats a failed call as "no Google" and asks again next time', () => {
    service.load();
    http.expectOne('/api/v1/auth/providers').error(new ProgressEvent('error'));
    expect(service.google()).toBeFalse();

    service.load();
    http.expectOne('/api/v1/auth/providers').flush({ google: false });
    expect(service.google()).toBeFalse();
  });

  it('builds the full-page address that returns to the customer app', () => {
    expect(service.googleSignInUrl()).toBe('/api/v1/auth/google?app=customer');
    expect(service.googleSignInUrl(true)).toBe('/api/v1/auth/google?app=customer&role=CUSTOMER');
  });
});
