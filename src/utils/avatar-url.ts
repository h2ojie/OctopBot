/**
 * Avatar URL helpers. Pure TypeScript — no react-native imports.
 */

/**
 * True when the URL's path names an SVG file. The query and fragment are
 * ignored, so a cache-busting `?v=2` does not hide the extension.
 */
export function isSvgUrl(url: string): boolean {
  const path = url.trim().split(/[?#]/, 1)[0];
  return path.toLowerCase().endsWith('.svg');
}
