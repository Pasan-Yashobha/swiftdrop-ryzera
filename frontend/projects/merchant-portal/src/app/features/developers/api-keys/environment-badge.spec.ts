import { TestBed } from '@angular/core/testing';
import { CredentialEnvironment } from '../../../core/models/credential.model';
import { EnvironmentBadge, environmentLabel } from './environment-badge';

describe('EnvironmentBadge', () => {
  function render(environment: CredentialEnvironment): HTMLElement {
    const fixture = TestBed.createComponent(EnvironmentBadge);
    fixture.componentRef.setInput('environment', environment);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('.env') as HTMLElement;
  }

  it('spells out Live with an icon and the production styling', () => {
    const badge = render('LIVE');

    expect(badge.textContent?.trim()).toBe('Live');
    expect(badge.querySelector('app-icon')).not.toBeNull();
    expect(badge.classList).toContain('env--live');
  });

  it('spells out Test with an icon and without the production styling', () => {
    const badge = render('TEST');

    expect(badge.textContent?.trim()).toBe('Test');
    expect(badge.querySelector('app-icon')).not.toBeNull();
    expect(badge.classList).not.toContain('env--live');
  });

  it('never shows the raw enum value', () => {
    expect(render('LIVE').textContent).not.toContain('LIVE');
    expect(render('TEST').textContent).not.toContain('TEST');
    expect(environmentLabel('TEST')).toBe('Test');
  });
});
