import { ROLE_COLORS } from '../models/palette.js';
import { SVG_RENDERER } from './svg-renderer.js';
import { toScreen } from './viewport.js';
import { displayedLineSegments } from './display.js';
import { lineFromPoints } from './line-extent.js';
import { constrainRuler, directionLock, alongDirection } from './ruler.js';
import { curveTangentsAt } from './curve-contacts.js';
import { drawSketch } from './sketch-view.js';
import { distance, draftSketch, sketchAnchorIndex } from './sketch.js';
import { snapSketchTangent, snapSketchContact } from './sketch-magnets.js';
import { draggedCurve } from './drag-curve.js';
import { findFillRegion, fillKey, joinRegions } from './fill.js';
import { TOOL_MODES, toolModeOf } from '../tool-modes.js';

const element = (...args) => SVG_RENDERER.element(...args);

/**
 * Pointer behavior of a creation tool (line, point, curve, fill). Each canvas keeps
 * one plain session per tool; the canvas owns the shared snap state, history and
 * re-rendering, exactly as for the drag controllers in interactions.js.
 * Handlers return true when they consumed the event.
 */
export class CreationTool {
  constructor() { if (new.target === CreationTool) throw new TypeError('CreationTool is abstract'); }
  /** Where the draft layer sits: after 'fills', 'sketches' or 'lines' (above all strokes) in the SVG order. */
  get slot() { return null; }
  layerAttributes() { return null; }
  /** Class toggled on the SVG while the tool is active. */
  get svgClass() { return null; }
  createSession() { return {}; }
  pointerDown() { return false; }
  /** A key while the tool is active (no modifier, not in a field); true when the tool took it. */
  keyDown() { return false; }
  pointerMove() { return false; }
  /** pointerup / pointercancel / lostpointercapture while no shape is dragged. */
  pointerEnd() {}
  /** The pointer left the canvas or the browser cancelled it: drop hover-only state. */
  clearHover() {}
  /** Store changed; runs for every tool so an inactive one drops stale drafts. */
  sync() {}
  draw() {}
  /** {point, candidate} for the shared snap feedback, or null for the plain point magnet. */
  feedback() { return null; }
  /** Where the drawing stands, for the hint bar (src/hints.js); plain data, null when there is nothing to say. */
  hintStep() { return null; }
}

/** A press opens a text field there; the note is made from what is typed (src/inline-text.js). */
export class TextCreation extends CreationTool {
  get svgClass() { return 'is-writing'; }
  pointerDown(session, event, ctx) {
    const point = ctx.worldPoint(event);
    if (ctx.inside(point)) ctx.writeText(point);
    event.preventDefault();
    return true;
  }
}

export class PointCreation extends CreationTool {
  pointerDown(session, event, ctx) {
    if (ctx.state.activeTool !== 'point') return false; // point creation switched off: select instead
    const point = ctx.worldPoint(event);
    // The point records what its magnet aligned it to (a link), next to its coordinates.
    if (ctx.inside(point)) { const placed = ctx.snappedPosition(point, event); ctx.nameNew(ctx.store.addPoint(placed, { snap: ctx.snapTarget })); }
    event.preventDefault();
    return true;
  }
}

/**
 * Two clicks or one drag between two snapped points, with the Shift axis lock and the
 * shared segment snap. Subclasses give the mode flag, the preview and the result.
 */
