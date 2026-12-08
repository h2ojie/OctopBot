import { describeActionUrl, isHttpUrl, mailtoUrl } from '../safe-url';

describe('isHttpUrl', () => {
  it('accepts ordinary web links', () => {
    expect(isHttpUrl('https://example.com/path')).toBe(true);
    expect(isHttpUrl('http://192.168.0.1:8080')).toBe(true);
  });

  it('rejects non-http schemes and garbage', () => {
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('mailto:a@b.c')).toBe(false);
    expect(isHttpUrl('octopbot://chat/hi')).toBe(false);
    expect(isHttpUrl('not a url')).toBe(false);
  });
});

describe('describeActionUrl', () => {
  it('decodes the recipient of a call', () => {
    expect(describeActionUrl('tel:%2B10%20555%200100')).toBe('+10 555 0100');
  });

  it('puts the message body on its own line', () => {
    expect(describeActionUrl('sms:10086?body=%E4%BD%A0%E5%A5%BD')).toBe('10086\n你好');
  });

  it('shows the address, subject and body of an email', () => {
    expect(
      describeActionUrl('mailto:someone%40example.com?subject=Weekly%20notes&body=See%20you'),
    ).toBe('someone@example.com\nWeekly notes\nSee you');
  });

  it('keeps malformed percent-encoding readable instead of throwing', () => {
    expect(describeActionUrl('tel:%E4')).toBe('%E4');
  });
});

describe('mailtoUrl', () => {
  it('percent-encodes spaces and plus signs instead of writing +', () => {
    expect(mailtoUrl({ to: 'a@b.c', subject: 'Weekly report', body: '1 + 1 = 2' })).toBe(
      'mailto:a%40b.c?subject=Weekly%20report&body=1%20%2B%201%20%3D%202',
    );
  });

  it('omits empty fields', () => {
    expect(mailtoUrl({ to: 'a@b.c' })).toBe('mailto:a%40b.c');
    expect(mailtoUrl({ to: 'a@b.c', body: 'hi' })).toBe('mailto:a%40b.c?body=hi');
  });

  it('round-trips through the confirmation text', () => {
    const url = mailtoUrl({ to: 'a@b.c', subject: 'Hello there', body: 'a+b' });
    expect(describeActionUrl(url)).toBe('a@b.c\nHello there\na+b');
  });
});
