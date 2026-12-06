import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CopyButton } from '../../../shared/ui/copy-button/copy-button';

/**
 * A titled, copyable code sample on the shared dark `.code-block`. Long lines scroll inside the block, never the page;
 * the `<pre>` is focusable so keyboard users can scroll it too. Marked `data-technical`: code samples legitimately show
 * the API address, headers and sample ids.
 */
@Component({
  selector: 'app-code-block',
  imports: [CopyButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="sample" data-technical>
      <figcaption class="sample__bar">
        <span class="sample__title">{{ title() }}</span>
        <app-copy-button [value]="code()" />
      </figcaption>
      <pre class="code-block sample__body" data-technical tabindex="0" [attr.aria-label]="title()"><code>{{ code() }}</code></pre>
    </figure>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .sample {
      margin: 0;
      min-width: 0;
      background: var(--sd-ink);
    }
    .sample__bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      min-height: 3rem;
      padding: var(--space-1) var(--space-2) var(--space-1) var(--space-4);
      border-bottom: 1px solid var(--sd-on-dark-line);
      background: var(--sd-ink-2);
      color: var(--sd-on-dark-muted);
      font-size: var(--text-sm);
    }
    .sample__bar app-copy-button {
      min-height: 2.75rem;
    }
    .sample__title {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sample__body {
      max-height: 32rem;
      overflow: auto;
      white-space: pre;
      tab-size: 2;
    }
    .sample__body:focus-visible {
      outline: 2px solid var(--sd-white);
      outline-offset: -4px;
    }
  `,
})
export class CodeBlock {
  readonly title = input.required<string>();
  readonly code = input.required<string>();
}
