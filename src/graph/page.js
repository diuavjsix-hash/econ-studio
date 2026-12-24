// The sheet of paper. Every drawing is laid out on one page of a fixed size and the window only
// scales it, so the same drawing looks the same on any screen and in an exported picture.
import { createViewport } from './viewport.js';

export const PAGE = Object.freeze({ width: 880, height: 640 });
/** Room around the plot for the names of axes and of the places marked on them. */
const ROOM = Object.freeze({ left: 76, right: 48, top: 48, bottom: 60 });
const EVEN = Object.freeze({ left: 48, right: 48, top: 48, bottom: 60 });
const insetsOf = mode => ['upper', 'face', 'all'].includes(mode) ? EVEN : ROOM;

/**
 * How large the paper itself is shown: 1 fits it in the window. Everything on it grows alike, as in any
 * page editor, and neither the drawing nor an exported picture changes.
 */
export const PAPER_ZOOM_MIN = 0.25, PAPER_ZOOM_MAX = 4;
export const PAPER_ZOOM_STEPS = Object.freeze([PAPER_ZOOM_MIN, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, PAPER_ZOOM_MAX]);
export const clampPaperZoom = zoom => Number.isFinite(zoom) ? Math.max(PAPER_ZOOM_MIN, Math.min(PAPER_ZOOM_MAX, zoom)) : 1;
/** The next round size above (direction 1) or below (-1), whatever the wheel left it at. */
export function paperZoomStep(zoom, direction) {
  return direction > 0 ? PAPER_ZOOM_STEPS.find(step => step > zoom * 1.001) ?? PAPER_ZOOM_MAX : PAPER_ZOOM_STEPS.findLast(step => step < zoom * 0.999) ?? PAPER_ZOOM_MIN;
}
/**
 * Ctrl + wheel, or a pinch on a touchpad (the browser reports it the same way): a wheel notch scales by
 * about 1.2, a pinch by its own small steps. Coming back within 3% of 1 lands on exactly 1; leaving never sticks.
 */
export function wheelPaperZoom(zoom, deltaY) {
  const next = clampPaperZoom(zoom * Math.exp(-Math.max(-20, Math.min(20, deltaY)) * 0.01));
  const a = Math.log(zoom), b = Math.log(next);
  return Math.abs(b) < 0.03 && (a * b < 0 || Math.abs(b) < Math.abs(a)) ? 1 : next;
}

/** The view of a graph on its page, for the canvas and for every tool that places shapes in it. */
export const pageViewport = state => createViewport(PAGE.width, PAGE.height, state.quadrantMode, { ...state, insets: insetsOf(state.quadrantMode) });