export class TwoPointCreation extends CreationTool {
  get slot() { return 'lines'; }
  createSession() { return { draft: null }; }
  /** Store flag of the mode. */
  get flag() { throw new TypeError(`${this.constructor.name} must name its mode flag`); }
  directionMode() { return 'free'; }
  /** Without a draft, whether a press on this target should edit the shape instead. */
  editsTarget() { return false; }
  commit() { throw new TypeError(`${this.constructor.name} must commit its result`); }
  position(session, event, ctx, anchor = null) {
    const point = ctx.worldPoint(event), { bounds } = ctx.viewport, mode = this.directionMode(ctx.state);
    const clamped = { x: Math.max(bounds.xMin, Math.min(bounds.xMax, point.x)), y: Math.max(bounds.yMin, Math.min(bounds.yMax, point.y)) };
    if (session.draft) session.draft.lock = null;
    if (!anchor) return ctx.segmentPosition(clamped, event);
    // Shift locks the nearest of horizontal, vertical and the start's curve tangent; Alt drops the tangent.
    const lock = mode === 'free' && event.shiftKey ? directionLock(anchor, clamped, event.altKey ? [] : session.draft?.tangents ?? []) : null;
    if (lock?.direction) {
      const { direction } = lock, slope = Math.abs(direction.x) < 1e-12 ? null : direction.y / direction.x;
      const end = ctx.segmentPosition(alongDirection(anchor, clamped, direction, bounds), event, null, { anchor, slope }, anchor);
      session.draft.lock = { point: { ...anchor }, kind: 'tangent', label: '접선 맞춤', ids: lock.ids, key: `shift-tangent:${lock.ids.join(',')}` };
      return end;
    }
    const constrained = constrainRuler(anchor, clamped, mode, event.shiftKey);
    const axis = mode === 'horizontal' ? 'x' : mode === 'vertical' ? 'y' : lock?.axis ?? null;
    // The Shift axis lock shows like the tangent lock: marker at the start, no highlighted shape.
    if (lock?.axis) session.draft.lock = { point: { ...anchor }, kind: 'direction', label: lock.axis === 'x' ? '수평 맞춤' : '수직 맞춤', ids: [], key: `shift-axis:${lock.axis}` };
    return ctx.segmentPosition(constrained, event, axis, null, anchor);
  }
  /**
   * Tangents at a snapped first point of every curve through it. The snap names only one
   * target (an end, a contact…) where several coincide, so curves are found by position.
   */
  startTangents(snap, anchor, ctx) {
    if (!snap) return [];
    const ids = [...(ctx.state.curves ?? []), ...(ctx.state.sketches ?? [])].map(curve => curve.id);
    return curveTangentsAt(ctx.state, ctx.viewport.bounds, anchor, ids);
  }
  finish(session, ctx) {
    const completed = session.draft, endSnap = ctx.segmentSnap; session.draft = null;
    ctx.setSegmentSnap(null);
    ctx.releasePointer(completed?.pointerId);
    if (completed) this.commit(completed, ctx, endSnap);
    ctx.redraw(this);
  }
  pointerDown(session, event, ctx) {
    if (!session.draft && this.editsTarget(event.target.closest('[data-id]'), ctx)) return false;
    event.preventDefault();
    if (session.draft) { session.draft.end = this.position(session, event, ctx, session.draft.anchor); this.finish(session, ctx); return true; }
    if (!ctx.inside(ctx.worldPoint(event))) return true;
    const anchor = this.position(session, event, ctx);
    session.draft = { anchor, end: { ...anchor }, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
      tangents: this.startTangents(ctx.segmentSnap, anchor, ctx), lock: null, startSnap: ctx.segmentSnap };
    ctx.store.selectObject(null); ctx.capturePointer(event.pointerId); ctx.redraw(this);
    return true;
  }
  pointerMove(session, event, ctx) {
    if (!session.draft) return false;
    session.draft.end = this.position(session, event, ctx, session.draft.anchor);
    ctx.redraw(this); ctx.updateSnapFeedback(session.draft.end);
    return true;
  }
  pointerEnd(session, event, ctx) {
    const draft = session.draft;
    if (draft?.pointerId !== event.pointerId) return;
    if (event.type === 'pointercancel') { session.draft = null; ctx.setSegmentSnap(null); ctx.redraw(this); }
    else if (event.type === 'pointerup') {
      // A drag draws in one gesture; a click keeps the draft for a second click.
      if (Math.hypot(event.clientX - draft.clientX, event.clientY - draft.clientY) >= 4) { draft.end = this.position(session, event, ctx, draft.anchor); this.finish(session, ctx); }
      else { draft.pointerId = null; ctx.releasePointer(event.pointerId); }
    }
  }
  sync(session, next, previous, ctx) {
    if (session.draft && (!next[this.flag] || next.historyRevision !== previous.historyRevision || next.activeDiagramId !== previous.activeDiagramId)) {
      const id = session.draft.pointerId; session.draft = null; ctx.releasePointer(id);
    }
    if (session.draft && this.directionMode(next) !== this.directionMode(previous)) session.draft.end = constrainRuler(session.draft.anchor, session.draft.end, this.directionMode(next));
  }
  feedback(session, ctx, position) {
    const point = position ?? session.draft?.end ?? ctx.snappedPosition(ctx.worldPoint(ctx.pointer), ctx.pointer);
    return { point, candidate: ctx.segmentSnap ?? session.draft?.lock ?? null };
  }
  hintStep(session) { return { placed: Boolean(session.draft) }; }
}

