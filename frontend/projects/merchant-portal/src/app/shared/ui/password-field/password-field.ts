import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { FieldControl, FormField } from '../form-field/form-field';

/** Password input with a show / hide toggle, on top of <app-form-field> (label, hint, error). */
@Component({
  selector: 'app-password-field',
  imports: [ReactiveFormsModule, FormField, FieldControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-form-field [label]="label()" [control]="control()" [hint]="hint()" [messages]="messages()">
      <div class="password">
        <input
          appFieldControl
          class="input password__input"
          [type]="visible() ? 'text' : 'password'"
          [formControl]="control()"
          [autocomplete]="autocomplete()"
          [attr.placeholder]="placeholder() || null"
          autocapitalize="off"
          spellcheck="false"
        />
        <button
          type="button"
          class="password__toggle"
          [attr.aria-pressed]="visible()"
          (click)="visible.set(!visible())"
        >
          @if (visible()) {
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#eye-off" /></svg>
          } @else {
            <svg class="icon" aria-hidden="true"><use href="img/icons.svg#eye" /></svg>
          }
          <span class="visually-hidden">{{ visible() ? 'Hide' : 'Show' }} password</span>
        </button>
      </div>
    </app-form-field>
  `,
  styles: `
    .password {
      position: relative;
      display: flex;
    }
    .password__input {
      padding-right: 3.25rem;
    }
    .password__toggle {
      position: absolute;
      top: 0;
      right: 0;
      display: inline-grid;
      place-items: center;
      width: 3rem;
      height: 100%;
      min-height: 3rem;
      border: 0;
      background: transparent;
      color: var(--color-text-muted);
      cursor: pointer;
    }
    .password__toggle:hover {
      color: var(--sd-ink);
    }
    .password__toggle:focus-visible {
      outline-offset: -4px;
      box-shadow: none;
    }
  `,
})
export class PasswordField {
  readonly label = input('Password');
  readonly control = input.required<FormControl<string>>();
  readonly hint = input<string>();
  readonly messages = input<Readonly<Record<string, string>>>({});
  readonly autocomplete = input<'current-password' | 'new-password'>('current-password');
  /** An example, never the label. */
  readonly placeholder = input<string>();

  protected readonly visible = signal(false);
}
