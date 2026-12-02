import { cubicBezier, Easing } from 'react-native-reanimated';

/** Strong ease-out for UI entrances, exits, press highlights, and reveals. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** Ease-in-out for elements moving between positions on screen. */
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

/** iOS sheet / drawer curve for surfaces rising from an edge. */
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

/** Strong ease-out for Reanimated CSS transitions on the UI thread. */
export const CSS_EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);

/** Ease-in-out for Reanimated CSS transitions moving on screen. */
export const CSS_EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);
