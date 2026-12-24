import { SVG_RENDERER } from './svg-renderer.js';
import { handleNode } from './handles.js';
import { toScreen } from './viewport.js';
import { displayedLineSegments, lineEditingGeometry, isLinePointVisible } from './display.js';
import { curvePoint } from './curve.js';
import { drawSketch } from './sketch-view.js';
import { curveFamilyOf, isOppositeCurve } from '../models/curve-families.js';
import { oppositeOriginEditable } from './axes.js';
import { LINE_END_ACTIONS, lineKindOf, linePointAt, visibleLineEnds } from './line-extent.js';

const node = (...args) => SVG_RENDERER.element(...args);
// Each handle has a role (graph/handles.js) that sets its shape and cursor; `name` and `drag` fill the hint bar.
const handle = (object, point, action, role, name, drag, viewport, { label = null, direction = null } = {}) =>
  handleNode({ id: object.id, action, role, p: toScreen(point, viewport), name, drag, direction, paperZoom: viewport.paperZoom, label: label && `${object.name} ${label}` });
const screenDirection = (from, to, viewport) => { const a = toScreen(from, viewport), b = toScreen(to, viewport); return { x: b.x - a.x, y: b.y - a.y }; };
function curveHandles(object, viewport, state) {
  const family = curveFamilyOf(object), bounds = viewport.bounds, group = node('g', { class: 'curve-handles', style: `--line-color:${object.color}` });
  const shapePoint = family ? family.shapeHandle(object, bounds) : curvePoint(object, 0.6);
  const sized = family?.metadata.shape === '크기', shapeName = !family ? '휘어짐' : sized ? '크기' : '모양';
  // A size grows along the ray from the anchor; a bend and a family's shape move up and down.
  if (isLinePointVisible(shapePoint, bounds, state)) group.append(handle(object, shapePoint, family ? 'ic-shape' : 'bend', 'size', shapeName,
    family ? '끌어서 조절' : '위아래로 끌어서 조절', viewport, { label: `${shapeName} 조절`, direction: sized ? screenDirection(object.anchor, shapePoint, viewport) : { x: 0, y: 1 } }));
  if (isLinePointVisible(object.anchor, bounds, state)) group.append(handle(object, object.anchor, 'move', 'move', '위치', '끌어서 이동', viewport));
  if (isOppositeCurve(object) && oppositeOriginEditable(object, state) && isLinePointVisible(object.oppositeOrigin, bounds, state)) {
    group.append(handle(object, object.oppositeOrigin, 'ic-origin', 'point', '반대 원점', '끌어서 원점과 곡선 이동', viewport, { label: '반대 원점' }));
  }
  for (const end of family?.endpointHandles(object) ?? []) {
    const p = end.point;
    // An endpoint handle changes one coordinate, named by the last letter of its action.
    if (p.x >= bounds.xMin && p.x <= bounds.xMax && p.y >= bounds.yMin && p.y <= bounds.yMax) group.append(handle(object, p, end.action, 'size', end.label, '끌어서 조절', viewport,
      { label: end.label, direction: end.action.endsWith('x') ? { x: 1, y: 0 } : { x: 0, y: 1 } }));
  }
  return group;
}
/** Slope handles sit this many pixels in from a line's visible ends. */
const TURN_HANDLE_INSET = 44;
function lineHandles(object, viewport, state) {
  const editing = lineEditingGeometry(object, displayedLineSegments(object, viewport.bounds, state));
  if (!editing) return null;
  // No handle in the middle: the body moves the line, and a dot there would cover a point placed on it.
  const anchor = toScreen(editing.anchor, viewport), group = node('g', { class: 'line-handles', style: `--line-color:${object.color}` });
  // The ends of a segment are dragged themselves, so it needs no handles for turning.
  const segment = lineKindOf(object) === 'segment' && !object.binding;
  if (!segment) for (const [index, endpoint] of editing.points.entries()) {
    const edge = toScreen(endpoint, viewport), distance = Math.hypot(edge.x - anchor.x, edge.y - anchor.y);
    // Near the visible end, where a turn is expected and a long arm turns finely.
    const fraction = distance === 0 ? 0 : Math.max(distance * 0.7, distance - TURN_HANDLE_INSET) / distance;
    const point = { x: editing.anchor.x + (endpoint.x - editing.anchor.x) * fraction, y: editing.anchor.y + (endpoint.y - editing.anchor.y) * fraction };
    group.append(handle(object, point, 'rotate', 'turn', '기울기', '끌어서 돌리기', viewport, { label: `기울기 조절 ${index + 1}` }));
  }
  // End handles exist only on drawn ends (segment, ray start). Open ends have none:
  // the kind (line, ray, segment) changes only with the line settings buttons.
  const ends = visibleLineEnds(object, viewport.bounds, state);
  for (const [index, action] of Object.keys(LINE_END_ACTIONS).entries()) {
    const end = ends?.ends[index];
    if (!end || end.open) continue;
    const point = linePointAt(object, end.t);
    group.append(segment ? handle(object, point, action, 'end', '끝', '끌어서 옮기기', viewport, { label: `끝 조절 ${index + 1}` }) : handle(object, point, action, 'size', '끝', '끌어서 길이 조절', viewport, { label: `끝 조절 ${index + 1}`, direction: screenDirection(editing.anchor, point, viewport) }));
  }
  return group;
}
const views = Object.freeze({ line: lineHandles, curve: curveHandles,
  sketch: (object, viewport, state, clipId) => drawSketch(object, viewport, state, { selected: true, editable: true, clipId, handlesOnly: true }) });
export function renderEditingHandles(object, viewport, state, clipId) {
  return object && state.handSelected && Object.hasOwn(views, object.type) ? views[object.type](object, viewport, state, clipId) : null;
}
