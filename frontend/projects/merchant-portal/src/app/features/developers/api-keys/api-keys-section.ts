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
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CredentialApi } from '../../../core/api/credential.api';
import { AppError, toAppError } from '../../../core/http/app-error';
import { ApiKey, CredentialEnvironment } from '../../../core/models/credential.model';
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
import { countActive, describeExpiry, MAX_ACTIVE_CREDENTIALS } from './credential-format';
import { EnvironmentBadge } from './environment-badge';
import { ENVIRONMENT_OPTIONS } from './environment-options';
import { RotateKeyDialog } from './rotate-key-dialog';

interface KeyRow {
  key: ApiKey;
  /** `Stops working in 23 hours` while the key is in a rotation grace period. */
  expiry: string | null;
  canRotate: boolean;
}

/** Lists, creates, rotates and revokes the merchant's API keys. Secrets only ever live in the one-time dialog. */
@Component({
  selector: 'app-api-keys-section',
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
    RotateKeyDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './api-keys-section.html',
  styleUrls: ['../shared/developers.css', './credentials.css', '../../../shared/ui/dialog.css'],
})
export class ApiKeysSection {
  protected readonly maxActive = MAX_ACTIVE_CREDENTIALS;
  protected readonly environments = ENVIRONMENT_OPTIONS;
  protected readonly keys = signal<ApiKey[] | null>(null);
  protected readonly loadError = signal<AppError | null>(null);
  protected readonly actionError = signal<AppError | null>(null);
  protected readonly createError = signal<AppError | null>(null);
  protected readonly creating = signal(false);
  /** The key a rotate or revoke request is running for. */
  protected readonly busyKeyId = signal<string | null>(null);

  protected readonly form = new FormGroup({
    label: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, Validators.maxLength(100), noControlCharacters],
    }),
    environment: new FormControl<CredentialEnvironment>('TEST', { nonNullable: true }),
  });

  protected readonly activeCount = computed(() => countActive(this.keys() ?? []));
  protected readonly limitReached = computed(() => this.activeCount() >= this.maxActive);
  protected readonly rows = computed<KeyRow[]>(() =>
    (this.keys() ?? []).map((key) => ({
      key,
      expiry: describeExpiry(key.expiresAt),
      canRotate: key.status === 'ACTIVE' && key.expiresAt === null,
    })),
  );

  private readonly api = inject(CredentialApi);
  private readonly toasts = inject(ToastService);
  private readonly injector = inject(Injector);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly createDialog = viewChild.required<ElementRef<HTMLDialogElement>>('createDialog');
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly secretDialog = viewChild.required(SecretOnceDialog);
  private readonly confirmDialog = viewChild.required(ConfirmDialog);
  private readonly rotateDialog = viewChild.required(RotateKeyDialog);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loadError.set(null);
    this.api.listApiKeys().subscribe({
      next: (keys) => this.keys.set(keys),
      error: (error: unknown) => this.loadError.set(toAppError(error)),
    });
  }

  /** Opens the create dialog with an empty name; the environment choice is kept from last time. */
  protected openCreate(): void {
    this.createError.set(null);
    this.form.reset({ label: '', environment: this.form.controls.environment.value });
    const dialog = this.createDialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
    this.nameInput()?.nativeElement.focus();
  }

  protected closeCreate(): void {
    this.createDialog().nativeElement.close();
  }

  protected create(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.createDialog().nativeElement);
      return;
    }
    const { label, environment } = this.form.getRawValue();
    this.creating.set(true);
    this.createError.set(null);
    this.api.createApiKey({ label: label.trim(), environment }).subscribe({
      next: (created) => {
        this.creating.set(false);
        this.form.reset({ label: '', environment });
        this.closeCreate();
        this.load();
        void this.secretDialog().reveal({
          title: `Your new ${environment === 'LIVE' ? 'live' : 'test'} key`,
          label: 'API key',
          secret: created.apiKey,
          description: `Send it in the X-API-Key header of your ${environment === 'LIVE' ? 'live' : 'test'} requests. We only keep a fingerprint of it, so nobody at SwiftDrop can show it to you again.`,
        });
      },
      error: (error: unknown) => {
        this.creating.set(false);
        this.createError.set(toAppError(error));
      },
    });
  }

  protected async rotate(key: ApiKey): Promise<void> {
    const graceHours = await this.rotateDialog().ask(key.label);
    if (graceHours === null) {
      return;
    }
    this.busyKeyId.set(key.id);
    this.actionError.set(null);
    this.api.rotateApiKey(key.id, { graceHours }).subscribe({
      next: (created) => {
        this.busyKeyId.set(null);
        this.load();
        void this.secretDialog().reveal({
          title: 'Key rotated',
          label: 'API key',
          secret: created.apiKey,
          description:
            graceHours === 0
              ? 'The previous key was revoked immediately. Put the new key in place now.'
              : `The previous key keeps working for ${graceHours} more ${graceHours === 1 ? 'hour' : 'hours'}. Switch your apps to the new key before then.`,
        });
      },
      error: (error: unknown) => {
        this.busyKeyId.set(null);
        this.actionError.set(toAppError(error));
      },
    });
  }

  protected async revoke(key: ApiKey): Promise<void> {
    const confirmed = await this.confirmDialog().ask({
      title: `Revoke "${key.label}"?`,
      message:
        'Apps still using this key will stop working straight away. This cannot be undone: if you need access again, create a new key.',
      confirmLabel: 'Revoke key',
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    this.busyKeyId.set(key.id);
    this.actionError.set(null);
    this.api.revokeApiKey(key.id).subscribe({
      next: () => {
        this.busyKeyId.set(null);
        this.toasts.success(`Key "${key.label}" revoked.`);
        this.load();
        // The row's buttons are gone, so keyboard users continue from the section heading.
        focusAfterRender(this.injector, () => this.heading()?.nativeElement);
      },
      error: (error: unknown) => {
        this.busyKeyId.set(null);
        this.actionError.set(toAppError(error));
      },
    });
  }
}
