import { composerMaxHeight } from '../composer-metrics';

describe('composerMaxHeight', () => {
  const base = { lineHeight: 22, windowHeight: 844, padding: 3 };

  it('fits five body lines at the default text size', () => {
    expect(composerMaxHeight({ ...base, fontScale: 1 })).toBe(22 * 5 + 6);
  });

  it('grows with the font scale so the same five lines stay visible', () => {
    expect(composerMaxHeight({ ...base, fontScale: 1.2 })).toBe(Math.round(22 * 1.2 * 5 + 6));
  });

  it('stops at a share of the window at accessibility sizes', () => {
    const height = composerMaxHeight({ ...base, fontScale: 3 });
    expect(height).toBe(Math.round(844 * 0.3 + 6));
    expect(height).toBeLessThan(22 * 3 * 5);
  });

  it('never drops below two scaled lines on a short window', () => {
    expect(composerMaxHeight({ ...base, fontScale: 3, windowHeight: 300 })).toBe(22 * 3 * 2 + 6);
  });

  it('treats a missing font scale as the default size', () => {
    expect(composerMaxHeight({ ...base, fontScale: 0 })).toBe(22 * 5 + 6);
  });
});
