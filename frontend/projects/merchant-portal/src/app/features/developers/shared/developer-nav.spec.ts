import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { DEVELOPER_LINKS, DeveloperNav } from './developer-nav';

@Component({ imports: [DeveloperNav], template: '<app-developer-nav />' })
class Host {}

describe('DeveloperNav', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'developers/keys', component: Host },
          { path: 'developers/webhooks', component: Host },
          { path: 'developers/docs', component: Host },
        ]),
      ],
    });
  });

  async function at(url: string): Promise<HTMLElement> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    harness.detectChanges();
    return harness.routeNativeElement as HTMLElement;
  }

  it('links to the three developer pages on the shared tabs', async () => {
    const root = await at('/developers/keys');

    const nav = root.querySelector('nav') as HTMLElement;
    expect(nav.getAttribute('aria-label')).toBe('Developer tools');
    expect(nav.classList).toContain('tabs');
    const links = Array.from(nav.querySelectorAll('a'));
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'API keys',
      'Webhooks',
      'Documentation',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      DEVELOPER_LINKS.map((link) => link.path),
    );
    links.forEach((link) => expect(link.classList).toContain('tabs__tab'));
  });

  for (const link of DEVELOPER_LINKS) {
    it(`marks ${link.label} as the current page only on its own route`, async () => {
      const root = await at(link.path);

      const current = Array.from(root.querySelectorAll('nav a[aria-current="page"]'));
      expect(current.length).toBe(1);
      expect(current[0].textContent?.trim()).toBe(link.label);
    });
  }

  it('marks the page as current on a deeper address too', async () => {
    const root = await at('/developers/docs#errors');

    expect(root.querySelector('nav a[aria-current="page"]')?.textContent?.trim()).toBe(
      'Documentation',
    );
  });
});
