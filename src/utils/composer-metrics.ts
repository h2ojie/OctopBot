/** Lines the composer grows to before it scrolls, at the default text size. */
export const COMPOSER_MAX_LINES = 5;

/**
 * Share of the window the composer may take at large text sizes, so five
 * scaled lines never push the conversation off a phone screen.
 */
export const COMPOSER_MAX_WINDOW_SHARE = 0.3;

/**
 * Tallest the composer field grows before it scrolls, in points.
 *
 * Dynamic Type scales the body line height by `fontScale`, so the cap scales
 * with it; otherwise a large text size shows two lines before the field
 * scrolls. At the largest sizes the cap stops at a share of the window, but
 * never below two scaled lines.
 */
export function composerMaxHeight({
  lineHeight,
  fontScale,
  windowHeight,
  padding,
}: {
  lineHeight: number;
  fontScale: number;
  windowHeight: number;
  /** Vertical padding inside the field, above and below the text. */
  padding: number;
}): number {
  const scale = fontScale > 0 ? fontScale : 1;
  const line = lineHeight * scale;
  const lines = Math.min(line * COMPOSER_MAX_LINES, windowHeight * COMPOSER_MAX_WINDOW_SHARE);
  return Math.round(Math.max(lines, line * 2) + 2 * padding);
}
