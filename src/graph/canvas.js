import { interactionFor } from './interactions.js';
import { renderEditingHandles } from './editing-handles.js';
import { handleCenter, widenHandle } from './handles.js';
import { SVG_RENDERER, STROKE_RENDERER } from './svg-renderer.js';
import { objectModel } from '../models/objects.js';
import { displayedLineSegments, displayedCurveSegments, lineDisplayRegions } from './display.js';
import { createViewport, toScreen as projectPoint, toWorld, gridStep, zoomable, faceToFace, sheetPanels } from './viewport.js';
import { pageViewport } from './page.js';
import { pointCoordinatesLabel, guideSegments } from './point.js';
import { shownName } from './names.js';
import { placeNames, pointSpots, spreadNames, strokeSpots, strokePath, pathSegments } from './labels.js';
import { SnapTargetCache, snapPoint } from './snap.js';
import { LINE_END_ACTIONS, lineEndPoints } from './line-extent.js';
import { geometryKey, independentSnapState } from './snap-context.js';
import { objectsOf, selectedIdsOf, canvasPick, outermostGroup, selectionClosure, closureOf } from '../objects.js';
import { distance, displayedSketchMinimum, sketchActionRole, sketchRolePoint } from './sketch.js';
import { drawSketch } from './sketch-view.js';
import { axisAlignedSnap } from './movement.js';
import { selectionRectangle, objectsInRectangle } from './selection.js';
import { snapSegmentPoint } from './segment-magnets.js';
import { ontoPlot, magnetUnit } from './snap-policy.js';
import { boundsAround, buildFillRegions, fillLabelPosition } from './fill.js';
import { fillLabelLines } from './fill-style.js';
import { renderSnapFeedback } from './snap-feedback.js';
import { CREATION_TOOLS } from './creation-tools.js';
import { rolesChangedBy, LINK_ROLES } from '../links.js';
import { toolModeOf, usesDrawingPointer, isOperationMode } from '../tool-modes.js';
import { duplicatePreview, slopeCopyError } from '../duplicate.js';
import { sourceError } from './sum.js';
import { sumColor } from '../models/palette.js';

let nextCanvasId = 1;
const element = (...args) => SVG_RENDERER.element(...args);
const DOUBLE_PRESS_MS = 450, DOUBLE_PRESS_PX = 6;
// A press becomes a drag only after the pointer travels this far, so a click that selects a
// shape never nudges it (a sub-pixel jitter used to slide an attached contact along its line).
export const DRAG_START_PX = 4;
// The height of a line of canvas letters, in page units.
const NAME_HEIGHT = 26;
// A longer name is cut short on the sheet, in page units.
const NAME_ROOM = 320;
// How far the name of an axis may push the name of a place on it, in page units.
const NAME_PUSH = 10;
// The field a name is typed in (.inline-text), in window pixels: its frame around the letters, and its letters while empty ("이름").
const NAME_FIELD = { frameX: 12, frameY: 8, empty: 30 };
// A placed point's radius, and how far around it the pointer still finds it: less where a handle rings it.
const POINT_RADIUS = 5.5, POINT_REACH = 6.5, RINGED_POINT_REACH = 2.5, RING_REACH = 7;
// The letters of a painted region: their largest size, and the free radius they need to stay off other strokes.
const FILL_LABEL_SIZE = 23, FILL_LABEL_ROOM = 12, FILL_LABEL_READABLE = 13;

