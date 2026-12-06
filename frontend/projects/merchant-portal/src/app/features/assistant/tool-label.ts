import { ToolTrace } from '../../core/models/assistant.model';

const LABELS: Readonly<Record<string, string>> = {
  track_parcel: 'Checked live tracking',
  estimate_fee: 'Calculated from current prices',
  get_history: 'Looked up your recent parcels',
  list_zones: 'Checked the delivery areas',
};

/** What one lookup did, in words; `null` for a tool this screen does not know (its name is never shown). */
export function toolLabel(tool: string): string | null {
  return LABELS[tool] ?? null;
}

/**
 * The quiet line under a reply that says where the answer came from, e.g. "Checked live tracking". Nothing when no
 * lookup ran or one of them failed (the reply itself explains that), and never tool names, arguments or JSON.
 */
export function toolNote(calls: readonly ToolTrace[] | null | undefined): string | null {
  if (!calls?.length || calls.some((call) => call.failed)) {
    return null;
  }
  const labels = [
    ...new Set(calls.map((call) => toolLabel(call.tool)).filter((label) => label !== null)),
  ];
  if (!labels.length) {
    return null;
  }
  return labels
    .map((label, index) => (index === 0 ? label : label.charAt(0).toLowerCase() + label.slice(1)))
    .join(', ');
}
