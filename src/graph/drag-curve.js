// A curve from one drag: its two ends and the way it bends give every other point.
import { distance } from './sketch.js';

/** in/out: bends toward or away from the lower corner; cup/cap: a U or an arch as tall as the drag. */
export const CURVE_SHAPES = Object.freeze(['in', 'out', 'cup', 'cap']);

/** { start, end, anchor, tangent } of the curve dragged from a to b, or null when the drag is too short. */
export function draggedCurve(a, b, shape = 'in') {
  if (distance(a, b) < 0.4) return null;
  if (shape === 'cup' || shape === 'cap') {
    const width = Math.abs(b.x - a.x), sign = shape === 'cup' ? 1 : -1;
    if (width < 0.4) return null;
    // A flat drag still gives a curve of a natural height.
    const height = Math.max(Math.abs(b.y - a.y), width * 0.3), base = shape === 'cup' ? Math.max(a.y, b.y) : Math.min(a.y, b.y);
    return { start: { x: a.x, y: base }, end: { x: b.x, y: base }, anchor: { x: (a.x + b.x) / 2, y: base - sign * height }, tangent: { x: 1, y: 0 } };
  }
  const falling = (b.x - a.x) * (b.y - a.y) <= 0, inward = shape === 'in';
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // The corner of the dragged box the curve leans to. A rising curve bends down and to the right for "in".
  const corner = { x: (falling ? inward : !inward) ? Math.min(a.x, b.x) : Math.max(a.x, b.x), y: inward ? Math.min(a.y, b.y) : Math.max(a.y, b.y) };
  return { start: { ...a }, end: { ...b }, anchor: { x: middle.x + (corner.x - middle.x) * 0.45, y: middle.y + (corner.y - middle.y) * 0.45 }, tangent: null };
}
