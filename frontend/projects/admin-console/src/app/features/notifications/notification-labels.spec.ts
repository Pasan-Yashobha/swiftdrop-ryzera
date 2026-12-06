import {
  channelLabel,
  eventLabel,
  failureReason,
  fillSample,
  outcomeOf,
  placeholderProblems,
  placeholdersFor,
} from './notification-labels';

describe('notification labels', () => {
  it('turns event types, channels and outcomes into words', () => {
    expect(eventLabel('parcel.status.out_for_delivery')).toBe('Out for delivery');
    expect(eventLabel('merchant.rejected')).toBe('Business application declined');
    expect(eventLabel('parcel.status.rescheduled')).toBe('Rescheduled');
    expect(eventLabel('something.new_here')).toBe('Something new here');
    expect(channelLabel('SMS')).toBe('Text message');
    expect(channelLabel('EMAIL')).toBe('Email');
    expect(outcomeOf('FAILED')).toEqual({ label: 'Not sent', tone: 'danger', icon: 'circle-x' });
    expect(outcomeOf('SENT').icon).toBe('circle-check');
  });

  it('explains why a message was not sent without the raw error', () => {
    expect(failureReason('user has no phone number')).toContain('no mobile number');
    expect(failureReason('SMTP send failed (MailSendException)')).toBe('The email server could not be reached.');
    expect(failureReason('identity answered HTTP 503')).toContain('did not answer');
    expect(failureReason('weird')).toBe('The provider refused the message without a clear reason.');
    expect(failureReason(null)).toBe('');
  });

  it('knows the placeholders of each message and names the wrong or missing ones', () => {
    expect(placeholdersFor('parcel.status.failed')?.map((p) => p.name)).toContain('failureReason');
    expect(placeholdersFor('unknown.event')).toBeNull();
    expect(placeholderProblems('parcel.created', 'Booked {{trackingNo}}', 'Hi {{recipientName}}')).toEqual([]);
    expect(placeholderProblems('parcel.created', '', 'Hi {{name}}')).toEqual([
      '{{name}} is not filled in for this message. Use one of the placeholders listed below.',
      'Add {{trackingNo}} so the person knows which parcel this is about.',
    ]);
    expect(placeholderProblems('unknown.event', '', '{{anything}}')).toEqual([]);
  });

  it('fills a template with example values for the preview', () => {
    expect(fillSample('Hi {{ recipientName }}, {{trackingNo}} {{mystery}}')).toBe(
      'Hi Nimali Perera, SD2612051A2B3 {{mystery}}',
    );
  });
});
