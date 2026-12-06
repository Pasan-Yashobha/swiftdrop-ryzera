/** Column names of the bulk CSV template (header row) in the words the order form uses. */
export const BULK_COLUMN_LABELS: Readonly<Record<string, string>> = {
  externalRef: 'Your reference',
  recipientName: 'Recipient name',
  recipientPhone: 'Recipient phone',
  pickupAddress: 'Pick-up address',
  pickupCity: 'Pick-up city',
  pickupPostalCode: 'Pick-up postal code',
  dropoffAddress: 'Drop-off address',
  dropoffCity: 'Drop-off city',
  dropoffPostalCode: 'Drop-off postal code',
  weightKg: 'Weight',
  size: 'Size',
  description: 'Description',
  notes: 'Notes',
};

export interface RowMessage {
  /** The template column the problem is in, when the server named one. */
  column: string | null;
  /** The problem as a sentence: "Drop-off city must not be blank." */
  text: string;
}

/**
 * Turns a server row error such as "dropoffCity: must not be blank" into "Drop-off city must not be blank.",
 * keeping the column name so the merchant can find the cell. Other messages are returned as sentences.
 */
export function describeRowError(message: string): RowMessage {
  const match = /^([A-Za-z]+): (.+)$/.exec(message.trim());
  const label = match ? BULK_COLUMN_LABELS[match[1]] : undefined;
  if (match && label) {
    return { column: match[1], text: sentence(`${label} ${match[2]}`) };
  }
  return { column: null, text: sentence(message.trim()) };
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}
