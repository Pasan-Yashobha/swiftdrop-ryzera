import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CredentialApi } from '../../../core/api/credential.api';
import { AppError, toAppError } from '../../../core/http/app-error';
import {
  CredentialEnvironment,
  OAUTH_SCOPES,
  OAuthClient,
  OAuthScope,
} from '../../../core/models/credential.model';
import { focusFirstInvalid } from '../../../shared/forms/focus-first-invalid';
import { noControlCharacters, notBlank } from '../../../shared/forms/validators';
import { WhenPipe } from '../../../shared/pipes/when.pipe';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { CopyButton } from '../../../shared/ui/copy-button/copy-button';
import { EmptyState } from '../../../shared/ui/empty-state/empty-state';
import { FieldControl, FormField } from '../../../shared/ui/form-field/form-field';
import { Icon } from '../../../shared/ui/icon/icon';
import { SecretOnceDialog } from '../../../shared/ui/secret-once-dialog/secret-once-dialog';
import { Skeleton } from '../../../shared/ui/spinner/skeleton';
import { StatusBadge } from '../../../shared/ui/status-badge/status-badge';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { focusAfterRender } from '../../../shared/util/focus';
import { DeveloperError } from '../shared/developer-error';
import { countActive, MAX_ACTIVE_CREDENTIALS } from './credential-format';
import { EnvironmentBadge } from './environment-badge';
import { ENVIRONMENT_OPTIONS } from './environment-options';

export interface ScopeDescription {
  /** What the scope allows, in words, for example "Create orders". */
  title: string;
  text: string;
}

export const SCOPE_DESCRIPTIONS: Readonly<Record<OAuthScope, ScopeDescription>> = {
  'orders:write': {
    title: 'Create orders',
    text: 'Book deliveries, and move test orders along with the sandbox endpoint.',
  },
  'orders:read': {
    title: 'Read orders',
    text: 'Look up one order or list your orders and their status.',
  },
};

