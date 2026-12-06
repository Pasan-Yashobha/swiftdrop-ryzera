import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  signal,
  viewChild,
} from '@angular/core';
import { AuditLog } from '../../core/models/audit.model';
import { TechnicalDetails, TechnicalItem } from '../../shared/ui/technical-details/technical-details';
import { formatDateTime } from '../../shared/util/format';
import { auditActionLabel } from '../../shared/util/labels';
import { actorLine, PeopleDirectory, splitDetails, subjectLine } from './audit-people';

/**
 * Modal with everything stored about one audit record, in words: what happened, when, who did it, what it concerned
 * and the facts stored with it. References and the integrity hashes sit in a closed Technical details disclosure.
 * All content is rendered as text.
 */
@Component({
  selector: 'app-audit-detail-dialog',
  imports: [TechnicalDetails],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './audit-detail-dialog.html',
  styleUrls: ['../../shared/ui/dialog.css', './audit-detail-dialog.css'],
})
export class AuditDetailDialog {
  protected readonly entry = signal<AuditLog | null>(null);
  private readonly people = signal<PeopleDirectory>(new Map());

  protected readonly title = computed(() => auditActionLabel(this.entry()?.action));
  protected readonly who = computed(() => {
    const entry = this.entry();
    return entry ? actorLine(entry, this.people()) : null;
  });
  protected readonly subject = computed(() => {
    const entry = this.entry();
    return entry ? subjectLine(entry, this.people()) : null;
  });
  private readonly split = computed(() => splitDetails(this.entry()?.details ?? null, this.people()));
  protected readonly facts = computed(() => this.split().facts);
  protected readonly technical = computed<TechnicalItem[]>(() => {
    const entry = this.entry();
    if (!entry) {
      return [];
    }
    return [
      { label: 'Record number', value: String(entry.seq) },
      { label: 'Record reference', value: entry.id },
      { label: 'Done by account', value: entry.actorId },
      { label: 'Concerning reference', value: entry.entityId },
      ...this.split()
        .references.filter((item) => item.value !== entry.entityId && item.value !== entry.actorId)
        .map((item) => ({ label: item.label.replace(/ id$/i, ' reference'), value: item.value })),
      { label: 'Event reference', value: entry.eventId },
      { label: 'Request reference', value: entry.correlationId },
      { label: 'IP address', value: entry.ipAddress },
      { label: 'Previous record hash', value: entry.prevHash },
      { label: 'This record hash', value: entry.rowHash },
    ];
  });
  protected readonly dateTime = formatDateTime;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private returnFocusTo: HTMLElement | null = null;

  get isOpen(): boolean {
    return this.dialog().nativeElement.open;
  }

  open(entry: AuditLog, people: PeopleDirectory = new Map(), trigger: HTMLElement | null = null): void {
    this.returnFocusTo = trigger;
    this.people.set(people);
    this.entry.set(entry);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) {
      dialog.showModal();
    }
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** Fires for every way the dialog closes, including Escape. */
  protected onClosed(): void {
    this.entry.set(null);
    this.returnFocusTo?.focus();
    this.returnFocusTo = null;
  }
}
