import { mayAskForNotifications, NOTIFICATION_ASK_COOLDOWN_MS } from '../ask-cooldown';

const NOW = 1_800_000_000_000;

describe('mayAskForNotifications', () => {
  it('asks when the user never declined', () => {
    expect(mayAskForNotifications(null, NOW)).toBe(true);
  });

  it('stays quiet inside the cooldown', () => {
    expect(mayAskForNotifications(String(NOW - 1000), NOW)).toBe(false);
    expect(mayAskForNotifications(String(NOW - NOTIFICATION_ASK_COOLDOWN_MS + 1), NOW)).toBe(false);
  });

  it('asks again once the cooldown has passed', () => {
    expect(mayAskForNotifications(String(NOW - NOTIFICATION_ASK_COOLDOWN_MS), NOW)).toBe(true);
  });

  it('treats an unreadable value as never declined', () => {
    expect(mayAskForNotifications('garbage', NOW)).toBe(true);
    expect(mayAskForNotifications('0', NOW)).toBe(true);
  });

  it('uses a cooldown of about a month', () => {
    expect(NOTIFICATION_ASK_COOLDOWN_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });
});
