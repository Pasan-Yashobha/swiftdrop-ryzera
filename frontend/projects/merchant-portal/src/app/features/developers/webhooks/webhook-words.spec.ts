import { WEBHOOK_EVENT_TYPES } from '../../../core/models/webhook.model';
import {
  deliveryOutcome,
  describeLastTest,
  describeTestResult,
  EVENT_PRESENTATIONS,
  eventTitle,
  explainDeliveryError,
  explainTestFailure,
  formatDuration,
} from './webhook-words';

describe('webhook words', () => {
  describe('eventTitle', () => {
    it('has a title and a sentence for every event the backend sends', () => {
      for (const type of WEBHOOK_EVENT_TYPES) {
        const presentation = EVENT_PRESENTATIONS[type];
        expect(presentation.title).toMatch(/^[A-Z]/);
        expect(presentation.text).toMatch(/^[A-Z].*\.$/);
        expect(eventTitle(type)).toBe(presentation.title);
      }
    });

    it('names the test event and turns unknown types into words', () => {
      expect(eventTitle('webhook.test')).toBe('Test event');
      expect(eventTitle('parcel.status.assigned')).toBe('Assigned');
      expect(eventTitle('parcel.label_printed')).toBe('Label printed');
    });
  });

  describe('formatDuration', () => {
    it('uses milliseconds below a second and seconds above', () => {
      expect(formatDuration(480)).toBe('480 ms');
      expect(formatDuration(1000)).toBe('1 second');
      expect(formatDuration(5000)).toBe('5 seconds');
      expect(formatDuration(1240)).toBe('1.2 seconds');
      expect(formatDuration(null)).toBe('');
    });
  });

  describe('explainTestFailure', () => {
    it('turns each reason the backend records into a sentence that says what to check', () => {
      expect(explainTestFailure('timeout', null)).toContain('did not answer within 5 seconds');
      expect(explainTestFailure('TLS handshake failed', null)).toContain('HTTPS certificate');
      expect(explainTestFailure('connection failed', null)).toContain('could not connect');
      expect(explainTestFailure('url rejected', null)).toContain('public https:// address');
      expect(explainTestFailure('interrupted', null)).toContain('Send it again');
      expect(explainTestFailure('unexpected redirect (301)', 301)).toContain('redirect');
      expect(explainTestFailure('unexpected status (500)', 500)).toContain('not with a 2xx status');
    });

    it('never shows a raw technical reason', () => {
      for (const reason of ['timeout', 'connection failed', 'unexpected status (404)', 'weird']) {
        const sentence = explainTestFailure(reason, null);
        expect(sentence).toMatch(/^[A-Z].*\.$/);
        expect(sentence).not.toContain(reason);
      }
    });
  });

  describe('describeTestResult', () => {
    it('describes a delivered test', () => {
      expect(
        describeTestResult({ delivered: true, httpStatus: 200, durationMs: 123, error: null }),
      ).toEqual({
        delivered: true,
        headline: 'Delivered',
        httpStatus: 200,
        duration: '123 ms',
        advice: null,
      });
    });

    it('describes a test that timed out', () => {
      const outcome = describeTestResult({
        delivered: false,
        httpStatus: null,
        durationMs: 5000,
        error: 'timeout',
      });
      expect(outcome.headline).toBe('Not delivered after 5 seconds');
      expect(outcome.httpStatus).toBeNull();
      expect(outcome.advice).toContain('Answer first, then do any slow work.');
    });
  });

  describe('describeLastTest', () => {
    it('reads the stored summary of a delivered test', () => {
      expect(describeLastTest('200 OK in 120 ms')).toEqual({
        delivered: true,
        label: 'Delivered',
        answer: '200 OK in 120 ms',
        advice: null,
      });
    });

    it('reads a test that got an error status', () => {
      const last = describeLastTest('500 Internal Server Error in 40 ms');
      expect(last?.delivered).toBeFalse();
      expect(last?.answer).toBe('500 Internal Server Error in 40 ms');
      expect(last?.advice).toContain('2xx');
    });

    it('reads a test that got no answer', () => {
      const last = describeLastTest('failed: connection failed');
      expect(last?.delivered).toBeFalse();
      expect(last?.label).toBe('Not delivered');
      expect(last?.answer).toBeNull();
      expect(last?.advice).toContain('could not connect');
    });

    it('returns nothing when there was no test', () => {
      expect(describeLastTest(null)).toBeNull();
      expect(describeLastTest('  ')).toBeNull();
    });
  });

  describe('deliveryOutcome', () => {
    it('gives every delivery status words, a tone and a symbol', () => {
      expect(deliveryOutcome('DELIVERED')).toEqual({ label: 'Delivered', tone: 'success', symbol: '✓' });
      expect(deliveryOutcome('FAILED').tone).toBe('danger');
      expect(deliveryOutcome('RETRYING').label).toBe('Retrying');
      expect(deliveryOutcome('PENDING').label).toBe('Waiting to send');
      expect(deliveryOutcome('SOMETHING_NEW').label).toBe('Something new');
    });
  });

  describe('explainDeliveryError', () => {
    it('explains the reasons the dispatcher records', () => {
      expect(explainDeliveryError('HTTP 500')).toBe('Your endpoint did not answer with a 2xx status.');
      expect(explainDeliveryError('timeout')).toBe('No answer within 5 seconds.');
      expect(explainDeliveryError('connection failed')).toBe('We could not connect to your endpoint.');
      expect(explainDeliveryError('TLS handshake failed')).toBe('The secure connection failed.');
      expect(explainDeliveryError('invalid webhook url')).toBe('The webhook address is not valid.');
      expect(explainDeliveryError('destination not allowed')).toContain('network we do not send to');
      expect(explainDeliveryError('unexpected redirect (HTTP 301)')).toContain('redirect');
      expect(explainDeliveryError(null)).toBeNull();
    });
  });
});
