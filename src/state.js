import { autoName, isAutoName } from './graph/names.js';
import { objectModel } from './models/objects.js';
import { OBJECT_TYPES, OBJECT_COLLECTIONS } from './models/object-types.js';
import { TOOL_MODES, SUM_LABELS, toolModeFlags, toolModeOf, requestedToolMode, isOperationMode } from './tool-modes.js';
import { DEFAULT_AXIS_GAP, MIN_AXIS_GAP, MAX_AXIS_GAP } from './graph/display.js';
import { prepareDuplicate, planCopies, copyClosure, slopeCopyError } from './duplicate.js';
import { validPoint, rulerMetrics } from './graph/ruler.js';
import { normalizeSlope, directionOf } from './graph/math.js';
import { LINE_KINDS, LINE_STYLES, lineFromPoints, lineKindOf, lineParameter } from './graph/line-extent.js';
import { QUADRANT_MODES, PANEL_NAMES, panelSheet, clampZoom, clampPan, DEFAULT_LOWER_HEIGHT, MIN_LOWER_HEIGHT, MAX_LOWER_HEIGHT, DEFAULT_LEFT_WIDTH, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH } from './graph/viewport.js';
import { CURVE_PRESETS } from './graph/curve.js';
import { canReparent, objectsOf, descendantsOf, colorTargets, outermostGroup } from './objects.js';
import { sumError, sourceError } from './graph/sum.js';
import { clampPaperZoom } from './graph/page.js';
import { viewOnto } from './graph/opening-view.js';
import { CURVE_SHAPES } from './graph/drag-curve.js';
import { validSketch, projectOnLine, insertSketchPoint, removeSketchPoint, draftSketch } from './graph/sketch.js';
import { resolveRelations, canAttach, dependencyId } from './relations.js';
import { linkFor, otherEnd, replaceLinks, withoutShapes, withoutRole, LINK_ROLES } from './links.js';
import { INDIFFERENCE_FAMILIES } from './graph/indifference.js';
import { orientCurve, supportsOpposite } from './models/curve-families.js';
import { followBoxOrigin, defaultOppositeOrigin } from './graph/axes.js';
import { validFill, fillKey } from './graph/fill.js';
import { nextFillColor, nextFillLabel } from './graph/fill-style.js';

import { DEFAULT_STROKE, INK, ROLE_COLORS, sumColor } from './models/palette.js';


/** A new drawing is a market: price up, quantity to the right. An exchange box measures two goods. */
export const DEFAULT_AXIS_NAMES = Object.freeze({ x: 'Q', y: 'P' });
const GOODS = Object.freeze({ x: 'x', y: 'y' });
const usualAxisNames = mode => mode === 'edgeworth' ? GOODS : DEFAULT_AXIS_NAMES;
/** Give a graph another format; axis names nobody changed follow it, chosen ones stay. */
function setFormat(graph, mode) {
  const before = usualAxisNames(graph.quadrantMode), after = usualAxisNames(mode), names = graph.axisNames;
  graph.axisNames = Object.fromEntries(['x', 'y'].map(axis => [axis, names[axis] === before[axis] ? after[axis] : names[axis]]));
  graph.quadrantMode = mode;
}
/** Axis names of every panel graph but the upper-left one, which uses axisNames. */
const defaultPanelAxisNames = () => Object.fromEntries(Object.keys(PANEL_NAMES).filter(key => key !== 'upper').map(key => [key, { ...DEFAULT_AXIS_NAMES }]));

/** The name of a graph nobody has named; the screen shows it as an untitled drawing. */
export const DEFAULT_DIAGRAM_NAME = '그래프 1';

