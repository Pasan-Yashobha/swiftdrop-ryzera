import { ToolTrace } from '../../core/models/assistant.model';
import { toolLabel, toolNote } from './tool-label';

const call = (tool: string, failed = false): ToolTrace => ({ tool, arguments: { weightKg: 2 }, failed });

describe('toolLabel', () => {
  it('describes each known lookup in plain words', () => {
    expect(toolLabel('track_parcel')).toBe('Checked live tracking');
    expect(toolLabel('estimate_fee')).toBe('Calculated from current prices');
    expect(toolLabel('get_history')).toBe('Looked up your recent parcels');
    expect(toolLabel('list_zones')).toBe('Checked the delivery areas');
  });

  it('has no words for an unknown tool', () => {
    expect(toolLabel('list_open_tickets')).toBeNull();
  });
});

describe('toolNote', () => {
  it('is empty when nothing was looked up', () => {
    expect(toolNote([])).toBeNull();
    expect(toolNote(null)).toBeNull();
    expect(toolNote(undefined)).toBeNull();
  });

  it('names a single lookup', () => {
    expect(toolNote([call('estimate_fee')])).toBe('Calculated from current prices');
  });

  it('joins different lookups into one line and skips repeats', () => {
    expect(toolNote([call('list_zones'), call('estimate_fee'), call('estimate_fee')])).toBe(
      'Checked the delivery areas, calculated from current prices',
    );
  });

  it('says nothing when any lookup failed', () => {
    expect(toolNote([call('track_parcel'), call('get_history', true)])).toBeNull();
  });

  it('never shows an internal tool name', () => {
    expect(toolNote([call('list_open_tickets')])).toBeNull();
    expect(toolNote([call('list_open_tickets'), call('track_parcel')])).toBe('Checked live tracking');
  });
});
