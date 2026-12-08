import { palettes, resolveTokens } from '../palettes';
import type { ThemeMode } from '../tokens';

/** WCAG 2.x relative luminance of a `#RRGGBB` color. */
function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`expected #RRGGBB, got ${hex}`);
  }
  const channel = (offset: number) => {
    const value = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG AA for body-size text (accent links, 11pt badge digits). */
const AA = 4.5;

const MODES: ThemeMode[] = ['light', 'dark'];

describe('contrast helper', () => {
  it('matches the WCAG reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
});

describe.each(MODES)('accent palettes in %s mode', mode => {
  it.each(palettes.map(p => [p.id] as const))('%s reaches AA', id => {
    const tokens = resolveTokens(mode, id);
    // Accent as text: on the page and on cards / grouped rows.
    expect(contrast(tokens.accent, tokens.bg)).toBeGreaterThanOrEqual(AA);
    expect(contrast(tokens.accent, tokens.surface)).toBeGreaterThanOrEqual(AA);
    // Accent as a fill: the inverse label on buttons and unread badges.
    expect(contrast(tokens.textInverse, tokens.accent)).toBeGreaterThanOrEqual(AA);
  });
});