/** One graph in `container`: laid out on the fixed page and scaled to fit, or at the container's own size without `page`. */
export function mountGraph(container, store, { page = false } = {}) {
  const canvasId = nextCanvasId++;
  const clipId = `plot-clip-${canvasId}`, lineClipId = `line-display-clip-${canvasId}`, gridId = `grid-dots-${canvasId}`;
  const svg = element('svg', { 'aria-label': '그래프 편집 화면', class: 'graph-svg', tabindex:0 });
  container.append(svg);
  let currentState = store.getState();
  let viewport;
  let drag = null;
  let marquee = null;
  let panning = null; // the paper being pulled along: { pointerId, client, left, top }
  let spaceHeld = false, tabbed = false; // tabbed: focus moved by keyboard since the pointer last moved here
  let lastPress = null; // the previous press on a shape, for double-press detection
  let snapTarget = null;
  let tangentSnap = null;
  let segmentSnap = null;
  let pointer = null;
  // The shape or handle under the pointer while a click would pick it: { rawId, picked, action, hint, shape }.
  let hover = null;
  let hintSignature = '';
  // Names: the one being typed (its field stands over it), a new shape or note waiting for the button to come up, and where each stands.
  let namingId = null, pendingName = null, markObstacles = () => ({});
  const markSide = {};
  let sheetScale = 1; // Window pixels per page unit.
  const nameSpots = new Map();
  const viewOf = state => page ? pageViewport(state) : createViewport(container.clientWidth, container.clientHeight, state.quadrantMode, state);
  // The paper may be shown larger than the window; then it scrolls inside this desk (src/view-controls.js).
  const desk = container.closest('.canvas-scroll');
  /** The view with its unit as the hand sees it: on enlarged paper, distances to reach something stay the same on screen. */
  const atHand = () => ({ ...viewport, unit: viewport.unit * viewport.paperZoom });
  const snapCache = new SnapTargetCache();
  let fillCache = { signature: '', regions: [], sided: null };
  // One plain session per creation tool; CREATION_TOOLS owns their pointer behavior.
  const creationSessions = Object.fromEntries(Object.entries(CREATION_TOOLS).map(([mode, tool]) => [mode, tool.createSession()]));
  const activeCreation = () => { const mode = toolModeOf(currentState); return CREATION_TOOLS[mode] ? { tool: CREATION_TOOLS[mode], session: creationSessions[mode] } : null; };
  const fillLabelCache = new Map();
  let fillObstacles = () => []; // Segments on the sheet, in graph coordinates, the letters of a region keep off; set by each render.

  // The view plus the default one: zooming into an enclosed area must not hide the strokes or axes that close it.
  function fillBounds() {
    const { bounds } = viewport, home = viewOf({ ...currentState, zoom: 1, pan: null }).bounds;
    const both = { xMin: Math.min(bounds.xMin, home.xMin), xMax: Math.max(bounds.xMax, home.xMax), yMin: Math.min(bounds.yMin, home.yMin), yMax: Math.max(bounds.yMax, home.yMax) };
    // A box and a panel sheet end at their own edges.
    return zoomable(currentState.quadrantMode) ? boundsAround(both) : both;
  }
  /** The enclosed regions; with `sides`, also the areas a stroke leaves open where it stops above the axis. */
  function fillRegions({ sides = false } = {}) {
    const bounds = fillBounds(), signature = geometryKey({ ...currentState, axisGapEnabled: false }, bounds) + JSON.stringify((currentState.points ?? []).filter(point => point.guides).map(point => point.anchor));
    if (signature !== fillCache.signature) fillCache = { signature, regions: buildFillRegions(currentState, bounds), sided: null };
    return sides ? fillCache.sided ??= buildFillRegions(currentState, bounds, { sides }) : fillCache.regions;
  }
  function fillPath(fill) {
    return fill.rings.map(ring => ring.map((point, i) => {
      const p = projectPoint(point, viewport); return `${i ? 'L' : 'M'}${p.x} ${p.y}`;
    }).join(' ') + 'Z').join(' ');
  }
  /** The letters of a region, off the strokes, dotted lines and names that cross it where it leaves room for that. */
  function appendFillLabel(layer, fill, cacheId) {
    if (!fill.label) return;
    const points = fill.rings.flat(), span = axis => [Math.min(...points.map(p => p[axis])), Math.max(...points.map(p => p[axis]))], [left, right] = span('x'), [low, high] = span('y');
    const crossing = fillObstacles().filter(([a, b]) => Math.max(a.x, b.x) > left && Math.min(a.x, b.x) < right && Math.max(a.y, b.y) > low && Math.min(a.y, b.y) < high);
    const signature = JSON.stringify([fill.rings, fill.label, viewport.bounds, crossing]);
    let cached = fillLabelCache.get(cacheId);
    if (cached?.signature !== signature) {
      let position = fillLabelPosition(fill, viewport.bounds, crossing);
      // Clear of the strokes that cross the region, unless the name would be too small to read there.
      const letters = at => at ? fillLabelLines(fill.label, at.radius * viewport.unit, FILL_LABEL_SIZE).size : 0;
      if (crossing.length && (!(position?.radius * viewport.unit >= FILL_LABEL_ROOM) || letters(position) < FILL_LABEL_READABLE)) position = fillLabelPosition(fill, viewport.bounds);
      cached = { signature, position }; fillLabelCache.set(cacheId, cached);
    }
    const anchor = cached.position, radius = (anchor?.radius ?? 0) * viewport.unit;
    if (!anchor || radius < 4) return;
    const point = projectPoint(anchor, viewport);
    const { lines, size, lineHeight } = fillLabelLines(fill.label, radius, FILL_LABEL_SIZE);
    const text = element('text', { x: point.x, y: point.y, 'font-size': size, 'text-anchor': 'middle', 'dominant-baseline': 'central',
      class: 'fill-label', 'data-fill-label': cacheId, 'aria-hidden': 'true' }, lines.length === 1 ? fill.label : undefined);
    if (lines.length > 1) lines.forEach((line, i) => text.append(element('tspan', { x: point.x, y: point.y + (i - (lines.length - 1) / 2) * size * lineHeight, 'dominant-baseline': 'central' }, i < lines.length - 1 ? `${line} ` : line)));
    layer.append(text);
  }
  function segmentTargets() {
    return snapCache.get(currentState, viewport.bounds, drag?.object.id ?? null);
  }
  // Placed points to snap to, without the dragged shape and the points following it.
  function snapPoints() {
    return independentSnapState(currentState, drag?.object.id ?? null).points ?? [];
  }
  function segmentOptions(event, axis = null, guide = null, from = null) {
    return { axis, guide, from, previous: segmentSnap, enabled: currentState.segmentSnap, altKey: event.altKey,
      points: snapPoints(), bounds: viewport.bounds };
  }
  // A guide ({anchor, slope}) keeps the snapped point on that line, as for a line end handle.
  // `from` is where the stroke that ends here began.
  function segmentPosition(point, event, axis = null, guide = null, from = null) {
    segmentSnap = snapSegmentPoint(point, segmentTargets(), magnetUnit(atHand()), segmentOptions(event, axis, guide, from));
    snapTarget = segmentSnap;
    return segmentSnap?.point ?? point;
  }

  function snappedPosition(point, event, axis=null, from=null) {
    const previous=snapTarget;
    snapTarget = null;
    const { bounds } = viewport;
    // The two-point line tool uses the segment snap and its toggle.
    if (currentState.lineSelected) return segmentPosition(point, event);
    const snapping = currentState.pointSnap;
    if (!snapping || event.altKey || point.x < bounds.xMin || point.x > bounds.xMax || point.y < bounds.yMin || point.y > bounds.yMax) return point;
    snapTarget = snapPoint(point, snapCache.get(currentState, bounds, drag?.object.id ?? null), magnetUnit(atHand()),{previous,axis,points:snapPoints(),bounds,from});
    return snapTarget?.point ?? point;
  }

  // Route every operation to the one feedback renderer; hover never rebuilds geometry.
  function updateSnapFeedback(position) {
    const layer = svg.querySelector('.snap-feedback-layer');
    if (!layer) return;
    const drawingPointer=usesDrawingPointer(currentState)&&!spaceHeld&&!panning;
    svg.classList.toggle('is-mouse-adjusting',drawingPointer);
    const rect = svg.getBoundingClientRect();
    const inside = pointer && pointer.clientX >= rect.left && pointer.clientX <= rect.right
      && pointer.clientY >= rect.top && pointer.clientY <= rect.bottom;
    const visible = inside && drawingPointer && pointer.pointerType!=='touch';
    let candidate=null,point=position,coordinates=false;
    if (drag) {
      if (drag.object.type==='line'&&Object.hasOwn(LINE_END_ACTIONS,drag.action)) {candidate=tangentSnap;coordinates=true;}
      else if (drag.object.type==='group') candidate=tangentSnap;
      else if (['line','curve','sketch'].includes(drag.object.type)&&(drag.action==='move'||drag.object.type==='line'&&drag.action==='rotate')) candidate=tangentSnap;
      else if (drag.object.type==='point'||sketchActionRole(drag.action)) {candidate=snapTarget;coordinates=true;}
    } else if (inside&&drawingPointer) {
      const creation=activeCreation(),hover=creation?.tool.feedback(creation.session,creationContext,point);
      point=hover?hover.point:point??snappedPosition(ontoPlot(worldPoint(pointer),atHand()),pointer);
      candidate=hover?hover.candidate:snapTarget;
      coordinates=true;
    }
    if (candidate&&drag) {
      const object=objectsOf(currentState).find(object=>object.id===drag.object.id);
      const placed=drag.object.type==='point'?object?.anchor:object?.type==='sketch'&&sketchActionRole(drag.action)?sketchRolePoint(object,sketchActionRole(drag.action)):null;
      // Relations or validation may reject a handle move. Never show a match the shape did not adopt.
      if (placed&&distance(placed,candidate.point)>1e-8) candidate=null;
    }
    if (!candidate&&visible&&!drag) candidate={kind:'free',point:point??worldPoint(pointer)};
    for (const line of svg.querySelectorAll('.line-draft')) line.classList.toggle('is-snapped',Boolean(candidate&&candidate.kind!=='free'));
    svg.querySelector('.sketch-draft')?.classList.toggle('is-snapped',Boolean(candidate&&candidate.kind!=='free'&&currentState.sketchSelected));
    // Coordinates are for reading a grid; without one the words name the match alone.
    renderSnapFeedback(layer,candidate,{state:currentState,viewport,clipId,coordinates:coordinates&&currentState.showGrid,obstacles:markObstacles,memory:markSide});
    if (!candidate||candidate.kind==='free') markSide.side=undefined;
    emitHint();
  }

  // Modes in which a click on a shape picks it; an inactive graph follows the app's tool.
  const picksShapes = () => ['hand','duplicate','sum'].includes(currentState.viewToolMode ?? toolModeOf(currentState));
  /** Why the operation waiting for a shape (기울기 2배, 수평합, 수직합) cannot take this one; null when it can. */
  const operandError = object => currentState.duplicatePanel ? slopeCopyError(object) : currentState.sumPanel ? sourceError(object, currentState.sumDirection) : null;
  const hoverEnabled = () => picksShapes() && !drag && !marquee && !panning && !spaceHeld;
  function updateHover(event) {
    const target = hoverEnabled() ? event?.target?.closest?.('[data-id]') : null;
    // An operation takes the very shape pressed, also inside a set.
    const next = target && svg.contains(target) ? { rawId: target.dataset.id, picked: isOperationMode(currentState) ? target.dataset.id : canvasPick(currentState, target.dataset.id), action: target.dataset.action ?? null,
      hint: target.dataset.hint ?? null, shape: target.matches('.line-hit, .point-hit, .text-hit, .shape-name, .plotted-fill') } : null;
    if (JSON.stringify(next) === JSON.stringify(hover)) return;
    hover = next; applyHover();
  }
  /** Marks every drawn piece of the hovered pick (a whole set at once) so the stroke shows a faint wash. */
  function applyHover() {
    // A handle under a resting pointer goes away with its selection.
    if (hover?.hint && ![...svg.querySelectorAll('[data-hint]')].some(node => node.dataset.id === hover.rawId && node.dataset.action === hover.action)) hover = null;
    for (const node of svg.querySelectorAll('.is-hovered')) node.classList.remove('is-hovered');
    drawOperationPreview();
    if (!hover?.shape || !hoverEnabled() || isOperationMode(currentState) && operandError(objectsOf(currentState).find(object => object.id === hover.picked))) return;
    const ids = closureOf(currentState, [hover.picked]);
    for (const hit of svg.querySelectorAll('.line-hit[data-id], .point-hit[data-id], .text-hit[data-id], .plotted-fill[data-id]')) {
      if (ids.has(hit.dataset.id)) (hit.classList.contains('plotted-fill') ? hit : hit.parentNode).classList.add('is-hovered');
    }
  }
  /**
   * What the hint bar needs from this canvas: the hovered shape or handle, a drag or pan in progress,
   * and the step of the active drawing tool. Sent only when it changes.
   */
  function emitHint() {
    const creation = activeCreation(), picked = hover && hoverEnabled() ? objectsOf(currentState).find(object => object.id === hover.picked) : null;
    const step = {
      hover: picked ? { type: picked.type, selected: selectedIdsOf(currentState).includes(picked.id), action: hover.action, hint: hover.hint, shape: hover.shape, error: operandError(picked) } : null,
      drag: drag?.moving ? { type: drag.object.type, action: drag.action } : null,
      pan: Boolean(panning || spaceHeld),
      creation: creation ? creation.tool.hintStep(creation.session, creationContext) : null,
    };
    const signature = JSON.stringify(step);
    if (signature === hintSignature) return;
    hintSignature = signature;
    svg.dispatchEvent(new CustomEvent('canvas-hint', { bubbles: true, detail: step }));
  }

  function render() {
    if (!container.clientWidth || !container.clientHeight) return;
    viewport = { ...viewOf(currentState), paperZoom: page ? currentState.paperZoom ?? 1 : 1 };
    const { width, height } = viewport;
    const { cx, cy, unit, bounds, plot, xDirection, yDirection } = viewport;
    const toScreen = point => projectPoint(point, viewport);
    const selectedIds=selectionClosure(currentState);
    const fillIds = new Set((currentState.fills ?? []).map(fill => fill.id));
    for (const id of fillLabelCache.keys()) if (id !== 'preview' && !fillIds.has(id)) fillLabelCache.delete(id);
    for (const [mode, tool] of Object.entries(CREATION_TOOLS)) if (tool.svgClass) svg.classList.toggle(tool.svgClass, toolModeOf(currentState) === mode);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    sheetScale = svg.getBoundingClientRect().width / width || 1;
    // What the hand uses (handles, the reach of a line) keeps its size on screen when the paper grows.
    const hand = 1 / viewport.paperZoom;
    svg.style.setProperty('--hand', hand);
    svg.classList.toggle('is-picking', isOperationMode(currentState));
    svg.replaceChildren();

    if (currentState.showGrid) {
      // A line at every unit step, aligned with the origin, inside the plot.
      const spacing = gridStep(unit) * unit;
      const grid = element('g', { class: 'graph-grid', 'aria-hidden': 'true', 'pointer-events': 'none' });
      const pattern = element('pattern', { id: gridId, x: cx, y: cy, width: spacing, height: spacing, patternUnits: 'userSpaceOnUse' });
      pattern.append(element('path', { d: `M0 0H${spacing}M0 0V${spacing}`, fill: 'none' }));
      const area = { x: plot.left, y: plot.top, width: plot.right - plot.left, height: plot.bottom - plot.top };
      grid.append(pattern, element('rect', { ...area, fill: `url(#${gridId})` }));
      svg.append(grid);
    }

    const fillLayer = element('g', { class: 'graph-fills', 'clip-path': `url(#${clipId})` });
    for (const fill of currentState.fills ?? []) {
      const selected = selectedIds.has(fill.id);
      fillLayer.append(element('path', { d: fillPath(fill), 'fill-rule': 'evenodd', fill: fill.color, 'fill-opacity': fill.opacity, style: `--fill-color:${fill.color}`,
        class: `plotted-fill${selected ? ' is-selected' : ''}`,
        'data-id': fill.id, 'data-action': 'move', 'pointer-events': currentState.handSelected ? 'visiblePainted' : 'none',
        tabindex: currentState.handSelected ? 0 : -1, role: 'button', 'aria-label': `${fill.name} 이동`, 'aria-pressed': selected }));
    }
    svg.append(fillLayer);
    appendCreationLayers('fills');
    // An arrowhead whose tip is (x, y), pointing along (dx, dy).
    const arrow = (x, y, dx, dy) => `M${x - 9 * dx - 5 * dy} ${y - 9 * dy - 5 * dx}L${x} ${y}L${x - 9 * dx + 5 * dy} ${y - 9 * dy + 5 * dx}`;
    const xEnd = xDirection === 1 ? plot.right : plot.left;
    const yEnd = yDirection === 1 ? plot.top : plot.bottom;
    // `path` names the setting a press on the label edits (src/inline-text.js); the origins of a box have none.
    function axisName(name, attributes, maxWidth, path = null) {
      if (!name) return;
      const label = element('text', { ...attributes, class: 'axis-name', ...(path ? { 'data-axis-name': path } : {}) }, name);
      label.append(element('title', {}, name));
      svg.append(label);
      // Long names remain inside the canvas; their full value is available on hover.
      let shortened = name;
      while (label.getComputedTextLength() > maxWidth && shortened.length > 1) {
        shortened = shortened.slice(0, -1);
        label.firstChild.textContent = `${shortened}…`;
      }
    }
    /**
     * A vertical axis is named beside its tip: on the outer side when the name is short enough for the
     * room there, else on the inner one.
     */
    function verticalName(name, x, tip, inward, attributes, maxWidth, path) {
      const y = tip + (yDirection === 1 ? 12 : 0), outer = inward === 1 ? x - 14 : width - x - 14;
      axisName(name, { ...attributes, x: x - 14 * inward, y, 'text-anchor': inward === 1 ? 'end' : 'start' }, Infinity, path);
      const label = svg.lastElementChild;
      if (!name || label.getComputedTextLength() <= Math.min(outer, 62) - 6) return;
      label.remove();
      axisName(name, { ...attributes, x: x + 14 * inward, y, 'text-anchor': inward === 1 ? 'start' : 'end' }, maxWidth, path);
    }
    const panels = sheetPanels(currentState);
    if (panels.length) {
      // A panel sheet: each graph's axes start at its origin and end, with an arrow, short of the next graph's axes.
      for (const panel of panels) {
        const o = toScreen(panel.origin);
        const toX = panel.xEnd === null ? xEnd : toScreen({ x: panel.xEnd, y: 0 }).x, toY = panel.yEnd === null ? yEnd : toScreen({ x: 0, y: panel.yEnd }).y;
        const group = element('g', { class: 'graph-axes', 'aria-label': panel.name ? `${panel.name} 좌표축` : '좌표축' });
        group.append(element('line', { x1: o.x, y1: o.y, x2: toX, y2: o.y }), element('line', { x1: o.x, y1: o.y, x2: o.x, y2: toY }),
          element('path', { d: `${arrow(toX, o.y, xDirection, 0)} ${arrow(o.x, toY, 0, -yDirection)}`, fill: 'none' }));
        svg.append(group);
        const names = panel.key === 'upper' ? currentState.axisNames : currentState.panelAxisNames?.[panel.key] ?? { x: 'x', y: 'y' };
        const path = panel.key === 'upper' ? 'axisNames' : `panelAxisNames.${panel.key}`, prefix = panel.name ? `${panel.name} ` : '', room = Math.abs(toX - o.x);
        // With another graph beside it, the name keeps clear of that graph's vertical one.
        axisName(names.x, { x: toX - (panel.xEnd === null ? 0 : 26 * xDirection), y: o.y + (yDirection === 1 ? 28 : -14), 'text-anchor': xDirection === 1 ? 'end' : 'start', 'aria-label': `${prefix}수평축 ${names.x}` }, room - 20, `${path}.x`);
        verticalName(names.y, o.x, toY, xDirection, { 'aria-label': `${prefix}수직축 ${names.y}` }, room - 13, `${path}.y`);
      }
    } else {
      const axes = element('g', { class: 'graph-axes', 'aria-label': '좌표축' });
      // A face-to-face sheet points its x axis both ways from the shared y axis.
      const faceEnd = faceToFace(currentState.quadrantMode) ? (xDirection === 1 ? plot.left : plot.right) : null;
      // A panned or zoomed view may leave an axis outside; each axis shows only where it really is.
      const xAxis = bounds.yMin <= 0 && bounds.yMax >= 0, yAxis = bounds.xMin <= 0 && bounds.xMax >= 0;
      const rightward = xAxis && (faceEnd === null || bounds.xMax > 0), facing = xAxis && faceEnd !== null && bounds.xMin < 0;
      if (xAxis) axes.append(element('line', { x1: plot.left, y1: cy, x2: plot.right, y2: cy }));
      if (yAxis) axes.append(element('line', { x1: cx, y1: plot.bottom, x2: cx, y2: plot.top }));
      // A box is only its four sides: two arrows would meet in one corner, and the names tell the directions.
      const arrows = currentState.quadrantMode === 'edgeworth' ? [] : [rightward && arrow(xEnd, cy, xDirection, 0), yAxis && arrow(cx, yEnd, 0, -yDirection), facing && arrow(faceEnd, cy, -xDirection, 0)].filter(Boolean);
      if (arrows.length) axes.append(element('path', { d: arrows.join(' '), fill: 'none' }));
      svg.append(axes);
      const shared = Math.max(plot.left, Math.min(plot.right, cx)), ahead = Math.abs(xEnd - cx);
      // The y axis name moves to the other side of an axis that nears the far edge.
      const nameSide = ahead < 60 ? -xDirection : xDirection;
      if (rightward) axisName(currentState.axisNames.x, { x: xEnd, y: cy + (yDirection === 1 ? 28 : -14), 'text-anchor': xDirection === 1 ? 'end' : 'start', 'aria-label': `수평축 ${currentState.axisNames.x}` }, faceEnd === null ? plot.right - plot.left - 20 : Math.abs(xEnd - shared) - 20, 'axisNames.x');
      if (facing) axisName(currentState.faceAxisName, { x: faceEnd, y: cy + (yDirection === 1 ? 28 : -14), 'text-anchor': xDirection === 1 ? 'start' : 'end', 'aria-label': `맞은편 수평축 ${currentState.faceAxisName}` }, Math.abs(shared - faceEnd) - 20, 'faceAxisName');
      if (yAxis) verticalName(currentState.axisNames.y, cx, yEnd, nameSide, { 'aria-label': `수직축 ${currentState.axisNames.y}` }, (nameSide === 1 ? plot.right - cx : cx - plot.left) - 13, 'axisNames.y');
    }
    if (currentState.quadrantMode==='edgeworth') {
      const opposite=toScreen({x:bounds.xMax,y:bounds.yMax}),b=element('g',{class:'graph-axes','aria-label':'B 좌표축'});
      b.append(element('line',{x1:plot.left,y1:opposite.y,x2:plot.right,y2:opposite.y}),
        element('line',{x1:opposite.x,y1:plot.top,x2:opposite.x,y2:plot.bottom}));
      svg.append(b);
      axisName(currentState.boxAxisNames.x,{x:cx+10*xDirection,y:opposite.y+(yDirection===1?-16:24),'text-anchor':xDirection===1?'start':'end','aria-label':`B 수평축 ${currentState.boxAxisNames.x}`},plot.right-plot.left-20,'boxAxisNames.x');
      // Beside the tip like every vertical name: outside the box when it is short, else inside.
      const upright=(side,anchor,room)=>axisName(currentState.boxAxisNames.y,{x:opposite.x+13*side,y:cy+(yDirection===1?-7:13),'text-anchor':anchor,'aria-label':`B 수직축 ${currentState.boxAxisNames.y}`},room,'boxAxisNames.y');
      upright(xDirection,xDirection===1?'start':'end',Infinity);
      if (currentState.boxAxisNames.y&&svg.lastElementChild.getComputedTextLength()>(xDirection===1?width-opposite.x:opposite.x)-16) {svg.lastElementChild.remove();upright(-xDirection,xDirection===1?'end':'start',plot.right-plot.left-26);}
      axisName('Oₐ',{x:cx-10*xDirection,y:cy+20*yDirection,'text-anchor':xDirection===1?'end':'start'},40);
      axisName('Oᵦ',{x:opposite.x+10*xDirection,y:opposite.y-12*yDirection,'text-anchor':xDirection===1?'start':'end'},40);
    }

    const defs = element('defs', {});
    const clip = element('clipPath', { id: clipId });
    clip.append(element('rect', { x: plot.left, y: plot.top, width: plot.right - plot.left, height: plot.bottom - plot.top }));
    defs.append(clip);
    const lineClip = element('clipPath', { id: lineClipId });
    for (const region of lineDisplayRegions(bounds, currentState)) {
      const a = toScreen({ x: region.xMin, y: region.yMin }), b = toScreen({ x: region.xMax, y: region.yMax });
      lineClip.append(element('rect', { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }));
    }
    defs.append(lineClip);
    svg.append(defs);
    // Clip geometry rather than painted strokes so the full thickness reaches each axis.
    // Only the wider interaction targets remain restricted to the mathematical domain.
    const shapes = element('g', {});
    svg.append(shapes);
    // The drawn course of every stroke, for placing names beside them.
    const strokes = [];
    const ordered = [...currentState.lines, ...currentState.curves].sort((a, b) => Number(selectedIds.has(a.id)) - Number(selectedIds.has(b.id)));
    for (const line of ordered) {
      const model=objectModel(line),pieces=model.visiblePieces(bounds,currentState);
      if (!pieces.length) continue;
      strokes.push({object:line,path:strokePath(pieces,toScreen,model.quadratic)});
      shapes.append(STROKE_RENDERER.render(line,pieces,viewport,{
        quadratic:model.quadratic,connect:model.quadratic,groupClass:line.type==='curve'?'graph-curve':'graph-line',
        selected:selectedIds.has(line.id),clipId:lineClipId,
      }));
    }

    for (const sketch of currentState.sketches) {
      shapes.append(drawSketch(sketch,viewport,currentState,{selected:selectedIds.has(sketch.id),clipId:lineClipId}));
      strokes.push({object:sketch,path:strokePath(objectModel(sketch).visiblePieces(bounds,currentState),toScreen)});
    }
    appendCreationLayers('sketches');
    for (const sum of currentState.sums) {
      const pieces=objectModel(sum).visiblePieces(bounds,currentState);
      if (pieces.length) strokes.push({object:sum,path:strokePath(pieces,toScreen)});
      if (pieces.length) shapes.append(STROKE_RENDERER.render(sum,pieces,viewport,{
        groupClass:'graph-sum',selected:selectedIds.has(sum.id),clipId:lineClipId,action:'select',
      }));
    }
    appendCreationLayers('lines');
    const pointLayer = element('g', { class: 'graph-points' });
    svg.append(pointLayer);
    for (const sketch of currentState.sketches) {
      const minimum=displayedSketchMinimum(sketch,bounds,currentState);
      if (!minimum) continue;
      const p=toScreen(minimum), marker=element('g',{'data-minimum-for':sketch.id,'pointer-events':'none','aria-label':`${sketch.name} 최저점`});
      marker.append(element('circle',{cx:p.x,cy:p.y,r:4.5,fill:sketch.color}),
        element('text',{x:Math.max(8,Math.min(width-50,p.x+10)),y:Math.max(16,p.y-10),class:'point-name'},'최저점'));
      pointLayer.append(marker);
    }
    // Names go where they cross the least: axes, strokes, dotted guides, points, texts and one another.
    appendTexts(toScreen, selectedIds);
    const guides = appendGuides(pointLayer, toScreen, selectedIds);
    const obstacles = { strokes: strokes.map(stroke => pathSegments(stroke.path)), segments: [...guides, ...axisLines()], boxes: [...svg.querySelectorAll('.axis-name, .guide-name, .sheet-text')].map(boxOf), dots: [] };
    for (const point of currentState.points) {
      const { x, y } = toScreen(point.anchor);
      if (x >= plot.left && x <= plot.right && y >= plot.top && y <= plot.bottom) { obstacles.boxes.push({ xMin: x - 7, xMax: x + 7, yMin: y - 7, yMax: y + 7 }); obstacles.dots.push({ x, y }); }
    }
    const names = strokes.map(({ object, path }, of) => ({ ...appendName(shapes, object, size => strokeSpots(path, size)), of })), coordinates = [];
    for (const point of currentState.points) {
      const { x, y } = toScreen(point.anchor);
      if (x < plot.left || x > plot.right || y < plot.top || y > plot.bottom) continue;
      const selected = selectedIds.has(point.id);
      const group = element('g', { style: `--point-color:${point.color}`, 'data-point-id': point.id });
      // The ring shows faintly under the pointer and fully once the point is selected.
      group.append(element('circle', { cx: x, cy: y, r: 11, class: `point-selection${selected ? ' is-selected' : ''}`, 'aria-hidden': 'true' }));
      group.append(element('circle', { cx: x, cy: y, r: POINT_RADIUS, class: 'plotted-point', 'aria-hidden': 'true' }));
      const hit = element('circle', { cx: x, cy: y, r: POINT_RADIUS + POINT_REACH * hand, class: 'point-hit', 'data-id': point.id, 'data-action': 'move', tabindex: 0, role: 'button', 'aria-label': `${point.name || '점'} 이동`, 'aria-pressed': selected });
      group.append(hit);
      pointLayer.append(group);
      const { label: name } = names[names.push(appendName(group, point, size => pointSpots({ x, y }, size), { x, y })) - 1];
      if (point.showCoordinates) coordinates.push(() => {
        const spot = nameSpots.get(point.id);
        const label = element('text', { x: x + 12, y: name ? spot.box.yMax + 12 : Math.max(16, y - 12), class: 'point-name point-coordinates', 'data-point-coordinates': point.id }, pointCoordinatesLabel(point.anchor, currentState.quadrantMode, currentState));
        label.append(element('title', {}, `(${point.anchor.x}, ${point.anchor.y})`));
        group.append(label);
        const length = label.getComputedTextLength();
        if (length > width - 16) { label.setAttribute('textLength', width - 16); label.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
        label.setAttribute('x', Math.max(8, Math.min(width - Math.min(length, width - 16) - 8, name ? spot.box.xMin : x + 12)));
        label.setAttribute('y', Math.min(height - 8, Number(label.getAttribute('y'))));
      });
    }
    settleNames(names, obstacles);
    // The words of a match keep off all of that, the handles and the line being drawn.
    markObstacles = () => ({ ...obstacles, boxes: [...obstacles.boxes, ...[...svg.querySelectorAll('.handle, [data-minimum-for] text')].map(boxOf)],
      segments: [...obstacles.segments, ...[...svg.querySelectorAll('.line-draft')].map(line => [1, 2].map(end => ({ x: Number(line.getAttribute(`x${end}`)), y: Number(line.getAttribute(`y${end}`)) })))] });
    for (const write of coordinates) write();
    svg.append(element('g', { class: 'operation-preview', 'pointer-events': 'none', 'aria-hidden': 'true' }));
    const fillLabels = element('g', { class: 'fill-label-layer', 'pointer-events': 'none', 'clip-path': `url(#${clipId})` });
    const edges = ({ xMin, xMax, yMin, yMax }) => pathSegments([{ x: xMin, y: yMin }, { x: xMax, y: yMin }, { x: xMax, y: yMax }, { x: xMin, y: yMax }, { x: xMin, y: yMin }]);
    let around = null;
    fillObstacles = () => around ??= [...obstacles.strokes.flat(), ...obstacles.segments, ...obstacles.boxes.flatMap(edges)].map(pair => pair.map(point => toWorld(point, viewport)));
    for (const fill of currentState.fills ?? []) appendFillLabel(fillLabels, fill, fill.id);
    svg.append(fillLabels);
    svg.append(element('g', { class: 'snap-feedback-layer', 'pointer-events': 'none' }));
    updateSnapFeedback(drag?.object.type === 'point' ? currentState.points.find((point) => point.id === drag.object.id)?.anchor : undefined);
    if (marquee?.active) {
      const rect=selectionRectangle(marquee.start,marquee.end,bounds);
      const a=toScreen({x:rect.xMin,y:rect.yMin}),b=toScreen({x:rect.xMax,y:rect.yMax});
      svg.append(element('rect',{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),class:'selection-marquee','pointer-events':'none','aria-hidden':'true'}));
    }
    const selected = objectsOf(currentState).find((object) => object.id === currentState.selectedId);
    const handles=renderEditingHandles(selected,viewport,currentState,lineClipId);
    if (handles) { svg.append(handles); clearPoints(handles, pointLayer, hand); }
    applyHover();
    emitHint();
  }

  /**
   * A placed point stays a point under the handles of a selected shape. A handle that only moves the
   * shape gives way, as the body moves it too; any other becomes a ring under the point.
   */
  function clearPoints(handles, pointLayer, hand) {
    const hits = [...pointLayer.querySelectorAll('.point-hit')], rings = element('g', { class: `${handles.getAttribute('class')} handle-rings`, style: handles.getAttribute('style') ?? '' });
    for (const node of handles.querySelectorAll('.handle')) {
      const at = handleCenter(node), hit = hits.find(hit => Math.hypot(hit.getAttribute('cx') - at.x, hit.getAttribute('cy') - at.y) < POINT_RADIUS + 3 * hand);
      if (!hit) continue;
      if (node.dataset.role === 'move') { node.remove(); continue; }
      widenHandle(node, POINT_RADIUS + RING_REACH * hand); rings.append(node);
      hit.setAttribute('r', POINT_RADIUS + RINGED_POINT_REACH * hand);
    }
    if (rings.childElementCount) pointLayer.before(rings);
  }
  const nameNode = (id, text, attributes) => element('text', { ...attributes, class: 'shape-name', 'data-shape-name': id,
    ...(currentState.handSelected ? { 'data-id': id, 'data-action': 'move' } : { 'pointer-events': 'none' }) }, text);
  /** The width of a name on the sheet, in page units. */
  function nameWidth(name) {
    if (!name) return 0;
    const probe = element('text', { class: 'shape-name', visibility: 'hidden' }, name);
    svg.append(probe);
    const width = probe.getComputedTextLength();
    probe.remove();
    return width;
  }
  /** The name of a stroke or point, not yet in its place: { object, label, size, spots, at }; no label when it shows none. */
  function appendName(layer, object, spotsFor, at) {
    const name = shownName(object.name);
    if (!name || object.id === namingId) {
      // The field over a name being typed, or the one that would open, is kept off the strokes like a name.
      const size = { width: Math.max(NAME_FIELD.empty / sheetScale, nameWidth(name)) + NAME_FIELD.frameX / sheetScale, height: NAME_HEIGHT + NAME_FIELD.frameY / sheetScale };
      return { object, label: null, size, spots: spotsFor(size), at };
    }
    const label = nameNode(object.id, name, { 'text-anchor': 'middle', style: `--line-color:${object.color}` });
    layer.append(label);
    let short = name;
    while (label.getComputedTextLength() > NAME_ROOM && short.length > 1) { short = short.slice(0, -1); label.textContent = `${short}…`; }
    const size = { width: label.getComputedTextLength(), height: NAME_HEIGHT };
    return { object, label, size, spots: spotsFor(size), at };
  }
  /** Put all names of the sheet in their places together, then find where the field of a nameless shape would open. */
  function settleNames(names, obstacles) {
    nameSpots.clear();
    for (const { label } of names.filter(name => !name.spots)) label?.remove();
    const placed = names.filter(name => name.spots), seen = placed.filter(name => name.label || name.object.id === namingId);
    for (const [index, spot] of placeNames(seen, viewport, obstacles).entries()) {
      const { object, label } = seen[index];
      label?.setAttribute('x', spot.x); label?.setAttribute('y', spot.y + 7);
      nameSpots.set(object.id, spot); obstacles.boxes.push(spot.box);
    }
    for (const name of placed) if (!seen.includes(name)) nameSpots.set(name.object.id, placeNames([name], viewport, obstacles)[0]);
  }
  /** The room of a text on the page. */
  function boxOf(node) { const { x, y, width: w, height: h } = node.getBBox(); return { xMin: x, xMax: x + w, yMin: y, yMax: y + h }; }
  /** Both axes of every graph on the page, as segments a name keeps off. */
  function axisLines() {
    return [...svg.querySelectorAll('.graph-axes line')].map(line => [{ x: Number(line.getAttribute('x1')), y: Number(line.getAttribute('y1')) }, { x: Number(line.getAttribute('x2')), y: Number(line.getAttribute('y2')) }]);
  }
  /** Dotted lines from points to their axes, with the names of the places they reach. Returns them as segments. */
  function appendGuides(layer, toScreen, selectedIds) {
    const { plot, bounds, xDirection, yDirection } = viewport, segments = [];
    for (const point of currentState.points) {
      if (!point.guides || point.anchor.x < bounds.xMin || point.anchor.x > bounds.xMax || point.anchor.y < bounds.yMin || point.anchor.y > bounds.yMax) continue;
      const group = element('g', { class: `point-guides${selectedIds.has(point.id) ? ' is-selected' : ''}`, style: `--point-color:${point.color}`, 'data-guides-of': point.id });
      for (const [a, b] of guideSegments(point, currentState).map(pair => pair.map(toScreen))) {
        const vertical = Math.abs(a.x - b.x) < 1e-6, axis = vertical ? 'x' : 'y', name = point.guideNames?.[axis];
        const end = { x: Math.max(plot.left, Math.min(plot.right, b.x)), y: Math.max(plot.top, Math.min(plot.bottom, b.y)) };
        group.append(element('line', { x1: a.x, y1: a.y, x2: end.x, y2: end.y }));
        segments.push([a, end]);
        // An axis outside a moved view has no place to name.
        if (!name || Math.hypot(end.x - b.x, end.y - b.y) > 0.5) continue;
        const side = (vertical ? yDirection : xDirection) * (vertical ? (a.y <= b.y ? 1 : -1) * yDirection : (a.x >= b.x ? 1 : -1) * xDirection);
        group.append(element('text', { ...(vertical ? { x: b.x, y: b.y + (side === 1 ? 28 : -14), 'text-anchor': 'middle' } : { x: b.x - 12 * side, y: b.y + 7, 'text-anchor': side === 1 ? 'end' : 'start' }),
          class: 'guide-name', 'data-guide-name': `${point.id}.${axis}` }, name));
      }
      layer.append(group);
    }
    settleGuideNames([...layer.querySelectorAll('.guide-name')]);
    return segments;
  }
  /** Names on the axes keep off each other and off the names of the axes. */
  function settleGuideNames(nodes) {
    // One that would leave the paper beside its axis stands on the inner side, above its dotted line.
    for (const node of nodes) {
      const { xMin, xMax } = boxOf(node), out = xMin < 4 ? 1 : xMax > viewport.width - 4 ? -1 : 0;
      if (!out || node.getAttribute('text-anchor') === 'middle') continue;
      node.setAttribute('x', Number(node.getAttribute('x')) + 20 * out); node.setAttribute('y', Number(node.getAttribute('y')) - 13);
      node.setAttribute('text-anchor', out === 1 ? 'start' : 'end');
    }
    const rows = new Map();
    for (const node of nodes) {
      const across = node.getAttribute('text-anchor') === 'middle', key = `${across} ${Math.round(node.getAttribute(across ? 'y' : 'x'))}`;
      rows.set(key, [...rows.get(key) ?? [], node]);
    }
    for (const [key, row] of rows) {
      const across = key.startsWith('true'), [min, max, low, high] = across ? ['xMin', 'xMax', 'yMin', 'yMax'] : ['yMin', 'yMax', 'xMin', 'xMax'], boxes = row.map(boxOf);
      // The same name twice in one place is one name.
      const items = [], of = boxes.map((box, index) => {
        const at = (box[min] + box[max]) / 2, same = items.findIndex(item => item.text === row[index].textContent && Math.abs(item.at - at) < 4);
        return same < 0 ? items.push({ at, size: (box[max] - box[min]) * (across ? 1 : 0.7), text: row[index].textContent }) - 1 : same;
      });
      const reach = [Math.min(...boxes.map(box => box[low])), Math.max(...boxes.map(box => box[high]))];
      const near = () => [...svg.querySelectorAll('.axis-name')].filter(node => { const box = boxOf(node); return box[low] < reach[1] - 4 && box[high] > reach[0] + 4; });
      let axis = near();
      const spread = () => spreadNames(items, axis.map(node => { const box = boxOf(node), trim = across ? 0 : (box.yMax - box.yMin) * 0.15; return { min: box[min] + trim, max: box[max] - trim }; }));
      let middles = spread();
      // A name belongs under its place. Where the name of an axis would push it off, the axis name goes a line farther; where it cannot, they overlap.
      const free = spreadNames(items), pushed = limit => across && middles.some((middle, index) => Math.abs(middle - free[index]) > limit);
      if (pushed(NAME_PUSH)) {
        const others = [...svg.querySelectorAll('.axis-name, .sheet-text')];
        axis = axis.filter(node => {
          const box = boxOf(node), upright = node.dataset.axisName?.endsWith('.y'), down = viewport.yDirection * (upright ? reach[1] - box.yMin - 1 : box.yMax - box.yMin - 1), yMin = box.yMin + down, yMax = box.yMax + down;
          const taken = others.some(other => { const at = boxOf(other), slack = other.classList.contains('axis-name') ? 8 : 2; return other !== node && at.xMin < box.xMax && at.xMax > box.xMin && at.yMin < yMax - slack && at.yMax > yMin + slack; });
          if (items.every((item, index) => free[index] + item.size / 2 + 5 < box.xMin || free[index] - item.size / 2 - 5 > box.xMax)) return true;
          if (taken || yMax > viewport.height || yMin < 0) return true;
          node.setAttribute('y', Number(node.getAttribute('y')) + down); return false;
        });
        middles = spread(); if (pushed(NAME_PUSH * 2)) middles = free;
      }
      row.forEach((node, index) => node.setAttribute(across ? 'x' : 'y', Number(node.getAttribute(across ? 'x' : 'y')) + middles[of[index]] - items[of[index]].at));
    }
  }
  const TEXT_HEIGHT = { small: 22, normal: 28, large: 38 };
  function appendTexts(toScreen, selectedIds) {
    const { bounds } = viewport, layer = element('g', { class: 'graph-texts' });
    svg.append(layer);
    for (const text of currentState.texts ?? []) {
      if (text.anchor.x < bounds.xMin || text.anchor.x > bounds.xMax || text.anchor.y < bounds.yMin || text.anchor.y > bounds.yMax) continue;
      const p = toScreen(text.anchor), size = text.size ?? 'normal', height = TEXT_HEIGHT[size], selected = selectedIds.has(text.id);
      const group = element('g', { style: `--line-color:${text.color}` }), label = element('text', { x: p.x, y: p.y + height * 0.28, class: `sheet-text is-${size}`, 'data-text': text.id }, text.id === namingId ? '' : text.name);
      group.append(label); layer.append(group);
      const box = { x: p.x - 6, y: p.y - height / 2 - 2, width: Math.max(16, label.getComputedTextLength()) + 12, height: height + 4, rx: 3 };
      group.prepend(element('rect', { ...box, class: `text-selection${selected ? ' is-selected' : ''}`, 'aria-hidden': 'true' }));
      group.append(element('rect', { ...box, class: 'text-hit', 'data-id': text.id, 'data-action': 'move', 'pointer-events': currentState.handSelected ? 'all' : 'none',
        tabindex: 0, role: 'button', 'aria-label': `${text.name} 이동`, 'aria-pressed': selected }));
    }
  }

  // While an operation waits for a shape, what a press on the one under the pointer would make shows faintly.
  function operationResult() {
    if (!hover?.shape || !hoverEnabled() || !isOperationMode(currentState) || operandError(objectsOf(currentState).find(object => object.id === hover.picked))) return [];
    if (currentState.duplicatePanel) return duplicatePreview(objectsOf(currentState), hover.picked, { slopeFactor: 2, includeChildren: false })?.copies ?? [];
    const others = selectedIdsOf(currentState).filter(id => id !== hover.picked);
    return others.length ? [{ id: 'preview', type: 'sum', name: '', direction: currentState.sumDirection, nonnegative: true, sourceIds: [...others, hover.picked], color: sumColor(currentState.sums.length) }] : [];
  }
  function drawOperationPreview() {
    const layer = svg.querySelector('.operation-preview');
    if (!layer) return;
    layer.replaceChildren();
    const toScreen = point => projectPoint(point, viewport);
    for (const copy of operationResult()) {
      if (copy.type === 'point') {
        const p = toScreen(copy.anchor);
        layer.append(element('circle', { cx: p.x, cy: p.y, r: 4.5, class: 'plotted-point', style: `--point-color:${copy.color}` }));
        continue;
      }
      const model = objectModel(copy);
      if (typeof model.visiblePieces !== 'function') continue;
      const pieces = model.visiblePieces(viewport.bounds, currentState);
      if (pieces.length) layer.append(STROKE_RENDERER.render(copy, pieces, viewport, { quadratic: model.quadratic, connect: model.quadratic || copy.type === 'sum', groupClass: 'operation-result', interactive: false, clipId: lineClipId }));
    }
  }
  // Draft layers keep their place in the SVG order; only the active tool draws into one.
  function drawCreation(tool, layer, options) {
    layer.replaceChildren();
    const creation = activeCreation();
    if (creation?.tool === tool) tool.draw(creation.session, layer, creationContext, options);
    emitHint();
  }
  function appendCreationLayers(slot) {
    for (const [mode, tool] of Object.entries(CREATION_TOOLS)) if (tool.slot === slot) {
      const layer = element('g', { ...tool.layerAttributes(creationContext), 'data-creation-layer': mode });
      svg.append(layer); drawCreation(tool, layer, { rendering: true });
    }
  }
  const creationContext = {
    get state() { return currentState; }, get viewport() { return viewport; }, get pointer() { return pointer; },
    get snapTarget() { return snapTarget; }, get segmentSnap() { return segmentSnap; }, store, clipId,
    setSegmentSnap(value) { segmentSnap = value; },
    get handUnit() { return atHand().unit; }, get magnetUnit() { return magnetUnit(atHand()); },
    worldPoint: event => ontoPlot(worldPoint(event), atHand()), snappedPosition: (...args) => snappedPosition(...args), snapTargets: () => segmentTargets(), segmentPosition: (...args) => segmentPosition(...args),
    inside: point => point.x >= viewport.bounds.xMin && point.x <= viewport.bounds.xMax && point.y >= viewport.bounds.yMin && point.y <= viewport.bounds.yMax,
    capturePointer: id => svg.setPointerCapture(id),
    releasePointer: id => { if (id != null && svg.hasPointerCapture(id)) svg.releasePointerCapture(id); },
    redraw(tool) {
      const mode = Object.keys(CREATION_TOOLS).find(key => CREATION_TOOLS[key] === tool), layer = svg.querySelector(`[data-creation-layer="${mode}"]`);
      if (layer) drawCreation(tool, layer);
    },
    updateSnapFeedback: point => updateSnapFeedback(point),
    // A new shape asks for its name, and a new note for its words, once the button is up: focus given on a press would be lost.
    nameNew: id => { if (id) pendingName = { id }; }, writeText: anchor => { pendingName = { anchor }; },
    fillRegions: options => fillRegions(options), fillPath: fill => fillPath(fill), appendFillLabel: (...args) => appendFillLabel(...args),
  };

  function snappedMove(anchor,event,axis) {
    const candidate=snappedPosition(anchor,event,axis),aligned=axisAlignedSnap(anchor,candidate,axis);
    if (!aligned) {snapTarget=null;return anchor;}
    return aligned;
  }
  function interactionContext() {
    return {state:currentState,viewport:atHand(),snappedMove,segmentPosition,segmentTargets,snapTargets:segmentTargets,segmentOptions,tangentSnap};
  }
  function applyInteraction(result) {
    if (!result) return;
    if (Object.hasOwn(result,'tangentSnap')) tangentSnap=result.tangentSnap;
    if (Object.hasOwn(result,'segmentSnap')) segmentSnap=result.segmentSnap;
    if (result.patch) store.updateSelected(result.patch);
  }
  /**
   * After a drag or nudge: forget the moved parts' old magnet alignments and record the one the
   * gesture ended on (links). A set records on the member that landed; links inside it stay.
   */
  function recordGestureLinks(object, action, { snapTarget: point, tangentSnap: stroke }) {
    if (object.type === 'group') {
      const members = object.members ?? [], moving = new Set(members.map(member => member.id));
      for (const member of members) store.recordSnaps(member.id, { roles: LINK_ROLES, moving,
        snaps: stroke?.owner === member.id ? { [stroke.ownerRole]: stroke } : {} });
      return;
    }
    const current = objectsOf(currentState).find(item => item.id === object.id);
    let roles = rolesChangedBy(object.type, action), endIndex = LINE_END_ACTIONS[action];
    if (endIndex !== undefined && current?.extent && object.extent) {
      // An end dragged past the other one has become the opposite end; the relations of both are then read anew.
      const before = lineEndPoints(object)[1 - endIndex], ends = lineEndPoints(current);
      if (before && ends[endIndex] && distance(ends[endIndex], before) < 1e-9) { endIndex = 1 - endIndex; roles = LINK_ROLES; }
    }
    const placed = key => current?.type === 'sketch' ? sketchRolePoint(current, key) : current?.[key];
    const at = (key, candidate) => candidate && placed(key) && distance(placed(key), candidate.point) <= 1e-8 ? candidate : null;
    let snaps = {};
    if (object.type === 'point') snaps = { anchor: at('anchor', point) };
    else if (object.type === 'sketch' && sketchActionRole(action)) snaps = { [sketchActionRole(action)]: at(sketchActionRole(action), point) };
    else if (Object.hasOwn(LINE_END_ACTIONS, action)) snaps = { [endIndex ? 'end' : 'start']: stroke };
    else if (stroke) snaps = String(stroke.key ?? '').startsWith('line-end') ? { [stroke.endIndex ? 'end' : 'start']: stroke } : { shape: stroke };
    store.recordSnaps(object.id, { roles, snaps });
  }
  function worldPoint(event) {
    const bounds = svg.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * viewport.width / bounds.width;
    const y = (event.clientY - bounds.top) * viewport.height / bounds.height;
    return toWorld({ x, y }, viewport);
  }

  const nameable = id => ['line', 'curve', 'sketch', 'sum', 'point', 'text'].includes(objectsOf(currentState).find(object => object.id === id)?.type);
  function updateMarquee(event) {
    if (!marquee || marquee.pointerId!==event.pointerId) return;
    const point=worldPoint(event);
    marquee.end=point;
    if (!marquee.active && distance(marquee.start,point)*atHand().unit<4) return;
    marquee.active=true;
    const ids=objectsInRectangle(currentState,selectionRectangle(marquee.start,point,viewport.bounds));
    // A shape inside a set brings in the whole set.
    const picked=[...new Set(ids.map(id=>outermostGroup(currentState,id)?.id??id))];
    store.selectObjects(marquee.additive?[...marquee.base,...picked]:picked);
  }
  function cancelMarquee(restore=true) {
    if (!marquee) return;
    const previous=marquee;marquee=null;
    if (svg.hasPointerCapture(previous.pointerId)) svg.releasePointerCapture(previous.pointerId);
    if (restore) store.selectObjects(previous.base);
  }

  // Space+drag or the middle button pulls the paper along, with any tool and without touching the document.
  const canPan = () => Boolean(desk);
  function startPan(event) {
    panning = { pointerId: event.pointerId, client: { x: event.clientX, y: event.clientY }, left: desk.scrollLeft, top: desk.scrollTop };
    event.preventDefault(); svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-panning'); updateSnapFeedback();
  }
  function updatePan(event) {
    if (event.pointerId !== panning.pointerId) return;
    desk.scrollLeft = panning.left - (event.clientX - panning.client.x);
    desk.scrollTop = panning.top - (event.clientY - panning.client.y);
  }
  function endPan() {
    const { pointerId } = panning;
    panning = null; svg.classList.remove('is-panning');
    if (svg.hasPointerCapture(pointerId)) svg.releasePointerCapture(pointerId);
    updateSnapFeedback();
  }
  function holdSpace(held) {
    spaceHeld = held; svg.classList.toggle('can-pan', held); applyHover(); updateSnapFeedback();
  }
  // Space belongs to the canvas under the pointer, so it does not press a tool button clicked just before.
  // Text fields and controls reached with Tab keep their own Space (:focus-visible cannot tell: the key itself sets it).
  const spaceKey = event => {
    if (event.type === 'keydown' && event.key === 'Tab') tabbed = true;
    if (event.code !== 'Space') return;
    if (!spaceHeld) {
      const own = tabbed || event.target?.closest?.('input[type="text"],input[type="number"],textarea,[contenteditable="true"]');
      if (event.type !== 'keydown' || event.repeat || own || !pointer || drag || marquee || !canPan()
        || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
    }
    event.preventDefault(); event.stopPropagation();
    if (spaceHeld !== (event.type === 'keydown')) holdSpace(!spaceHeld);
  };
  const dropSpace = () => { if (spaceHeld) holdSpace(false); };
  document.addEventListener('keydown', spaceKey, true);
  document.addEventListener('keyup', spaceKey, true);
  window.addEventListener('blur', dropSpace);
  // The middle button would start the browser's autoscroll.
  svg.addEventListener('mousedown', event => { if (event.button === 1 && canPan()) event.preventDefault(); });
  // A right click, or the menu key (or Shift+F10) on a focused canvas or shape, asks for the context
  // menu. With the selection tool a click first picks what a left click would, keeping a selection it
  // falls inside; the empty canvas clears it. Drawing and operation tools show no menu, not even the browser's.
  let rightPress = 0, keyOpen = -Infinity;
  const openMenu = (eventTarget, pointer) => {
    if (drag || marquee || panning || !currentState.handSelected || document.querySelector('dialog[open]')) return;
    const target = eventTarget.closest?.('[data-id]'), inside = Boolean(target && svg.contains(target));
    // From the keyboard the menu opens at the focused shape, else at the selection, else mid-canvas.
    // Measured first: picking re-renders the canvas.
    const anchor = inside ? target : svg.querySelector(`[data-id="${CSS.escape(currentState.selectedId ?? '')}"]`);
    const box = (!pointer && anchor || svg).getBoundingClientRect();
    const at = pointer ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    if (inside) {
      const picked = canvasPick(currentState, target.dataset.id);
      if (!selectedIdsOf(currentState).includes(picked)) store.selectObject(picked);
    } else if (pointer) store.selectObject(null);
    const onShape = inside || (!pointer && selectedIdsOf(currentState).length > 0);
    svg.dispatchEvent(new CustomEvent('canvas-menu', { bubbles: true, detail: { ...at, onShape } }));
  };
  svg.addEventListener('pointerdown', event => { if (event.button === 2) rightPress = event.timeStamp; }, true);
  svg.addEventListener('keydown', event => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
    event.preventDefault(); event.stopPropagation();
    keyOpen = event.timeStamp;
    openMenu(event.target, null);
  });
  svg.addEventListener('contextmenu', event => {
    event.preventDefault();
    const fromKeyboard = !rightPress || event.timeStamp - rightPress > 1000;
    rightPress = 0;
    // The browser's own event for a menu key the keydown above already handled.
    if (fromKeyboard && event.timeStamp - keyOpen < 1000) return;
    openMenu(event.target, fromKeyboard ? null : { x: event.clientX, y: event.clientY });
  });

  /**
   * Ask for a text field over letters on the sheet (src/inline-text.js). `at` is their place in page
   * units: the point the letters grow from (`align` start, middle or end) and their middle height.
   */
  function editText(detail, at) {
    const id = detail.objectId ?? null;
    if (id) { namingId = id; render(); }
    const scale = svg.getBoundingClientRect().width / viewport.width;
    const inWindow = p => {
      const box = svg.getBoundingClientRect(), sheet = container.closest('.workspace')?.getBoundingClientRect() ?? { left: 0, top: 0 };
      return { x: box.left - sheet.left + p.x * scale, y: box.top - sheet.top + p.y * scale };
    };
    // Each letter typed renders the sheet, which finds the name its place again.
    const follow = id && detail.kind !== 'text' ? { at: () => inWindow(nameSpots.get(id) ?? at) } : {};
    svg.dispatchEvent(new CustomEvent('canvas-edit-text', { bubbles: true, detail: { ...detail, scale, ...inWindow(at), ...follow,
      done: () => { if (namingId === id) { namingId = null; render(); } } } }));
  }
  /** Open the name of a shape, or the words of a note, for typing. */
  function editName(id, fresh = false) {
    const object = objectsOf(currentState).find(item => item.id === id);
    if (!object) return false;
    if (object.type === 'text') {
      editText({ objectId: id, label: '글자', value: object.name, align: 'start', kind: 'text', size: object.size ?? 'normal' }, projectPoint(object.anchor, viewport));
      return true;
    }
    const spot = nameSpots.get(id);
    if (!spot) return false;
    editText({ objectId: id, label: '이름', value: object.name, shown: shownName(object.name), fresh, align: 'middle', color: object.color }, spot);
    return true;
  }
  function openPending() {
    const next = pendingName; pendingName = null;
    if (!next || drag || marquee) return;
    if (next.anchor) editText({ create: 'text', anchor: next.anchor, label: '글자', value: '', align: 'start', kind: 'text', size: 'normal', color: currentState.strokeColor }, projectPoint(next.anchor, viewport));
    else if (currentState.handSelected && currentState.selectedId === next.id) editName(next.id, true);
  }
  // Curves added from the side panel ask for their name the same way.
  svg.addEventListener('canvas-name', event => editName(event.detail.id, true));
  svg.addEventListener('pointerdown', (event) => {
    if (drag || marquee || panning) return;
    if ((event.button === 1 || (event.button === 0 && spaceHeld)) && canPan()) { pointer = event; startPan(event); return; }
    // Canvas pointer handlers prevent the browser's normal focus change. Finish a
    // preceding inspector input before starting a separate drawing/drag history step.
    if ((event.button===0||event.button===2) && document.activeElement?.matches('input,textarea,[contenteditable="true"]')) document.activeElement.blur();
    // Keys pressed next (Enter, Backspace, Esc) belong to the canvas, not to the toolbar button clicked before.
    // Focus given by a press shows no ring, even after a key: the ring marks a canvas reached with Tab.
    if (event.button===0 && document.activeElement!==svg) { svg.dataset.pointerFocus=''; svg.focus({preventScroll:true}); }
    pointer = event;
    if (event.button !== 0) return;
    const creation = activeCreation();
    if (creation?.tool.pointerDown(creation.session, event, creationContext)) return;
    if (isOperationMode(currentState)) {
      event.preventDefault();
      const id=event.target.closest('[data-id]')?.dataset.id;
      if (!id) { store.selectObject(null); return; }
      const adding=currentState.sumPanel,made=store.pickOperand(id);
      if (made&&adding) pendingName={id:made}; // A sum asks for its name, as a drawn line does.
      return;
    }
    const axisLabel = currentState.handSelected && event.target.closest('[data-axis-name]');
    if (axisLabel) {
      event.preventDefault();
      const path = axisLabel.dataset.axisName;
      store.selectObject(null);
      editText({ axis: path, label: '축 이름', align: axisLabel.getAttribute('text-anchor'), value: path.split('.').reduce((value, key) => value[key], currentState) },
        { x: Number(axisLabel.getAttribute('x')), y: Number(axisLabel.getAttribute('y')) - 7 });
      return;
    }
    const guideLabel = currentState.handSelected && event.target.closest('[data-guide-name]');
    if (guideLabel) {
      event.preventDefault();
      const [id, axis] = guideLabel.dataset.guideName.split('.');
      store.selectObject(id);
      editText({ guide: { id, axis }, label: axis === 'x' ? '가로축에 쓸 이름' : '세로축에 쓸 이름', align: guideLabel.getAttribute('text-anchor'), value: currentState.points.find(point => point.id === id).guideNames[axis] },
        { x: Number(guideLabel.getAttribute('x')), y: Number(guideLabel.getAttribute('y')) - 7 });
      return;
    }
    const target = event.target.closest('[data-id]');
    if (!target) {
      const point=worldPoint(event),bounds=viewport.bounds;
      if (currentState.handSelected && point.x>=bounds.xMin && point.x<=bounds.xMax && point.y>=bounds.yMin && point.y<=bounds.yMax) {
        marquee={pointerId:event.pointerId,start:point,end:point,base:[...selectedIdsOf(currentState)],additive:event.shiftKey||event.ctrlKey||event.metaKey,active:false};
        event.preventDefault();svg.focus({preventScroll:true});svg.setPointerCapture(event.pointerId);
      } else store.selectObject(null);
      return;
    }
    // A second press on the same shape picks that one shape inside its set. The browser sends no
    // dblclick here: the first press re-renders the SVG and captures the pointer.
    const rawId=target.dataset.id;
    const double=lastPress&&lastPress.id===rawId&&event.timeStamp-lastPress.time<DOUBLE_PRESS_MS&&Math.hypot(event.clientX-lastPress.x,event.clientY-lastPress.y)<DOUBLE_PRESS_PX;
    const sameAction=double&&lastPress.action===target.dataset.action;
    lastPress=double?null:{id:rawId,action:target.dataset.action,time:event.timeStamp,x:event.clientX,y:event.clientY};
    // On the selected free curve a double press adds a through point; on a through point it removes it.
    const sketch=currentState.selectedId===rawId&&currentState.sketches.find(curve=>curve.id===rawId);
    if (sameAction&&sketch&&!target.matches('.shape-name')) {
      const through=/^sketch-point:(.+)$/.exec(target.dataset.action??'');
      if (target.dataset.action==='move'||through) {
        event.preventDefault();
        if (through) store.removeSketchPoint(through[1]); else store.insertSketchPoint(worldPoint(event));
        return;
      }
    }
    // A second press on a selected shape opens its name; on a free curve, whose body takes a new point, the name itself does.
    if (sameAction&&currentState.selectedId===rawId&&nameable(rawId)) { event.preventDefault(); editName(rawId); return; }
    const pickedId=double&&outermostGroup(currentState,rawId)?rawId:canvasPick(currentState,rawId);
    const object = objectsOf(currentState).find((item) => item.id === pickedId);
    if (!object) return;
    if (currentState.handSelected && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();svg.focus({preventScroll:true});store.selectObject(object.id,{toggle:true});return;
    }
    const controller=interactionFor(object);
    if (!controller.canDrag(object,target.dataset.action)) {event.preventDefault();store.selectObject(object.id);return;}
    const anchor=controller.start(object,interactionContext());
    if (!anchor) return;
    const startPatch=controller.startPatch(object,anchor);
    const { rebase, ...placed } = startPatch;
    // Pressing an inner point of a free curve gives it the tangent and reach handles.
    if (object.type==='sketch') {
      const action=target.dataset.action, through=/^sketch-point:(.+)$/.exec(action??'');
      if (through) store.focusSketchPoint(object.id,`through:${through[1]}`);
      else if (action==='sketch-middle') store.focusSketchPoint(object.id,'anchor');
    }
    // The start patch (a line's re-anchoring) waits for the drag: a press that only selects edits nothing.
    drag = { pointerId: event.pointerId, action: target.dataset.action, start: worldPoint(event), client: { x: event.clientX, y: event.clientY }, moving: false, startPatch, object: { ...structuredClone(object), ...placed, ...controller.dragSnapshot(object,interactionContext()) } };
    segmentSnap = null;
    snapTarget = null; tangentSnap = null;
    store.beginHistory();
    event.preventDefault();
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-dragging');
    store.selectObject(object.id);
  });
  const movePointer = (event) => {
    pointer = event;
    if (event.type === 'pointermove') tabbed = false;
    if (panning) {updatePan(event);return;}
    if (marquee) {updateMarquee(event);return;}
    const creation = activeCreation();
    if (!drag && creation?.tool.pointerMove(creation.session, event, creationContext)) return;
    if (!drag) {
      updateHover(event);
      updateSnapFeedback();
      return;
    }
    if (event.pointerId !== drag.pointerId) return;
    if (!drag.moving) {
      if (Math.hypot(event.clientX - drag.client.x, event.clientY - drag.client.y) < DRAG_START_PX) return;
      drag.moving = true; lastPress = null; // A drag between two presses makes them two single ones.
      store.updateSelected(drag.startPatch);
    }
    const point = worldPoint(event);
    applyInteraction(interactionFor(drag.object).drag(drag.object,drag.action,drag.start,point,event,interactionContext()));
  };
  svg.addEventListener('pointermove',movePointer);
  const refreshModifiers = event => {
    if (!['Alt','Shift'].includes(event.key)||!pointer||document.querySelector('dialog[open]')
      ||event.target?.closest?.('input,textarea,select,[contenteditable="true"]')) return;
    if (!drag&&!usesDrawingPointer(currentState)) return;
    movePointer({pointerId:pointer.pointerId,pointerType:pointer.pointerType,clientX:pointer.clientX,clientY:pointer.clientY,
      button:pointer.button,buttons:pointer.buttons,target:pointer.target,altKey:event.altKey,shiftKey:event.shiftKey,ctrlKey:event.ctrlKey,metaKey:event.metaKey});
  };
  document.addEventListener('keydown',refreshModifiers);
  document.addEventListener('keyup',refreshModifiers);
  const creationKey = event => {
    if (event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.isComposing||document.querySelector('dialog[open]')
      ||event.target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
    const creation=activeCreation();
    if (creation?.tool.keyDown(creation.session,event,creationContext)) { event.preventDefault(); openPending(); }
  };
  document.addEventListener('keydown',creationKey);
  const stopDrag = (event) => {
    if (panning) { if (panning.pointerId === event.pointerId) endPan(); return; }
    const creation = activeCreation();
    if (event.type==='pointercancel') pendingName=null;
    if (event.type==='pointercancel'&&!drag) {
      pointer=null;snapTarget=null;segmentSnap=null;
      creation?.tool.clearHover(creation.session,creationContext);updateSnapFeedback();
    }
    if (marquee?.pointerId===event.pointerId) {
      if (event.type==='pointerup') {
        updateMarquee(event);
        const previous=marquee;marquee=null;
        if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
        if (!previous.active && !previous.additive) store.selectObject(null);
        else render();
      } else cancelMarquee();
      return;
    }
    if (!drag) creation?.tool.pointerEnd(creation.session, event, creationContext);
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.moving) recordGestureLinks(drag.object, drag.action, { snapTarget, tangentSnap });
    drag = null;
    snapTarget = null;
    tangentSnap = null;
    segmentSnap = null;
    svg.classList.remove('is-dragging');
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    store.endHistory();
    render();
  };
  svg.addEventListener('blur', () => { delete svg.dataset.pointerFocus; });
  svg.addEventListener('pointerenter', (event) => { pointer = event; tabbed = false; updateSnapFeedback(); });
  svg.addEventListener('pointerleave', () => {
    if (drag || marquee || panning) return;
    pointer = null; segmentSnap=null; snapTarget=null; hover=null; applyHover();
    const creation = activeCreation();
    creation?.tool.clearHover(creation.session, creationContext);
    updateSnapFeedback();
  });
  // The paper scrolled under a resting pointer: what is under it now has changed.
  const deskMoved = () => { if (pointer && !drag && !marquee && !panning) updateSnapFeedback(); };
  desk?.addEventListener('scroll', deskMoved);
  svg.addEventListener('pointerup', stopDrag);
  svg.addEventListener('pointerup', openPending);
  svg.addEventListener('pointercancel', stopDrag);
  svg.addEventListener('lostpointercapture', stopDrag);
  svg.addEventListener('keydown', (event) => {
    if (event.key==='Escape' && marquee) {event.preventDefault();event.stopPropagation();cancelMarquee();return;}
    const target = event.target.closest('[data-id]');
    if (!target) return;
    const keys = ['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const id = target.dataset.id, picked = canvasPick(currentState, id);
    if (isOperationMode(currentState)) { if (['Enter',' '].includes(event.key)) store.pickOperand(id); return; }
    const action = target.dataset.action;
    const label = target.getAttribute('aria-label');
    if ((event.ctrlKey || event.metaKey) && ['Enter',' '].includes(event.key)) {store.selectObject(picked,{toggle:true});return;}
    store.selectObject(picked);
    const line = objectsOf(currentState).find((item) => item.id === picked);
    if (!line) return;
    if (event.key.startsWith('Arrow')) {
      // A nudge re-places the shape by hand: its alignments for the moved parts are forgotten.
      store.beginHistory();
      const result=interactionFor(line).keyboard(line,action,event,interactionContext());
      applyInteraction(result);
      if (result?.patch) recordGestureLinks(line.type==='group'?{...line,members:result.patch.members}:line,action,{});
      store.endHistory();
    }
    // Rendering recreates SVG nodes, so restore keyboard focus to the same control.
    [...svg.querySelectorAll('[data-id]')].find((node) => node.dataset.id === id && node.getAttribute('aria-label') === label)?.focus();
  });

  const observer = new ResizeObserver(render);
  observer.observe(container);
  const unsubscribe = store.subscribe((state) => {
    if (state.historyRevision!==currentState.historyRevision || state.activeDiagramId!==currentState.activeDiagramId
      ||toolModeOf(state)!==toolModeOf(currentState)||state.pointSnap!==currentState.pointSnap) {
      snapTarget=null;tangentSnap=null;segmentSnap=null;
    }
    if (state.historyRevision !== currentState.historyRevision || state.activeDiagramId !== currentState.activeDiagramId
      || !state.segmentSnap) segmentSnap = null;
    if (marquee && (!state.handSelected || state.historyRevision!==currentState.historyRevision)) cancelMarquee(false);
    // Every tool drops its own stale draft, including tools that were just switched off.
    for (const [mode, tool] of Object.entries(CREATION_TOOLS)) tool.sync(creationSessions[mode], state, currentState, creationContext);

    if (state.historyRevision !== currentState.historyRevision && drag) {
      const pointerId = drag.pointerId;
      drag = null;
      tangentSnap = null;
      svg.classList.remove('is-dragging');
      if (svg.hasPointerCapture(pointerId)) svg.releasePointerCapture(pointerId);
    }
    currentState = state;
    render();
  });
  return () => { observer.disconnect(); unsubscribe(); desk?.removeEventListener('scroll', deskMoved); document.removeEventListener('keydown',refreshModifiers); document.removeEventListener('keyup',refreshModifiers); document.removeEventListener('keydown',creationKey); document.removeEventListener('keydown',spaceKey,true); document.removeEventListener('keyup',spaceKey,true); window.removeEventListener('blur',dropSpace);cancelMarquee(false); svg.remove(); };
}
