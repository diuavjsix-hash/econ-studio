// Views that bring shapes into sight. Zoom and pan are not saved with a drawing, so one made far out
// or after moving the sheet would open as an empty page.
import { objectsOf } from '../objects.js';
import { objectModel } from '../models/objects.js';
import { pageViewport } from './page.js';
import { PAN_MAX, ZOOM_STEPS, clampPan, zoomable } from './viewport.js';

const HOME = Object.freeze({ zoom: 1, pan: Object.freeze({ x: 0, y: 0 }) });
const OUTWARD = Object.freeze(ZOOM_STEPS.filter(zoom => zoom <= 1).reverse());
/** The part of the view a shape must reach, so that it does not just clip a corner. */
const CLEAR = 0.85;

const middleOf = r => ({ x: (r.xMin + r.xMax) / 2, y: (r.yMin + r.yMax) / 2 });
const shrunk = (r, center) => ({
  xMin: center.x + (r.xMin - center.x) * CLEAR, xMax: center.x + (r.xMax - center.x) * CLEAR,
  yMin: center.y + (r.yMin - center.y) * CLEAR, yMax: center.y + (r.yMax - center.y) * CLEAR,
});

/** A place on a shape: the quarter it touches, again and again. */
function placeOn(touches, area) {
  let r = area;
  while (r.xMax - r.xMin > 1) {
    const { x, y } = middleOf(r);
    const next = [{ ...r, xMax: x, yMax: y }, { ...r, xMin: x, yMax: y }, { ...r, xMax: x, yMin: y }, { ...r, xMin: x, yMin: y }].find(touches);
    if (!next) break;
    r = next;
  }
  return middleOf(r);
}

/** The closest view, no closer than the usual one, that shows all these shapes: around the origin, or else at their own place. */
function viewShowing(shapes, state, boundsAt, reachable) {
  const around = OUTWARD.map(zoom => ({ ...HOME, zoom })).find(view => { const clear = shrunk(boundsAt(view), HOME.pan); return shapes.every(touches => touches(clear)); });
  if (around) return around;
  const place = placeOn(shapes.at(-1), reachable);
  const views = OUTWARD.map(zoom => {
    const middle = middleOf(boundsAt({ ...HOME, zoom }));
    return { zoom, pan: clampPan({ x: place.x - middle.x, y: place.y - middle.y }, state.quadrantMode) };
  });
  return views.find(view => { const bounds = boundsAt(view), clear = shrunk(bounds, middleOf(bounds)); return shapes.every(touches => touches(clear)); }) ?? views[0];
}

/** `view`, unless none of these objects shows in it; then a view that shows them. */
function viewWith(objects, view, state) {
  if (!zoomable(state.quadrantMode)) return view;
  const boundsAt = other => pageViewport({ ...state, ...other }).bounds;
  const low = clampPan({ x: -PAN_MAX, y: -PAN_MAX }, state.quadrantMode), reachable = { xMin: low.x, xMax: PAN_MAX, yMin: low.y, yMax: PAN_MAX };
  // Folders, and shapes on a side this format does not show, are nowhere to be seen at any view.
  const shapes = objects.map(object => rectangle => objectModel(object).touchesRectangle(rectangle, state)).filter(touches => touches(reachable));
  const now = boundsAt(view);
  return !shapes.length || shapes.some(touches => touches(now)) ? view : viewShowing(shapes, state, boundsAt, reachable);
}

/** The usual view, unless the page would look empty although the drawing is not. */
export const openingView = state => viewWith(objectsOf(state), HOME, state);
/** The view after choosing shapes in the list: the current one, unless they are outside it. */
export const viewOnto = (state, ids) => viewWith(objectsOf(state).filter(object => ids.includes(object.id)), { zoom: state.zoom ?? 1, pan: state.pan ?? HOME.pan }, state);
