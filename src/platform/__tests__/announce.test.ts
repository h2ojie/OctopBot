import { AccessibilityInfo } from 'react-native';

import { announce } from '../announce';

jest.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibilityWithOptions: jest.fn() },
}));

const announceMock = AccessibilityInfo.announceForAccessibilityWithOptions as jest.Mock;

describe('announce', () => {
  beforeEach(() => {
    announceMock.mockClear();
  });

  it('queues the message behind current speech', () => {
    announce('Could not send');
    expect(announceMock).toHaveBeenCalledWith('Could not send', { queue: true });
  });

  it('skips empty messages', () => {
    announce('');
    announce('   ');
    expect(announceMock).not.toHaveBeenCalled();
  });
});
