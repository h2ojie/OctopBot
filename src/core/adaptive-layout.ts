/**
 * Window-size rules for tablets, foldables and landscape — pure geometry.
 *
 * Screens stay one composition at every size: on a wide window the content
 * keeps a readable column centred in it instead of stretching edge to edge,
 * the drawer keeps a panel width, and sheets stop growing. Every width here
 * is in points (dp on Android) of the app's window, which on iPad is the
 * Split View / Stage Manager pane, not the physical screen.
 */

/** Windows at least this wide are "regular": iPad, unfolded foldables, Android sw600dp. */
export const REGULAR_MIN_WIDTH = 600;

/** Longest comfortable line for chat and content screens. */
export const READABLE_MAX_WIDTH = 720;

/** One column of form fields (sign-in, password change). */
export const FORM_MAX_WIDTH = 480;

/** Bottom sheets stop growing here and centre on wide windows. */
export const SHEET_MAX_WIDTH = 540;

/** Drawer panel on phones (the design's 313pt) and on wide windows. */
export const DRAWER_WIDTH_COMPACT = 313;
export const DRAWER_WIDTH_REGULAR = 360;

/** Share of a narrow window the drawer may take, so some scrim stays tappable. */
const DRAWER_MAX_SHARE = 0.86;

export type WidthClass = 'compact' | 'regular';

/** Safe-area insets on the window's leading and trailing edges. */
export interface SideInsets {
  left: number;
  right: number;
}

export interface Gutters {
  paddingLeft: number;
  paddingRight: number;
}

const NO_INSETS: SideInsets = { left: 0, right: 0 };

export function widthClass(windowWidth: number): WidthClass {
  return windowWidth >= REGULAR_MIN_WIDTH ? 'regular' : 'compact';
}

/**
 * Side padding that keeps content within `maxWidth`, centred in the window.
 *
 * Each side is at least the screen margin and at least the safe-area inset on
 * that edge (a camera cutout or navigation bar in landscape) — the larger of
 * the two, not their sum, since the margin is already room around the inset.
 * Whatever width is left beyond `maxWidth` is split evenly between the sides.
 */
export function readableGutters(
  windowWidth: number,
  {
    margin,
    maxWidth = READABLE_MAX_WIDTH,
    insets = NO_INSETS,
  }: {
    margin: number;
    maxWidth?: number;
    insets?: SideInsets;
  },
): Gutters {
  const left = Math.max(margin, insets.left);
  const right = Math.max(margin, insets.right);
  const spare = Math.max(0, windowWidth - left - right - maxWidth);
  const extra = Math.floor(spare / 2);
  return { paddingLeft: left + extra, paddingRight: right + extra };
}

/**
 * Drawer panel width, including the leading inset the panel pads by.
 * Phones keep the designed 313pt; wide windows get a little more room for
 * thread titles, never the whole window.
 */
export function drawerWidth(windowWidth: number, insetLeft = 0): number {
  const base = widthClass(windowWidth) === 'regular' ? DRAWER_WIDTH_REGULAR : DRAWER_WIDTH_COMPACT;
  return Math.round(Math.min(base, windowWidth * DRAWER_MAX_SHARE)) + Math.max(0, insetLeft);
}

/** Width of a bottom sheet, or null when it should span the window. */
export function sheetWidth(windowWidth: number): number | null {
  return widthClass(windowWidth) === 'regular' ? SHEET_MAX_WIDTH : null;
}
