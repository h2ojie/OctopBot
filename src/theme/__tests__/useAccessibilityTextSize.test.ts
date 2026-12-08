import { ACCESSIBILITY_FONT_SCALE, isAccessibilityFontScale } from '../useAccessibilityTextSize';

describe('isAccessibilityFontScale', () => {
  it('keeps the standard sizes side by side', () => {
    expect(isAccessibilityFontScale(1)).toBe(false);
    // iOS xxxLarge, the largest size outside the accessibility range.
    expect(isAccessibilityFontScale(1.353)).toBe(false);
  });

  it('stacks from the accessibility sizes up', () => {
    expect(isAccessibilityFontScale(ACCESSIBILITY_FONT_SCALE)).toBe(true);
    // iOS accessibilityMedium and Android's largest step.
    expect(isAccessibilityFontScale(1.786)).toBe(true);
    expect(isAccessibilityFontScale(2)).toBe(true);
  });
});
