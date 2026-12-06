import { AuditLog } from '../../core/models/audit.model';
import { AdminUser } from '../../core/models/user.model';
import { humanize } from '../../shared/util/format';
import { entityTypeLabel, roleLabel } from '../../shared/util/labels';

/** Account names by id, so the audit log can say who did something instead of printing an id. */
export type PeopleDirectory = ReadonlyMap<string, AdminUser>;

export interface PersonLine {
  name: string;
  /** A quieter second line: the e-mail address, or why there is no name. */
  sub: string | null;
}

const ID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-|^[a-z]+-\d+$/i;

/** True for values that are references, not facts a person reads (ids of users, merchants, parcels). */
export function isReference(key: string, value: string): boolean {
  return /(Id|By)$/.test(key) || ID_LIKE.test(value);
}

/** Who did it: the account's name and e-mail when we know it. */
export function actorLine(entry: AuditLog, people: PeopleDirectory): PersonLine {
  if (!entry.actorId) {
    return { name: 'Not recorded', sub: entry.actorRole ? roleLabel(entry.actorRole) : null };
  }
  const person = people.get(entry.actorId);
  if (person) {
    return { name: person.fullName, sub: person.email };
  }
  return {
    name: entry.actorRole ? withArticle(roleLabel(entry.actorRole).toLowerCase()) : 'An account',
    sub: 'Not in the account list',
  };
}

/** What it concerned, in words: a business name, a person, or the kind of record. */
export function subjectLine(entry: AuditLog, people: PeopleDirectory): PersonLine {
  const details = entry.details ?? {};
  const kind = entityTypeLabel(entry.entityType) || 'Record';
  if (details['businessName']) {
    return { name: details['businessName'], sub: kind };
  }
  if (entry.entityType === 'USER' && entry.entityId) {
    const person = people.get(entry.entityId);
    const role = details['role'] ? `${roleLabel(details['role'])} account` : 'Account';
    return person ? { name: person.fullName, sub: role } : { name: role, sub: null };
  }
  if (entry.entityType === 'PARCEL' && details['courierId']) {
    const rider = people.get(details['courierId']);
    return { name: 'A parcel', sub: rider ? `Rider: ${rider.fullName}` : null };
  }
  return { name: withArticle(kind.toLowerCase()), sub: null };
}

export interface AuditFact {
  label: string;
  value: string;
}

/**
 * The stored details split in two: facts a person can read (with names for the account references we know), and
 * the remaining references, which only belong under Technical details.
 */
export function splitDetails(
  details: Record<string, string> | null,
  people: PeopleDirectory,
): { facts: AuditFact[]; references: AuditFact[] } {
  const facts: AuditFact[] = [];
  const references: AuditFact[] = [];
  for (const [key, value] of Object.entries(details ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    const label = humanize(key.replace(/([a-z])([A-Z])/g, '$1 $2'));
    if (isReference(key, value)) {
      const person = people.get(value);
      if (person) {
        facts.push({ label: label.replace(/ id$/i, ''), value: person.fullName });
      }
      references.push({ label, value });
    } else {
      const readable = key === 'role' ? roleLabel(value) : /^[A-Z_]+$/.test(value) ? humanize(value) : value;
      facts.push({ label, value: readable });
    }
  }
  return { facts, references };
}

/** `merchant` to `A merchant`, `administrator` to `An administrator`. */
function withArticle(word: string): string {
  return `${/^[aeiou]/i.test(word) ? 'An' : 'A'} ${word}`;
}