/** Internal mathematical coordinates; hierarchy only organizes objects. */
export function createStore() {
  const state = {
    selectedIds: [],
    ...Object.fromEntries(OBJECT_COLLECTIONS.map(collection => [collection, []])), objectOrder: [], links: [],
    ...toolModeFlags('hand'), fillColor: INK.blue, fillAutoColor: true, fillOpacity: 0.16, strokeColor: DEFAULT_STROKE,
    selectedId: null, indifferenceOpposite: false, sketchMode: 'auto', curveShape: 'in', sketchFocus: null, activeTool: 'point', rulerSelected: false, segmentSnap: true, lineKind: 'segment', lineStyle: 'solid', sumDirection: 'horizontal', pointSnap: true, pointCoordinates: false, showGrid: false,
    quadrantMode: 'first', axisNames: { ...DEFAULT_AXIS_NAMES }, boxSize: { width: 10, height: 8 }, boxAxisNames: { x: 'xᴮ', y: 'yᴮ' }, faceAxisName: 'Q′', lowerHeight: DEFAULT_LOWER_HEIGHT, leftWidth: DEFAULT_LEFT_WIDTH, panelAxisNames: defaultPanelAxisNames(), axisGapEnabled: false, axisGap: DEFAULT_AXIS_GAP,
  };
  let nextId = 1, nextCurveId = 1, nextPointId = 1, nextGroupId = 1, nextRulerId = 1;
  let nextSumId = 1;
  let nextSketchId = 1;
  let nextFillId = 1, nextTextId = 1;
  let nextLinkId = 1;
  /** Magnet alignments of a placed or moved shape: { role: candidate }. */
  const linksFor = (subjectId, snaps = {}) => {
    const links = [];
    for (const [role, candidate] of Object.entries(snaps ?? {})) {
      const link = linkFor(`link-${nextLinkId}`, subjectId, role, candidate);
      if (link) { links.push(link); nextLinkId++; }
    }
    return links;
  };
  const listeners = new Set();
  const setSelection = ids => {
    const requested=new Set(ids);
    state.selectedIds=objectsOf(state).filter(object=>requested.has(object.id)).map(object=>object.id);
    state.selectedId=state.selectedIds.length===1?state.selectedIds[0]:null;
  };
  // The only writer of tool-mode flags; each mode's selection rule lives in TOOL_MODES.
  const enterToolMode = mode => {
    const spec = TOOL_MODES[mode], selected = new Set(state.selectedIds);
    Object.assign(state, toolModeFlags(mode));
    spec.enter?.(state);
    if (spec.keepSelection && !spec.keepSelection(objectsOf(state).filter(object => selected.has(object.id)))) setSelection([]);
  };
  // Each registered collection is part of a diagram document, its history and deletion.
  const documentKeys = [...OBJECT_COLLECTIONS, 'objectOrder', 'links', 'quadrantMode', 'axisNames', 'boxSize', 'boxAxisNames', 'faceAxisName', 'lowerHeight', 'leftWidth', 'panelAxisNames', 'showGrid', 'axisGapEnabled', 'axisGap'];
  const emptyDocument = () => ({ ...Object.fromEntries(OBJECT_COLLECTIONS.map(collection => [collection, []])), objectOrder: [], links: [], quadrantMode: 'first', axisNames: { ...DEFAULT_AXIS_NAMES }, boxSize: { width: 10, height: 8 }, boxAxisNames: { x: 'xᴮ', y: 'yᴮ' }, faceAxisName: 'Q′', lowerHeight: DEFAULT_LOWER_HEIGHT, leftWidth: DEFAULT_LEFT_WIDTH, panelAxisNames: defaultPanelAxisNames(), axisGapEnabled: false, axisGap: DEFAULT_AXIS_GAP, showGrid: false });
  const newDiagram = () => ({ id: 'diagram-1', name: DEFAULT_DIAGRAM_NAME, flipX: false, flipY: false, ...emptyDocument() });
  let diagrams = [newDiagram()];
  let activeDiagramId = 'diagram-1';
  const views = new Map(); // diagram id → { zoom, pan, mode, paperZoom }; kept out of documentState on purpose
  // A pan belongs to the format it was made in: another format starts at its own origin.
  const viewOf = diagram => {
    const view = views.get(diagram.id);
    return { zoom: view?.zoom ?? 1, pan: clampPan(view?.mode === diagram.quadrantMode ? view.pan : null, diagram.quadrantMode), paperZoom: view?.paperZoom ?? 1 };
  };
  const syncDiagram = () => Object.assign(diagrams.find(d => d.id === activeDiagramId), Object.fromEntries(documentKeys.map(key => [key, state[key]])));
  const loadDiagram = () => {
    const diagram = diagrams.find(d => d.id === activeDiagramId);
    for (const key of documentKeys) state[key] = diagram[key];
    setSelection([]);
  };
  const documentState = () => {
    syncDiagram();
    return {
      document: structuredClone({ diagrams: diagrams.map(diagram => ({
        ...diagram,
        ...Object.fromEntries(OBJECT_COLLECTIONS.map(key => [key, diagram[key].map(({ collapsed, ...object }) => object)])),
      })) }),
      activeDiagramId, selectedId: state.selectedId, selectedIds: [...state.selectedIds],
    };
  };
  const different = (a, b) => JSON.stringify(a.document) !== JSON.stringify(b.document);
  let baseline = documentState(), transaction = null, restoring = false, historyRevision = 0;
  const past = [], future = [];
  const remember = (entry) => { past.push(entry); if (past.length > 100) past.shift(); };
  const pendingChange = () => transaction && different(transaction, documentState());
  const snapshot = () => {
    syncDiagram();
    const active = diagrams.find(d => d.id === activeDiagramId);
    return {
      ...structuredClone(state), diagrams: structuredClone(diagrams).map(d => ({ ...d, ...viewOf(d) })),
      ...viewOf(active),
      fillColor: state.fillAutoColor ? nextFillColor(state.fills) : state.fillColor, fillNextLabel: nextFillLabel(state.fills),
      activeDiagramId, flipX: active.flipX, flipY: active.flipY,
      canUndo: past.length > 0 || Boolean(pendingChange()), canRedo: future.length > 0 && !pendingChange(), historyRevision,
    };
  };
  const emit = () => {
    resolveRelations(state);
    syncDiagram();
    const next = documentState();
    if (!restoring && different(baseline, next)) {
      if (!transaction) remember(baseline);
      future.length = 0;
    }
    baseline = next;
    for (const listener of listeners) listener(snapshot());
  };
  const endHistory = () => {
    if (!transaction) return;
    if (pendingChange()) { remember(transaction); future.length = 0; }
    transaction = null;
    emit();
  };
  const restore = (entry) => {
    syncDiagram();
    const folds = new Map(diagrams.flatMap(d => objectsOf(d)).map(({ id, collapsed }) => [id, collapsed]));
    ({ diagrams } = structuredClone(entry.document));
    activeDiagramId = entry.activeDiagramId;
    for (const diagram of diagrams) for (const object of objectsOf(diagram)) object.collapsed = folds.get(object.id) ?? false;
    loadDiagram();
    setSelection(entry.selectedIds ?? (entry.selectedId?[entry.selectedId]:[]));
    historyRevision++;
    restoring = true;
    emit();
    restoring = false;
  };
  const add = (collection, object, snaps = null) => {
    object.parentId = null;
    object.collapsed = false;
    state[collection].push(object);
    state.objectOrder.push(object.id);
    if (snaps) state.links = [...state.links, ...linksFor(object.id, snaps)];
    // Every creation ends in the selection tool with the new object selected,
    // so it can be moved or edited at once. Tools never stay armed after one result.
    enterToolMode('hand');
    setSelection([object.id]);
    emit();
    return object.id;
  };
  // What Ctrl+C or Ctrl+X took, as it was then: { objects, links, roots }. Not part of a document or its history.
  let clipboard = null;
  const copyId = type => type === 'line' ? `line-${nextId++}` : type === 'curve' ? `curve-${nextCurveId++}` : type === 'sketch' ? `sketch-${nextSketchId++}`
    : type === 'point' ? `point-${nextPointId++}` : type === 'text' ? `text-${nextTextId++}` : `group-${nextGroupId++}`;
  /**
   * Put copies of `sources` (a copyClosure, of this graph or of the clipboard) into the active graph
   * as one history step. The primary shape takes slopeFactor. A binding or link among the copied
   * shapes is copied with them; one that reaches outside the set is not, as drawing stays free.
   * Returns the map from source id to copy id, or null with nothing changed.
   */
  const insertCopies = (sources, { primaryId, slopeFactor = 1, links = [], firstStep = 1, keepNames = false }) => {
    const current = objectsOf(state), plan = planCopies(sources, current, { primaryId, slopeFactor, firstStep, keepNames });
    if (!plan) return null;
    const { copies, delta } = plan;
    endHistory();
    const names = new Set(current.map(object => object.name));
    for (const object of copies) {
      const base = object.name;
      let index = 2;
      // Names on the sheet go on as D, D′, D′′; automatic ones take a number. A note may repeat another.
      while (object.type !== 'text' && names.has(object.name)) {
        const suffix = isAutoName(base) || object.type === 'group' ? ` ${index++}` : '′'.repeat(index++ - 1);
        object.name = `${base.slice(0, 80 - suffix.length)}${suffix}`;
      }
      names.add(object.name);
    }
    const copyOf = new Map(sources.map((source, index) => [source.id, copyId(copies[index].type)])), present = new Set(current.map(object => object.id));
    copies.forEach((object, index) => {
      const source = sources[index];
      object.id = copyOf.get(source.id);
      // A relation inside the copied set (a free curve on a copied line) is copied with it.
      if (source.binding && copyOf.has(source.binding.sourceId) && 'binding' in object) object.binding = { ...structuredClone(source.binding), sourceId: copyOf.get(source.binding.sourceId) };
      object.parentId = copyOf.get(source.parentId) ?? (present.has(source.parentId) ? source.parentId : null);
      state[OBJECT_TYPES[object.type].collection].push(object); state.objectOrder.push(object.id);
    });
    // An axis stays where it is: a link to a horizontal axis survives a sideways shift, to a vertical one an up-down shift.
    const kept = id => copyOf.has(id) || (id.startsWith('axis-') && (id.endsWith('-x') ? !delta.y : id.endsWith('-y') ? !delta.x : false));
    const copiedLinks = links.filter(link => link.ids.every(kept)).map(link => ({ ...structuredClone(link), id: `link-${nextLinkId++}`,
      ids: link.ids.map(id => copyOf.get(id) ?? id), ...(link.at ? { at: { x: link.at.x + delta.x, y: link.at.y + delta.y } } : {}) }));
    if (copiedLinks.length) state.links = [...state.links, ...copiedLinks];
    enterToolMode('hand');
    historyRevision++;
    return copyOf;
  };
  /** The range one graph's page shows and the size of its paper: not part of the document, its history or the JSON. */
  const setDiagramView = (id, patch) => {
    const diagram = diagrams.find(d => d.id === id);
    if (!diagram) return;
    const current = viewOf(diagram), mode = diagram.quadrantMode;
    const next = { zoom: clampZoom(patch.zoom ?? current.zoom), pan: clampPan(patch.pan ?? current.pan, mode), paperZoom: clampPaperZoom(patch.paperZoom ?? current.paperZoom) };
    if (next.zoom === current.zoom && next.pan.x === current.pan.x && next.pan.y === current.pan.y && next.paperZoom === current.paperZoom) return;
    views.set(id, { ...next, mode });
    emit();
  };
  /** New ids continue after the highest number a loaded drawing uses. */
  const resumeIds = () => {
    const next = collection => 1 + Math.max(0, ...state[collection].map(({ id }) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0)));
    nextId = next('lines'); nextCurveId = next('curves'); nextPointId = next('points'); nextGroupId = next('groups'); nextRulerId = next('rulers');
    nextSumId = next('sums'); nextSketchId = next('sketches'); nextFillId = next('fills'); nextTextId = next('texts'); nextLinkId = next('links');
  };
  /** What an operation made comes into sight when it lands outside the page, as a sum of two high lines does. */
  const showMade = id => { if (id) setDiagramView(activeDiagramId, viewOnto(snapshot(), [id])); return id; };
  return {
    getState: snapshot,
    /** The whole drawing as plain data at full precision, for loadDocument. */
    getDocument: () => documentState().document,
    /** Replace the drawing: one from getDocument or parseDocument, or a blank one. The undo history starts over. */
    loadDocument(document = null) {
      const blank = newDiagram(), saved = structuredClone(document?.diagrams?.[0] ?? {});
      const diagram = { ...blank, ...saved, id: blank.id, name: saved.name || blank.name, panelAxisNames: { ...blank.panelAxisNames, ...saved.panelAxisNames } };
      for (const collection of OBJECT_COLLECTIONS) for (const object of diagram[collection]) object.collapsed ??= object.type === 'group';
      transaction = null; past.length = 0; future.length = 0; views.clear();
      diagrams = [diagram]; activeDiagramId = diagram.id;
      loadDiagram(); resumeIds(); state.sketchFocus = null; state.strokeColor = DEFAULT_STROKE;
      enterToolMode('hand');
      historyRevision++;
      restoring = true;
      try { emit(); } finally { restoring = false; }
    },
    setDiagramView,
    setView(patch) { setDiagramView(activeDiagramId, patch); },
    selectDiagram(id) {
      if (id === activeDiagramId || !diagrams.some(d => d.id === id)) return;
      if (isOperationMode(state)) enterToolMode('hand');
      endHistory(); syncDiagram(); activeDiagramId = id; loadDiagram(); historyRevision++; emit();
    },
    /** The workspace dialog's format choice for the graph (and the Edgeworth box totals). */
    configureWorkspace(quadrantMode, { boxSize = null } = {}) {
      if (!Object.hasOwn(QUADRANT_MODES, quadrantMode)) return false;
      endHistory(); syncDiagram();
      const diagram = diagrams.find(d => d.id === activeDiagramId);
      setFormat(diagram, quadrantMode);
      if (quadrantMode === 'edgeworth') {
        const previous = { ...diagram.boxSize };
        for (const key of ['width', 'height']) if (Number.isFinite(boxSize?.[key]) && boxSize[key] >= 1 && boxSize[key] <= 100) diagram.boxSize[key] = boxSize[key];
        followBoxOrigin(diagram, previous);
      }
      loadDiagram(); historyRevision++; emit();
      return true;
    },
    updateDiagram(patch) {
      const diagram = diagrams.find(d => d.id === activeDiagramId);
      if (typeof patch.name === 'string') diagram.name = patch.name.slice(0, 80);
      for (const axis of ['flipX', 'flipY']) if (typeof patch[axis] === 'boolean') diagram[axis] = patch[axis];
      emit();
    },
    beginHistory() { if (!transaction) transaction = documentState(); },
    endHistory,
    undo() {
      endHistory();
      if (!past.length) return false;
      future.push(documentState());
      restore(past.pop());
      return true;
    },
    redo() {
      endHistory();
      if (!future.length) return false;
      remember(documentState());
      restore(future.pop());
      return true;
    },
    clearAll() {
      endHistory();
      if (!state.objectOrder.length) return false;
      for (const key of [...OBJECT_COLLECTIONS, 'objectOrder', 'links']) state[key] = [];
      setSelection([]);
      historyRevision++;
      emit();
      return true;
    },
    update(patch) {
      const mode = requestedToolMode(patch, toolModeOf(state));
      if (mode) enterToolMode(mode);
      if (typeof patch.fillColor === 'string' && /^#[0-9a-f]{6}$/i.test(patch.fillColor)) { state.fillColor = patch.fillColor; state.fillAutoColor = false; }
      if (Number.isFinite(patch.fillOpacity)) state.fillOpacity = Math.max(0.1, Math.min(0.6, patch.fillOpacity));
      if (['auto','horizontal','vertical'].includes(patch.sketchMode)) state.sketchMode=patch.sketchMode;
      if (CURVE_SHAPES.includes(patch.curveShape)) state.curveShape = patch.curveShape;
      if (typeof patch.axisGapEnabled === 'boolean') state.axisGapEnabled = patch.axisGapEnabled;
      if (Number.isFinite(patch.axisGap)) state.axisGap = Math.max(MIN_AXIS_GAP, Math.min(MAX_AXIS_GAP, patch.axisGap));
      if (typeof patch.showGrid === 'boolean') state.showGrid = patch.showGrid;
      if (typeof patch.pointSnap === 'boolean') state.pointSnap = patch.pointSnap;
      if (typeof patch.pointCoordinates === 'boolean') state.pointCoordinates = patch.pointCoordinates;
      // The ruler tool is intentionally disabled until its behavior is redesigned.
      state.rulerSelected = false;
      if (typeof patch.segmentSnap === 'boolean') state.segmentSnap = patch.segmentSnap;
      if (LINE_KINDS.includes(patch.lineKind)) state.lineKind = patch.lineKind;
      if (LINE_STYLES.includes(patch.lineStyle)) state.lineStyle = patch.lineStyle;
      if (Object.hasOwn(QUADRANT_MODES, patch.quadrantMode) && patch.quadrantMode !== state.quadrantMode) setFormat(state, patch.quadrantMode);
      if (['select', 'point'].includes(patch.activeTool)) state.activeTool = patch.activeTool;
      for (const axis of ['x', 'y']) {
        if (typeof patch.axisNames?.[axis] === 'string') state.axisNames[axis] = patch.axisNames[axis].slice(0, 80);
        if (typeof patch.boxAxisNames?.[axis] === 'string') state.boxAxisNames[axis] = patch.boxAxisNames[axis].slice(0, 80);
        for (const key of Object.keys(state.panelAxisNames)) if (typeof patch.panelAxisNames?.[key]?.[axis] === 'string') {
          state.panelAxisNames = { ...state.panelAxisNames, [key]: { ...state.panelAxisNames[key], [axis]: patch.panelAxisNames[key][axis].slice(0, 80) } };
        }
      }
      if (typeof patch.faceAxisName === 'string') state.faceAxisName = patch.faceAxisName.slice(0, 80);
      if (Number.isFinite(patch.lowerHeight) && patch.lowerHeight >= MIN_LOWER_HEIGHT && patch.lowerHeight <= MAX_LOWER_HEIGHT) state.lowerHeight = patch.lowerHeight;
      if (Number.isFinite(patch.leftWidth) && patch.leftWidth >= MIN_LEFT_WIDTH && patch.leftWidth <= MAX_LEFT_WIDTH) state.leftWidth = patch.leftWidth;
      const previousBox={...state.boxSize};
      for (const key of ['width','height']) if (Number.isFinite(patch.boxSize?.[key]) && patch.boxSize[key]>=1 && patch.boxSize[key]<=100) state.boxSize[key]=patch.boxSize[key];
      followBoxOrigin(state,previousBox);
      if (typeof patch.indifferenceOpposite === 'boolean') state.indifferenceOpposite = patch.indifferenceOpposite;
      emit();
    },
    setToolMode(mode) {
      if (!Object.hasOwn(TOOL_MODES, mode)) return false;
      enterToolMode(mode); emit(); return true;
    },
    /** Tool buttons toggle their mode; leaving any mode returns to selection. */
    toggleToolMode(mode) {
      return this.setToolMode(toolModeOf(state) === mode ? 'hand' : mode);
    },
    /**
     * Without points: the default line of earlier versions. With two points: the line
     * tool's result, anchored at the first point, as a line, ray or segment.
     */
    addLine(from, to, { kind = 'line', style = 'solid', snaps = null } = {}) {
      if (from !== undefined || to !== undefined) {
        if (!validPoint(from) || !validPoint(to)) return null;
        const geometry = lineFromPoints(from, to, LINE_KINDS.includes(kind) ? kind : 'line');
        if (!geometry) return null;
        const label = { line: '직선', ray: '반직선', segment: '선분' }[lineKindOf(geometry)];
        const line = { id: `line-${nextId}`, type: 'line', name: autoName(label, nextId++),
          anchor: geometry.anchor, slope: geometry.slope, color: state.strokeColor };
        if (geometry.extent) line.extent = geometry.extent;
        if (style === 'dashed') line.style = 'dashed';
        // Drawn leftward or down: the first click is the stored end, not the start.
        const reversed = lineParameter(geometry, to) < 0;
        return add('lines', line, snaps && reversed ? Object.fromEntries(Object.entries(snaps).map(([role, snap]) => [otherEnd(role), snap])) : snaps);
      }
      const index = nextId - 1;
      const box = state.quadrantMode === 'edgeworth' ? state.boxSize : null;
      return add('lines', {
        id: `line-${nextId}`, type: 'line', name: autoName('직선', nextId++),
        slope: [1, -1, 0.5, -0.5, 0, 2][(box ? state.lines.length : index) % 6] * (box ? box.height / box.width : 1),
        anchor: box ? { x: box.width / 2, y: box.height / 2 } : { x: (state.quadrantMode === 'first' || panelSheet(state.quadrantMode)) ? 3 : 0, y: (state.quadrantMode === 'all' ? 0 : 3) + (index % 5) * 0.6 }, color: state.strokeColor,
      });
    },
    addCurve(placement = {}) {
      const index = nextCurveId++;
      const variant = Object.hasOwn(CURVE_PRESETS,placement.variant) ? placement.variant : index % 2 === 1 ? 'descending' : 'ascending';
      const preset = CURVE_PRESETS[variant];
      return add('curves', {
        id: `curve-${index}`, type: 'curve', name: autoName('곡선', index),
        variant, slope: preset.slope, color: state.strokeColor,
        span: Number.isFinite(placement.span) && placement.span > 0 ? placement.span : 3, bend: 0.25,
        anchor: Number.isFinite(placement.anchor?.x) && Number.isFinite(placement.anchor?.y)
          ? { ...placement.anchor } : { x: (state.quadrantMode === 'first' || panelSheet(state.quadrantMode)) ? 4 : 0, y: state.quadrantMode === 'all' ? 0 : 4 },
      });
    },
    addIndifference(family, placement={}) {
      if (!Object.hasOwn(INDIFFERENCE_FAMILIES,family)) return null;
      const index=nextCurveId++,preset=INDIFFERENCE_FAMILIES[family];
      const anchor=validPoint(placement.anchor)?{x:Math.max(0.1,placement.anchor.x),y:Math.max(0.1,placement.anchor.y)}:{x:3,y:3};
      const curve={id:`curve-${index}`,type:'curve',family,name:autoName(preset.label,index),color:state.strokeColor,anchor,shape:1,linearAxis:'y'};
      // A mirrored curve is drawn from the opposite origin; its own coordinates set the default shape.
      const opposite=Boolean(placement.opposite)&&supportsOpposite(curve)&&orientCurve(curve,true,validPoint(placement.oppositeOrigin)?placement.oppositeOrigin:defaultOppositeOrigin(state,anchor));
      const ownX=opposite?curve.oppositeOrigin.x-anchor.x:anchor.x;
      if (family==='quasilinear') curve.shape=Math.max(0.2,Math.min(20,ownX*0.7));
      return add('curves',curve);
    },
    /**
     * A drawn curve: start → `before` → anchor → `after` → end, in that order. The extra points
     * ({ point, tangent?, snap? }) become through points; each snap is recorded as a link of its
     * through point.
     */
    addSketch(start, end, anchor, { lineId=null, tangent=null, mode=state.sketchMode, snaps=null, before=[], after=[] } = {}) {
      if (![start,end,anchor].every(validPoint)) return null;
      const target=state.lines.find(line=>line.id===lineId);
      const projection=target ? projectOnLine(anchor,target) : null;
      const inner=[...before,{ point:projection?.point ?? anchor, tangent },...after];
      const drafted=draftSketch({ start, end, inner, anchorIndex:before.length,
        anchorTangent:mode==='horizontal' ? {x:1,y:0} : mode==='vertical' ? {x:0,y:1} : null });
      if (!drafted) return null;
      const extraSnaps=Object.fromEntries(inner.map((knot,index)=>[`through:${drafted.ids[index]}`,knot.snap]).filter(([role,snap],index)=>snap&&index!==before.length));
      const index=nextSketchId++;
      return add('sketches',{...drafted.curve,id:`sketch-${index}`,type:'sketch',name:autoName('자유 곡선',index),color:state.strokeColor,
        binding:target ? {kind:'tangent',sourceId:target.id,parameter:projection.parameter,direction:directionOf(target.slope)}:null },
        snaps||before.length||after.length ? { ...snaps, ...extraSnaps } : null);
    },
    attachSelectedToLine(lineId) {
      const curve=state.sketches.find(curve=>curve.id===state.selectedId), line=state.lines.find(line=>line.id===lineId);
      if (!curve || !line || !canAttach(state,curve.id,line.id)) return false;
      const projection=projectOnLine(curve.anchor,line);
      if (!validSketch({...curve,anchor:projection.point})) return false;
      curve.binding={kind:'tangent',sourceId:line.id,parameter:projection.parameter,direction:directionOf(line.slope)}; emit(); return true;
    },
    detachSelected() {
      const object=objectsOf(state).find(object=>object.id===state.selectedId);
      if (!object?.binding) return false;
      object.binding=null; emit(); return true;
    },
    /**
     * Add a through point to the selected sketch where `at` is nearest on it; the curve keeps
     * its shape. The new point gets the tangent and reach handles. One history step.
     */
    insertSketchPoint(at) {
      const curve=state.sketches.find(curve=>curve.id===state.selectedId);
      const result=curve && insertSketchPoint(curve,at);
      if (!result) return null;
      endHistory();
      Object.assign(curve,result.curve);
      state.sketchFocus={sketchId:curve.id,key:`through:${result.id}`};
      historyRevision++;
      emit();
      return result.id;
    },
    /** Remove one through point of the selected sketch, with the links recorded for it. */
    removeSketchPoint(id) {
      const curve=state.sketches.find(curve=>curve.id===state.selectedId);
      const next=curve && removeSketchPoint(curve,id);
      if (!next) return false;
      endHistory();
      delete curve.through;
      Object.assign(curve,next);
      state.links=withoutRole(state.links,curve.id,`through:${id}`);
      state.sketchFocus=null;
      historyRevision++;
      emit();
      return true;
    },
    /** Which inner point of a sketch shows the tangent and reach handles (view state only). */
    focusSketchPoint(sketchId,key) {
      const next=key&&key!=='anchor'?{sketchId,key}:null;
      if (JSON.stringify(next)===JSON.stringify(state.sketchFocus)) return;
      state.sketchFocus=next; emit();
    },
    markMinimum() {
      const source=state.sketches.find(curve=>curve.id===state.selectedId);
      if (!source) return null;
      source.showMinimum = true; emit(); return source.id;
    },
    lineThroughSelectedPoint({follow=true,slope=1}={}) {
      const point=state.points.find(point=>point.id===state.selectedId);
      if (!point) return null;
      const index=nextId++;
      return add('lines',{id:`line-${index}`,type:'line',name:autoName('통과 직선',index),color:state.strokeColor,anchor:{...point.anchor},slope:normalizeSlope(slope),binding:follow ? {kind:'through-point',sourceId:point.id}:null});
    },
    addSum(sourceIds, { direction = 'vertical', nonnegative = true } = {}) {
      if (!Array.isArray(sourceIds) || new Set(sourceIds).size !== sourceIds.length) return null;
      const sources = sourceIds.map(id => [...state.lines, ...state.curves].find(source => source.id === id));
      if (sumError(sources, direction)) return null;
      endHistory();
      const index = nextSumId++;
      return add('sums', { id: `sum-${index}`, type: 'sum', name: autoName(direction === 'vertical' ? '수직합' : '수평합', index),
        direction, nonnegative: Boolean(nonnegative), sourceIds: [...sourceIds], color: sumColor(index - 1) });
    },
    /**
     * 기울기 2배: copy the selected line with twice its slope, or wait for a press on one (pickOperand).
     * Asked again while waiting, it stops. Returns the copy's id, if one was made.
     */
    startSlopeCopy() {
      if (state.duplicatePanel) { this.setToolMode('hand'); return null; }
      if (!slopeCopyError(objectsOf(state).find(object => object.id === state.selectedId))) return showMade(this.duplicateSelected({ slopeFactor: 2, includeChildren: false }));
      setSelection([]); enterToolMode('duplicate'); emit();
      return null;
    },
    /** 수평합·수직합: add the selected strokes at once, or wait for two presses; one already selected counts as the first. */
    startSum(direction) {
      if (!Object.hasOwn(SUM_LABELS, direction)) return null;
      if (state.sumPanel && state.sumDirection === direction) { this.setToolMode('hand'); return null; }
      const sources = objectsOf(state).filter(object => state.selectedIds.includes(object.id) && !sourceError(object, direction)).map(object => object.id);
      if (sources.length > 1) return showMade(this.addSum(sources, { direction }));
      state.sumDirection = direction; setSelection(sources); enterToolMode('sum'); emit();
      return null;
    },
    /** A press on a shape while an operation waits for one. A second press takes an operand back. Returns what was made. */
    pickOperand(id) {
      const object = objectsOf(state).find(item => item.id === id);
      if (state.duplicatePanel && !slopeCopyError(object)) { setSelection([id]); return showMade(this.duplicateSelected({ slopeFactor: 2, includeChildren: false })); }
      if (!state.sumPanel || sourceError(object, state.sumDirection)) return null;
      const picked = state.selectedIds.includes(id) ? state.selectedIds.filter(other => other !== id) : [...state.selectedIds, id];
      if (picked.length > 1) return showMade(this.addSum(picked, { direction: state.sumDirection }));
      setSelection(picked); emit();
      return null;
    },
    addPoint(anchor, { snap = null } = {}) {
      if (!Number.isFinite(anchor?.x) || !Number.isFinite(anchor?.y)) return null;
      const index = nextPointId++;
      return add('points', {
        id: `point-${index}`, type: 'point', name: autoName('점', index),
        color: ROLE_COLORS.point, anchor: { x: anchor.x === 0 ? 0 : anchor.x, y: anchor.y === 0 ? 0 : anchor.y },
        showCoordinates: state.pointCoordinates,
      }, snap ? { anchor: snap } : null);
    },
    /** A note at `anchor`, the middle of its left edge. An empty one is not made. */
    addText(anchor, text) {
      const name = String(text ?? '').trim().slice(0, 80);
      if (!validPoint(anchor) || !name) return null;
      return add('texts', { id: `text-${nextTextId++}`, type: 'text', name, color: state.strokeColor, anchor: { ...anchor }, size: 'normal' });
    },
    addRuler(anchor, end) {
      if (!validPoint(anchor) || !validPoint(end)) return null;
      const length = rulerMetrics({ anchor, end }).length;
      if (!Number.isFinite(length) || length < 1e-8) return null;
      const index = nextRulerId++;
      return add('rulers', { id: `ruler-${index}`, type: 'ruler', name: `자 ${String(index).padStart(2, '0')}`,
        anchor: { ...anchor }, end: { ...end }, color: ROLE_COLORS.ruler, style: 'solid', showMeasurement: true });
    },
    addGroup() {
      const index = nextGroupId++;
      return add('groups', { id: `group-${index}`, type: 'group', name: `묶음 ${String(index).padStart(2, '0')}`, color: ROLE_COLORS.group });
    },
    /**
     * Bundle the selected shapes into one set: on the canvas a click then selects, drags,
     * copies and deletes them together. The set takes the place of its first member.
     */
    groupSelected() {
      const byId = new Map(objectsOf(state).map(object => [object.id, object])), selected = new Set(state.selectedIds);
      const insideSelected = object => { for (let p = object.parentId, seen = new Set(); p != null && !seen.has(p); p = byId.get(p)?.parentId) { seen.add(p); if (selected.has(p)) return true; } return false; };
      const members = state.selectedIds.map(id => byId.get(id)).filter(object => object && !insideSelected(object));
      if (members.length < 2) return null;
      endHistory();
      const parents = new Set(members.map(object => object.parentId ?? null)), index = nextGroupId++;
      const group = { id: `group-${index}`, type: 'group', name: `묶음 ${String(index).padStart(2, '0')}`, color: ROLE_COLORS.group,
        parentId: parents.size === 1 ? [...parents][0] : null, collapsed: true };
      state.groups.push(group);
      state.objectOrder.splice(Math.min(...members.map(object => state.objectOrder.indexOf(object.id))), 0, group.id);
      for (const object of members) object.parentId = group.id;
      enterToolMode('hand');
      setSelection([group.id]);
      historyRevision++;
      emit();
      return group.id;
    },
    /**
     * After a gesture re-placed parts of a shape: forget its old alignments for those roles and
     * record the magnet alignments it ended on ({ role: candidate }). `moving` holds shapes that
     * moved with it, whose mutual links stay. Part of the gesture's history step.
     */
    recordSnaps(subjectId, { roles = LINK_ROLES, snaps = {}, moving = null } = {}) {
      if (!objectsOf(state).some(object => object.id === subjectId)) return false;
      const next = replaceLinks(state.links, subjectId, roles, linksFor(subjectId, snaps), moving);
      if (JSON.stringify(next) === JSON.stringify(state.links)) return false;
      state.links = next;
      emit();
      return true;
    },
    /**
     * Paint the selection one color: a single shape, every shape in a selected set, or a
     * multi-selection. To recolor one member of a set, select it inside the set first.
     */
    colorSelected(color) {
      if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return false;
      const targets = colorTargets(state).filter(object => object.color !== color.toLowerCase());
      if (!targets.length) return false;
      for (const object of targets) object.color = color.toLowerCase();
      // The next line, curve or text goes on in the color just chosen for one.
      if (targets.some(object => !['point', 'fill'].includes(object.type))) state.strokeColor = color.toLowerCase();
      emit();
      return true;
    },
    /** Dissolve the selected sets; their members stay where they are and become the selection. */
    ungroupSelected() {
      const groups = state.groups.filter(group => state.selectedIds.includes(group.id));
      if (!groups.length) return false;
      endHistory();
      const removed = new Set(groups.map(group => group.id)), byId = new Map(objectsOf(state).map(object => [object.id, object]));
      const surviving = id => { while (removed.has(id)) id = byId.get(id)?.parentId ?? null; return id; };
      const freed = objectsOf(state).filter(object => removed.has(object.parentId) && !removed.has(object.id)).map(object => object.id);
      for (const object of byId.values()) object.parentId = surviving(object.parentId ?? null);
      state.groups = state.groups.filter(group => !removed.has(group.id));
      state.objectOrder = state.objectOrder.filter(id => !removed.has(id));
      setSelection(freed);
      historyRevision++;
      emit();
      return true;
    },
    addFill(region) {
      if (!validFill(region)) return null;
      const key = fillKey(region), existing = state.fills.find(fill => fillKey(fill) === key);
      if (existing) {
        if (!state.fillAutoColor) existing.color = state.fillColor;
        existing.opacity = state.fillOpacity;
        state.fillAutoColor = true;
        enterToolMode('hand'); setSelection([existing.id]); emit(); return existing.id;
      }
      const index = nextFillId++;
      const color = state.fillAutoColor ? nextFillColor(state.fills) : state.fillColor, label = nextFillLabel(state.fills);
      state.fillAutoColor = true;
      return add('fills', { id: `fill-${index}`, type: 'fill', name: `구역 ${label}`, label,
        color, opacity: state.fillOpacity, rings: structuredClone(region.rings), anchor: { ...region.rings[0][0] } });
    },
    selectObjects(ids) {
      if (!Array.isArray(ids)) return false;
      setSelection(ids);
      if (state.selectedIds.length && !state.duplicatePanel) enterToolMode('hand');
      emit();
      return true;
    },
    selectObject(id,{toggle=false}={}) {
      const object = objectsOf(state).find(item => item.id === id);
      if (id === null || object) {
        if (object && !state.duplicatePanel) enterToolMode('hand');
        setSelection(id===null?[]:toggle?(state.selectedIds.includes(id)?state.selectedIds.filter(selected=>selected!==id):[...state.selectedIds,id]):[id]);
        emit();
      }
    },
    /** One shape (with what is nested under it), its slope times slopeFactor; the copy is selected. */
    duplicateSelected(options = {}) {
      const source = objectsOf(state).find(object => object.id === state.selectedId);
      if (prepareDuplicate(source, options).error) return null;
      const sources = copyClosure(objectsOf(state), [source.id], { includeChildren: options.includeChildren !== false });
      const copyOf = insertCopies(sources, { primaryId: source.id, slopeFactor: options.slopeFactor ?? 1, links: state.links });
      if (!copyOf) return null;
      setSelection([copyOf.get(source.id)]);
      emit();
      return state.selectedId;
    },
    /** Ctrl+D: every selected shape (a set with its members) copied beside itself; the copies are selected. */
    duplicateSelection() {
      const roots = [...state.selectedIds], sources = copyClosure(objectsOf(state), roots);
      const primaryId = roots.find(id => sources.some(object => object.id === id));
      const copyOf = primaryId && insertCopies(sources, { primaryId, links: state.links });
      if (!copyOf) return null;
      setSelection(roots.filter(id => copyOf.has(id)).map(id => copyOf.get(id)));
      emit();
      return [...state.selectedIds];
    },
    /**
     * Ctrl+C: keep the selected shapes as they are now, with the links among them, for paste.
     * Sums and filled areas are not copied. The clipboard belongs to the app, not the system.
     */
    copySelection() {
      const sources = copyClosure(objectsOf(state), state.selectedIds), taken = new Set(sources.map(object => object.id));
      if (!sources.length) return 0;
      clipboard = { objects: structuredClone(sources), links: structuredClone(state.links.filter(link => link.ids.every(id => taken.has(id) || id.startsWith('axis-')))),
        roots: state.selectedIds.filter(id => taken.has(id)) };
      return clipboard.roots.length;
    },
    /** Ctrl+X: copy, then delete what was copied as one step. */
    cutSelection() {
      const count = this.copySelection();
      if (!count) return 0;
      setSelection(clipboard.roots);
      this.removeSelected();
      return count;
    },
    /** Ctrl+V: the clipboard into the active graph, where it was if that place is free, else beside it. */
    paste() {
      if (!clipboard) return null;
      const copyOf = insertCopies(structuredClone(clipboard.objects), { primaryId: clipboard.roots[0], links: clipboard.links, firstStep: 0, keepNames: true });
      if (!copyOf) return null;
      setSelection(clipboard.roots.map(id => copyOf.get(id)));
      emit();
      return [...state.selectedIds];
    },
    get canPaste() { return Boolean(clipboard); },
    /** Ctrl+A: every shape of the active graph, a set as one pick, as a canvas click would take it. */
    selectAll() {
      const ids = [...new Set(objectsOf(state).map(object => outermostGroup(state, object.id)?.id ?? object.id))];
      enterToolMode('hand');
      setSelection(ids);
      emit();
      return ids.length;
    },
    updateSelected(patch) {
      const object = objectsOf(state).find((item) => item.id === state.selectedId);
      if (!object) return;
      objectModel(object).applyPatch(patch, state);
      emit();
    },
    moveObject(id, parentId) {
      const objects = objectsOf(state);
      if (!canReparent(objects, id, parentId)) return false;
      objects.find((item) => item.id === id).parentId = parentId;
      if (parentId !== null) objects.find((item) => item.id === parentId).collapsed = false;
      emit();
      return true;
    },
    toggleCollapsed(id) {
      const object = objectsOf(state).find((item) => item.id === id);
      if (!object) return;
      object.collapsed = !object.collapsed;
      emit();
    },
    removeSelected() {
      const selected=new Set(state.selectedIds),removed=objectsOf(state).filter(object=>selected.has(object.id));
      if (!removed.length) return false;
      // Deleting a set deletes what is in it; "묶기 해제" keeps the members instead.
      for (const group of removed.filter(object=>object.type==='group')) for (const member of descendantsOf(state,group.id)) selected.add(member.id);
      endHistory();
      const deleted = new Set([...selected, ...state.sums.filter(sum => sum.sourceIds.some(id=>selected.has(id))).map(sum => sum.id)]);
      // Freeze the current geometry when its relation source is deleted.
      for (const object of objectsOf(state)) if (deleted.has(dependencyId(object))) object.binding=null;
      // Retain children of both the deleted source and its dependent sums.
      const byId = new Map(objectsOf(state).map(object => [object.id, object]));
      const survivingParent = id => {
        while (deleted.has(id)) id = byId.get(id)?.parentId ?? null;
        return id;
      };
      for (const object of byId.values()) object.parentId = survivingParent(object.parentId);
      for (const collection of OBJECT_COLLECTIONS) state[collection] = state[collection].filter((item) => !deleted.has(item.id));
      state.objectOrder = state.objectOrder.filter((id) => !deleted.has(id));
      state.links = withoutShapes(state.links, deleted);
      const next=removed.length===1?(survivingParent(removed[0].parentId) ?? state.objectOrder.at(-1) ?? null):null;
      setSelection(next?[next]:[]);
      historyRevision++;
      emit();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
  };
}
