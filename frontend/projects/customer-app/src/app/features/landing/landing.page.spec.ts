import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { LandingPage } from './landing.page';

describe('LandingPage', () => {
  let fixture: ComponentFixture<LandingPage>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LandingPage],
      providers: [provideRouter([])],
    }).compileComponents();
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.returnValue(Promise.resolve(true));
    fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
  });

  const el = () => fixture.nativeElement as HTMLElement;

  it('has one h1, the hero photo and the four cities', () => {
    expect(el().querySelectorAll('h1').length).toBe(1);
    expect(el().querySelector('.hero__media img')?.getAttribute('src')).toBe('img/photos/hero-rider.webp');
    for (const city of ['Colombo', 'Kandy', 'Galle', 'Jaffna']) {
      expect(el().textContent).toContain(city);
    }
  });

  it('switches tabs with a click and with the arrow keys', () => {
    const [track, price] = Array.from(el().querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(track.getAttribute('aria-selected')).toBe('true');
    expect((el().querySelector('#panel-price') as HTMLElement).hidden).toBeTrue();

    price.click();
    fixture.detectChanges();
    expect(price.getAttribute('aria-selected')).toBe('true');
    expect((el().querySelector('#panel-track') as HTMLElement).hidden).toBeTrue();

    price.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(track.getAttribute('aria-selected')).toBe('true');
  });

  it('sends the tracking number to the tracking page', () => {
    const input = el().querySelector('#landing-tracking') as HTMLInputElement;
    input.value = ' sd260916rnb0e ';
    input.dispatchEvent(new Event('input'));
    el().querySelector('#panel-track form')!.dispatchEvent(new Event('submit'));

    expect(router.navigate).toHaveBeenCalledWith(['/track'], { queryParams: { trackingNo: 'SD260916RNB0E' } });
  });

  it('asks for a tracking number when the field is empty', () => {
    el().querySelector('#panel-track form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Enter the tracking number from your booking');
  });

  it('hands the price choices to the booking form as query parameters', () => {
    const component = fixture.componentInstance;
    component['from'].set('Colombo');
    component['to'].set('Galle');
    component['weight'].set('1.5');
    component['service'].set('EXPRESS');
    el().querySelector('#panel-price form')!.dispatchEvent(new Event('submit'));

    expect(router.navigate).toHaveBeenCalledWith(['/book'], {
      queryParams: { from: 'Colombo', to: 'Galle', weight: 1.5, service: 'EXPRESS' },
    });
  });

  it('explains what is missing before asking for a price', () => {
    fixture.componentInstance['tab'].set('price');
    fixture.detectChanges();
    fixture.componentInstance['weight'].set('25');
    el().querySelector('#panel-price form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Choose where the rider collects the parcel.');
    expect(el().textContent).toContain('Enter a weight above 0 and up to 20 kg');
  });
});
