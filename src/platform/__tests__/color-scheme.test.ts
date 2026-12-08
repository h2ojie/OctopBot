import { Appearance } from 'react-native';

import { applyColorScheme } from '../color-scheme';

describe('applyColorScheme', () => {
  let setColorScheme: jest.SpyInstance;

  beforeEach(() => {
    setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined);
  });

  afterEach(() => {
    setColorScheme.mockRestore();
  });

  it('pins an explicit light or dark choice', () => {
    applyColorScheme('dark');
    expect(setColorScheme).toHaveBeenLastCalledWith('dark');
    applyColorScheme('light');
    expect(setColorScheme).toHaveBeenLastCalledWith('light');
  });

  it('clears the override for system', () => {
    applyColorScheme('system');
    expect(setColorScheme).toHaveBeenLastCalledWith('unspecified');
  });

  it('tolerates a target without setColorScheme', () => {
    setColorScheme.mockImplementation(() => {
      throw new Error('unavailable');
    });
    expect(() => applyColorScheme('dark')).not.toThrow();
  });
});