/** The line tool: first point → second point, as the chosen kind (line, ray, segment) and style. */
export class LineCreation extends TwoPointCreation {
  get flag() { return 'lineSelected'; }
  layerAttributes(ctx) { return { class: 'line-draft-layer', 'clip-path': `url(#${ctx.clipId})`, 'pointer-events': 'none' }; }
  /** The line records the targets of both clicks, and a Shift tangent lock as touching that curve. */
  commit(draft, ctx, endSnap = null) {
    const tangent = draft.lock?.kind === 'tangent' ? draft.lock : null;
    ctx.nameNew(ctx.store.addLine(draft.anchor, draft.end, { kind: ctx.state.lineKind, style: ctx.state.lineStyle, snaps: { start: draft.startSnap, end: endSnap, ...(tangent ? { shape: tangent } : {}) } }));
  }
  draw(session, layer, ctx) {
    const { draft } = session, { viewport, state } = ctx;
    if (draft) {
      const line = lineFromPoints(draft.anchor, draft.end, state.lineKind);
      for (const [a, b] of line ? displayedLineSegments(line, viewport.bounds, state) : []) {
        const p = toScreen(a, viewport), q = toScreen(b, viewport);
        layer.append(element('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: `line-draft${state.lineStyle === 'dashed' ? ' is-dashed' : ''}` }));
      }
      const p = toScreen(draft.anchor, viewport);
      layer.append(element('circle', { cx: p.x, cy: p.y, r: 4, class: 'line-draft-start' }));
    }
    ctx.updateSnapFeedback(draft?.end);
  }
}

const SKETCH_DOUBLE_MS = 450, SKETCH_DOUBLE_PX = 6, SKETCH_DRAG_PX = 8;
const modeTangent = mode => mode === 'horizontal' ? { x: 1, y: 0 } : mode === 'vertical' ? { x: 0, y: 1 } : null;
/**
 * The free curve. One drag draws a whole curve of the chosen bend (drag-curve.js). For any other
 * shape it is drawn like the curve tool of slide software: left clicks place points in the
 * order the curve passes them, and a double click (or Enter) makes the last one the end. Start,
 * one point, end is the original three-point curve. Every click snaps like a point; a point after
 * the start touches a line it lands on (the end only snaps).
 */
export class SketchCreation extends CreationTool {
  get slot() { return 'sketches'; }
  layerAttributes() { return { class: 'sketch-draft-layer', 'pointer-events': 'none' }; }
  /** clicks: { point, tangent, snap } where the curve passes, and `plain`/`plainSnap` if it ends there. */
  /** press: where the button went down on the first point; dragTo: { point, snap } once that press has become a drag. */
  createSession() { return { clicks: [], hover: null, notice: '', lastPress: null, press: null, dragTo: null }; }
  reset(session) { session.clicks = []; session.hover = null; session.notice = ''; session.lastPress = null; session.press = null; session.dragTo = null; }
  tangentTarget(point, event, ctx, session) {
    return snapSketchTangent(point, ctx.state, ctx.viewport.bounds, ctx.magnetUnit ?? ctx.viewport.unit, { previous: session.hover?.target,
      altKey: event.altKey, enabled: ctx.state.pointSnap, directId: event.target?.closest?.('[data-id]')?.dataset.id });
  }
  /**
   * A point after the start touches what it lands on: a contact already there, joining it, or else a
   * line, unless a placed point was just snapped: **점 맞춤** comes first.
   */
  passTarget(raw, event, ctx, session) {
    return snapSketchContact(ctx.snapTarget, ctx.state) ?? (ctx.snapTarget?.kind === 'point' ? null : this.tangentTarget(raw, event, ctx, session));
  }
  /**
   * The curve through the clicks, ending at `end` ({ point }) or else at the last click.
   * Needs a start, one inner point and an end; returns the draftSketch result or null.
   */
  draft(clicks, end, mode) {
    const last = end ?? (clicks.length ? { point: clicks.at(-1).plain } : null);
    const inner = end ? clicks.slice(1) : clicks.slice(1, -1);
    if (!clicks.length || !last || !inner.length) return null;
    const start = clicks[0].plain, anchorIndex = sketchAnchorIndex(start, last.point, inner.map(knot => knot.point), mode);
    return { start, end: last.point, inner, anchorIndex, result: draftSketch({ start, end: last.point, inner, anchorIndex, anchorTangent: modeTangent(mode) }) };
  }
  /** Make the curve ending at the last click; a notice when there are too few points. */
  finish(session, ctx) {
    const drawn = this.draft(session.clicks, null, ctx.state.sketchMode);
    if (!drawn) { session.notice = '점을 하나 더 찍은 뒤 끝내세요.'; ctx.redraw(this); return; }
    const { start, end, inner, anchorIndex } = drawn, anchor = inner[anchorIndex], first = session.clicks[0], last = session.clicks.at(-1);
    // Touching a line sets that point's direction once and is recorded as a link (follow: false).
    const id = ctx.store.addSketch(start, end, anchor.point, { tangent: anchor.tangent, before: inner.slice(0, anchorIndex), after: inner.slice(anchorIndex + 1),
      snaps: { start: first.plainSnap, end: last.plainSnap, anchor: anchor.snap } });
    if (id) { this.reset(session); ctx.nameNew(id); } else session.notice = '점이 겹치지 않게 찍으세요.';
    ctx.redraw(this);
  }
  /** The curve of one drag, released at session.dragTo. */
  finishDrag(session, ctx) {
    const [first] = session.clicks, { point, snap } = session.dragTo, curve = draggedCurve(first.plain, point, ctx.state.curveShape);
    // The ends of a U stand level, so they keep a magnet's place only where the drag left them.
    const kept = (end, at, candidate) => candidate && distance(end, at) < 1e-9 ? candidate : null;
    const id = curve && ctx.store.addSketch(curve.start, curve.end, curve.anchor, { tangent: curve.tangent, mode: 'auto',
      snaps: { start: kept(curve.start, first.plain, first.plainSnap), end: kept(curve.end, point, snap) } });
    this.reset(session);
    if (id) ctx.nameNew(id);
    ctx.redraw(this);
  }
  pointerDown(session, event, ctx) {
    event.preventDefault();
    const raw = ctx.worldPoint(event);
    if (!ctx.inside(raw)) return true;
    const press = session.lastPress, double = press && event.timeStamp - press.time < SKETCH_DOUBLE_MS && Math.hypot(event.clientX - press.x, event.clientY - press.y) < SKETCH_DOUBLE_PX;
    session.lastPress = double ? null : { time: event.timeStamp, x: event.clientX, y: event.clientY };
    // The second press of a double click ends the curve where the first one placed its point.
    if (double) { if (session.clicks.length > 1) this.finish(session, ctx); return true; }
    const plain = ctx.snappedPosition(raw, event), plainSnap = ctx.snapTarget;
    const target = session.clicks.length ? this.passTarget(raw, event, ctx, session) : null;
    const click = { point: target?.point ?? plain, tangent: target?.direction ?? null, snap: target ?? plainSnap, plain, plainSnap };
    const previous = session.clicks.at(-1);
    if (previous && distance(previous.point, click.point) < 1e-6) return true;
    session.clicks.push(click); session.notice = '';
    if (session.clicks.length === 1) { session.press = { id: event.pointerId, x: event.clientX, y: event.clientY }; ctx.capturePointer(event.pointerId); }
    ctx.redraw(this);
    return true;
  }
  /** Enter ends the curve at the last point; Backspace takes the last point back. */
  keyDown(session, event, ctx) {
    if (!session.clicks.length || !['Enter', 'Backspace'].includes(event.key)) return false;
    // A press after a key never pairs with the press before it into a double click.
    session.lastPress = null;
    if (event.key === 'Enter') { this.finish(session, ctx); return true; }
    session.clicks.pop(); session.notice = ''; ctx.redraw(this);
    return true;
  }
  pointerEnd(session, event, ctx) {
    const { press } = session;
    if (press?.id !== event.pointerId) return;
    session.press = null; ctx.releasePointer(event.pointerId);
    if (!session.dragTo) return; // A click: the next ones place the other points.
    if (event.type === 'pointerup') this.finishDrag(session, ctx);
    else { this.reset(session); ctx.redraw(this); }
  }
  pointerMove(session, event, ctx) {
    const raw = ctx.worldPoint(event), { press } = session;
    if (press?.id === event.pointerId && event.buttons & 1 && (session.dragTo || Math.hypot(event.clientX - press.x, event.clientY - press.y) >= SKETCH_DRAG_PX)) {
      const { bounds } = ctx.viewport, within = { x: Math.max(bounds.xMin, Math.min(bounds.xMax, raw.x)), y: Math.max(bounds.yMin, Math.min(bounds.yMax, raw.y)) };
      session.dragTo = { point: ctx.snappedPosition(within, event, null, session.clicks[0].plain), snap: ctx.snapTarget }; session.hover = null;
      ctx.redraw(this); ctx.updateSnapFeedback(session.dragTo.point);
      return true;
    }
    session.hover = { point: ctx.snappedPosition(raw, event), target: session.clicks.length ? this.passTarget(raw, event, ctx, session) : null };
    ctx.redraw(this); ctx.updateSnapFeedback(session.hover.target?.point ?? session.hover.point);
    return true;
  }
  clearHover(session, ctx) { session.hover = null; ctx.redraw(this); }
  sync(session, next, previous) {
    const history = next.historyRevision !== previous.historyRevision;
    if (history || next.activeDiagramId !== previous.activeDiagramId || next.pointSnap !== previous.pointSnap || toolModeOf(next) !== toolModeOf(previous)) session.hover = null;
    if ((!next.sketchSelected || history) && session.clicks.length) this.reset(session);
  }
  draw(session, layer, ctx) {
    const { viewport, state } = ctx, { clicks, hover } = session;
    if (session.dragTo) {
      const shape = draggedCurve(clicks[0].plain, session.dragTo.point, state.curveShape);
      const drafted = shape && draftSketch({ start: shape.start, end: shape.end, inner: [{ point: shape.anchor, tangent: shape.tangent }], anchorIndex: 0, anchorTangent: null });
      if (drafted) layer.append(drawSketch({ ...drafted.curve, color: state.strokeColor }, viewport, state, { preview: true }));
      return;
    }
    // The draft shows the color the curve will take.
    const color = state.strokeColor ?? ROLE_COLORS.sketch;
    // The preview runs through every click to the pointer; on a click (pointer on the last point)
    // or off the canvas it ends at the last click, so the curve never blinks out.
    const at = hover ? hover.target?.point ?? hover.point : null;
    const toPointer = at && clicks.length && distance(clicks.at(-1).point, at) > 1e-6 ? { point: at } : null;
    const preview = (toPointer && this.draft(clicks, toPointer, state.sketchMode)?.result) || this.draft(clicks, null, state.sketchMode)?.result;
    if (preview) layer.append(drawSketch({ ...preview.curve, color }, viewport, state, { preview: true }));
    else if (clicks.length) {
      const ends = toPointer ? [clicks.at(-1).point, toPointer.point] : clicks.length === 2 ? [clicks[0].point, clicks[1].point] : null;
      if (ends) {
        const [a, b] = ends.map(point => toScreen(point, viewport));
        layer.append(element('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'sketch-guide', stroke: color }));
      }
    }
    clicks.forEach((click, index) => {
      const p = toScreen(click.point, viewport);
      layer.append(element('circle', { cx: p.x, cy: p.y, r: index ? 4 : 5, fill: color, ...(index ? { class: 'sketch-pass' } : {}) }));
      if (!index) layer.append(element('text', { x: p.x + 9, y: p.y - 9, class: 'sketch-step-label' }, '시작'));
    });
  }
  feedback(session, ctx, position) {
    if (session.dragTo) return { point: position ?? session.dragTo.point, candidate: session.dragTo.snap };
    if (!session.hover) return null;
    return { point: position ?? session.hover.target?.point ?? session.hover.point, candidate: session.hover.target ?? ctx.snapTarget };
  }
  hintStep(session) { return { clicks: session.clicks.length, dragging: Boolean(session.dragTo), touching: Boolean(session.clicks.length && session.hover?.target), notice: session.notice }; }
}

const FILL_DRAG_PX = 8, FILL_STEP_PX = 4;
/** A click paints the enclosed region under it; a drag paints every region it passes as one area. */
export class FillCreation extends CreationTool {
  get slot() { return 'fills'; }
  get svgClass() { return 'is-filling'; }
  layerAttributes(ctx) { return { class: 'fill-preview-layer', 'clip-path': `url(#${ctx.clipId})`, 'pointer-events': 'none' }; }
  /** press: the regions gathered since the button went down, all from one search. */
  createSession() { return { hover: null, message: '', press: null }; }
  /** The region at a point, enclosed or else closed at its open sides, with the search it belongs to. */
  find(point, ctx) {
    for (const regions of [() => ctx.fillRegions(), () => ctx.fillRegions({ sides: true })].map(search => search())) {
      const region = findFillRegion(regions, point);
      if (region) return { region, regions };
    }
    return { region: null, regions: null };
  }
  pointerDown(session, event, ctx) {
    event.preventDefault();
    const point = ctx.worldPoint(event), { region, regions } = this.find(point, ctx);
    session.hover = region; session.message = region ? '' : '이곳은 선으로 둘러싸여 있지 않습니다.';
    if (region) { session.press = { id: event.pointerId, regions, cells: [region], point, x: event.clientX, y: event.clientY, dragging: false }; ctx.capturePointer(event.pointerId); }
    ctx.redraw(this);
    return true;
  }
  pointerMove(session, event, ctx) {
    const { press } = session, point = ctx.worldPoint(event);
    session.message = '';
    if (press?.id === event.pointerId) {
      press.dragging ||= Math.hypot(event.clientX - press.x, event.clientY - press.y) >= FILL_DRAG_PX;
      if (press.dragging) this.gather(press, point, ctx);
      session.hover = joinRegions(press.cells);
    } else session.hover = this.find(point, ctx).region;
    ctx.redraw(this);
    return true;
  }
  /** Add the regions between the last place and this one; a quick drag passes narrow ones between two events. */
  gather(press, point, ctx) {
    const steps = Math.max(1, Math.ceil(distance(press.point, point) * (ctx.handUnit ?? ctx.viewport.unit) / FILL_STEP_PX));
    for (let i = 1; i <= steps; i++) {
      const at = { x: press.point.x + (point.x - press.point.x) * i / steps, y: press.point.y + (point.y - press.point.y) * i / steps };
      const region = findFillRegion(press.regions, at);
      if (region && !press.cells.includes(region)) press.cells.push(region);
    }
    press.point = point;
  }
  pointerEnd(session, event, ctx) {
    const { press } = session;
    if (press?.id !== event.pointerId) return;
    session.press = null; ctx.releasePointer(event.pointerId);
    if (event.type === 'pointerup') ctx.store.addFill(joinRegions(press.cells)); else ctx.redraw(this);
  }
  clearHover(session, ctx) { session.hover = null; session.message = ''; session.press = null; ctx.redraw(this); }
  sync(session, next, previous) {
    if (next.fillSelected !== previous.fillSelected || next.historyRevision !== previous.historyRevision) { session.hover = null; session.message = ''; session.press = null; }
  }
  draw(session, layer, ctx, { rendering = false } = {}) {
    const { state } = ctx;
    if (rendering && ctx.pointer && !session.press) session.hover = this.find(ctx.worldPoint(ctx.pointer), ctx).region;
    if (session.hover) {
      const existing = state.fills?.find(fill => fillKey(fill) === session.hover.key);
      const color = existing && state.fillAutoColor ? existing.color : state.fillColor;
      const painted = existing?.color === color && existing.opacity === state.fillOpacity;
      layer.append(element('path', { d: ctx.fillPath(session.hover), 'fill-rule': 'evenodd', fill: color,
        'fill-opacity': painted ? 0 : state.fillOpacity, stroke: color, 'stroke-width': 1.5, 'stroke-dasharray': '4 3', class: 'fill-hover' }));
      if (!existing) ctx.appendFillLabel(layer, { ...session.hover, label: state.fillNextLabel }, 'preview');
    }
  }
  hintStep(session) { return { message: session.message }; }
}

/** Every creation mode in TOOL_MODES must register exactly one pointer controller. */
export function assertCreationTools(entries, modes = TOOL_MODES) {
  const expected = Object.keys(modes).filter(mode => modes[mode].kind === 'creation').sort();
  if (JSON.stringify(Object.keys(entries).sort()) !== JSON.stringify(expected)) throw new TypeError('Every creation tool mode must register a pointer controller');
  for (const [mode, tool] of Object.entries(entries)) {
    if (!(tool instanceof CreationTool)) throw new TypeError(`Invalid creation tool: ${mode}`);
    if (tool.pointerDown === CreationTool.prototype.pointerDown) throw new TypeError(`${mode} must implement pointerDown()`);
    if (tool.slot !== null && !['fills', 'sketches', 'lines'].includes(tool.slot)) throw new TypeError(`${mode} has an unknown draft slot`);
    if (tool.slot !== null && (tool.draw === CreationTool.prototype.draw || tool.layerAttributes === CreationTool.prototype.layerAttributes)) throw new TypeError(`${mode} must draw its draft layer`);
  }
  return Object.freeze(entries);
}
export const CREATION_TOOLS = assertCreationTools({ line: new LineCreation(), point: new PointCreation(), text: new TextCreation(), sketch: new SketchCreation(), fill: new FillCreation() });