/** Lists, creates, rotates and revokes OAuth2 client-credentials clients. The client secret is shown once. */
@Component({
  selector: 'app-oauth-clients-section',
  imports: [
    ReactiveFormsModule,
    WhenPipe,
    ConfirmDialog,
    CopyButton,
    EmptyState,
    FormField,
    FieldControl,
    Icon,
    SecretOnceDialog,
    Skeleton,
    StatusBadge,
    DeveloperError,
    EnvironmentBadge,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './oauth-clients-section.html',
  styleUrls: ['../shared/developers.css', './credentials.css', '../../../shared/ui/dialog.css'],
})
export class OAuthClientsSection {
  protected readonly maxActive = MAX_ACTIVE_CREDENTIALS;
  protected readonly environments = ENVIRONMENT_OPTIONS;
  protected readonly scopeOptions = OAUTH_SCOPES.map((scope) => ({
    value: scope,
    ...SCOPE_DESCRIPTIONS[scope],
  }));
  protected readonly clients = signal<OAuthClient[] | null>(null);
  protected readonly loadError = signal<AppError | null>(null);
  protected readonly actionError = signal<AppError | null>(null);
  protected readonly createError = signal<AppError | null>(null);
  protected readonly creating = signal(false);
  /** The client a rotate or revoke request is running for. */
  protected readonly busyClientId = signal<string | null>(null);

  protected readonly form = new FormGroup({
    label: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, Validators.maxLength(100), noControlCharacters],
    }),
    environment: new FormControl<CredentialEnvironment>('TEST', { nonNullable: true }),
    scopes: new FormControl<OAuthScope[]>([...OAUTH_SCOPES], {
      nonNullable: true,
      validators: Validators.required,
    }),
  });

  private readonly selectedScopes = toSignal(this.form.controls.scopes.valueChanges, {
    initialValue: this.form.controls.scopes.value,
  });
  protected readonly activeCount = computed(() => countActive(this.clients() ?? []));
  protected readonly limitReached = computed(() => this.activeCount() >= this.maxActive);

  private readonly api = inject(CredentialApi);
  private readonly toasts = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly createDialog = viewChild.required<ElementRef<HTMLDialogElement>>('createDialog');
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly secretDialog = viewChild.required(SecretOnceDialog);
  private readonly confirmDialog = viewChild.required(ConfirmDialog);

  constructor() {
    this.load();
  }

  /** Scopes in words for the list, for example "Create orders, Read orders". */
  protected scopeTitles(scopes: readonly OAuthScope[]): string[] {
    return OAUTH_SCOPES.filter((scope) => scopes.includes(scope)).map(
      (scope) => SCOPE_DESCRIPTIONS[scope].title,
    );
  }

  /** Opens the create dialog with an empty name and both scopes; the environment is kept from last time. */
  protected openCreate(): void {
    this.createError.set(null);
    this.form.reset({
      label: '',
      environment: this.form.controls.environment.value,
      scopes: [...OAUTH_SCOPES],
    });
    const dialog = this.createDialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
    this.nameInput()?.nativeElement.focus();
  }

  protected closeCreate(): void {
    this.createDialog().nativeElement.close();
  }

  protected isScopeSelected(scope: OAuthScope): boolean {
    return this.selectedScopes().includes(scope);
  }

  protected toggleScope(scope: OAuthScope, selected: boolean): void {
    const control = this.form.controls.scopes;
    const current = control.value;
    control.setValue(
      OAUTH_SCOPES.filter((candidate) =>
        candidate === scope ? selected : current.includes(candidate),
      ),
    );
    control.markAsTouched();
  }

  protected load(): void {
    this.loadError.set(null);
    this.api.listOAuthClients().subscribe({
      next: (clients) => this.clients.set(clients),
      error: (error: unknown) => this.loadError.set(toAppError(error)),
    });
  }

  protected create(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.createDialog().nativeElement);
      return;
    }
    const { label, environment, scopes } = this.form.getRawValue();
    this.creating.set(true);
    this.createError.set(null);
    this.api.createOAuthClient({ label: label.trim(), environment, scopes }).subscribe({
      next: (created) => {
        this.creating.set(false);
        this.form.reset({ label: '', environment, scopes: [...OAUTH_SCOPES] });
        this.closeCreate();
        this.load();
        void this.secretDialog().reveal({
          title: 'OAuth client created',
          label: 'client secret',
          secret: created.clientSecret,
          description: `Your client ID is ${created.clientId}. Use it with this secret to request access tokens. The client ID stays in the list; the secret is shown only here.`,
        });
      },
      error: (error: unknown) => {
        this.creating.set(false);
        this.createError.set(toAppError(error));
      },
    });
  }

  protected async rotateSecret(client: OAuthClient): Promise<void> {
    const confirmed = await this.confirmDialog().ask({
      title: `Rotate the secret of "${client.label}"?`,
      message:
        'The current secret stops working immediately: apps using it cannot request new tokens until you give them the new secret. Tokens they already have keep working until they expire, within the hour.',
      confirmLabel: 'Rotate secret',
    });
    if (!confirmed) {
      return;
    }
    this.busyClientId.set(client.id);
    this.actionError.set(null);
    this.api.rotateOAuthClientSecret(client.id).subscribe({
      next: (rotated) => {
        this.busyClientId.set(null);
        void this.secretDialog().reveal({
          title: 'Client secret rotated',
          label: 'client secret',
          secret: rotated.clientSecret,
          description: 'The previous secret no longer works. Update your apps with this one now.',
        });
      },
      error: (error: unknown) => {
        this.busyClientId.set(null);
        this.actionError.set(toAppError(error));
      },
    });
  }

  protected async revoke(client: OAuthClient): Promise<void> {
    const confirmed = await this.confirmDialog().ask({
      title: `Revoke "${client.label}"?`,
      message:
        'Apps using this client will stop working straight away: it can no longer request tokens and the tokens it already has are refused. This cannot be undone.',
      confirmLabel: 'Revoke client',
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    this.busyClientId.set(client.id);
    this.actionError.set(null);
    this.api.revokeOAuthClient(client.id).subscribe({
      next: () => {
        this.busyClientId.set(null);
        this.toasts.success(`Client "${client.label}" revoked.`);
        this.load();
        // The row's buttons are gone, so keyboard users continue from the section heading.
        focusAfterRender(this.injector, () => this.heading()?.nativeElement);
      },
      error: (error: unknown) => {
        this.busyClientId.set(null);
        this.actionError.set(toAppError(error));
      },
    });
  }
}
