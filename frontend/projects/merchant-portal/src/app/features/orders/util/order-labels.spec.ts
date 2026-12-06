import { ORDER_SOURCE_LABELS, orderTypeLabel } from './order-labels';

describe('order labels', () => {
  it('names a sandbox order a test order', () => {
    expect(orderTypeLabel(true)).toBe('Test order');
    expect(orderTypeLabel(false)).toBe('Live order');
  });

  it('says in words how an order was created', () => {
    expect(ORDER_SOURCE_LABELS.API).toBe('Created through the API');
    expect(ORDER_SOURCE_LABELS.PORTAL).toBe('Created in this portal');
    expect(ORDER_SOURCE_LABELS.BULK).toBe('Bulk upload');
  });
});
