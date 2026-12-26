// Reads an exported JSON file (src/export.js) back into a document the store can load. A file is
// untrusted: every field is copied by name and checked, and nothing else in it reaches the app.
import { OBJECT_TYPES, OBJECT_COLLECTIONS } from './models/object-types.js';
import { CURVE_FAMILIES } from './models/curve-families.js';
import { CURVE_PRESETS, MAX_BEND } from './graph/curve.js';
import { directionOf } from './graph/math.js';
import { linePointAt, lineParameter, normalizeExtent, slopeThrough } from './graph/line-extent.js';
import { normalizedThrough, projectOnLine, unitVector, validSketch } from './graph/sketch.js';
import { validFill } from './graph/fill.js';
import { FILL_LABEL_LENGTH } from './graph/fill-style.js';
import { validPoint } from './graph/ruler.js';
import { LINK_TYPES, isLinkRole } from './links.js';
import { canReparent } from './objects.js';
import { SCHEMA_VERSION } from './export.js';
import { WEIGHTS } from './models/graph-object.js';
import { TEXT_SIZES } from './models/objects.js';

/** The oldest version read. Older files keep dashed lines and layouts in structures that are gone. */
export const OLDEST_VERSION = 12;
/** A file that cannot be opened; the message is shown to the user as it is. */
export class ImportError extends Error {}

const TYPE_MODES = Object.freeze({ edgeworth: 'edgeworth', 'face-to-face': 'face', stacked: 'stacked', 'stacked-3': 'stacked3', 'grid-2x2': 'grid', 'side-by-side': 'side', 'side-by-side-3': 'side3' });
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const point = value => validPoint(value) ? { x: value.x, y: value.y } : null;
const text = (value, fallback = '') => typeof value === 'string' ? value.slice(0, 80) : fallback;
const number = (value, fallback, min = -Infinity, max = Infinity) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const names = (value, fallback = { x: 'x', y: 'y' }) => ({ x: text(value?.x, fallback.x), y: text(value?.y, fallback.y) });
const list = value => Array.isArray(value) ? value.filter(isObject) : [];

/** A segment read from its two ends, which stay round numbers in a file where the slope and lengths cannot. */
function segmentGeometry(o, line) {
  const start = point(o.segment?.start), end = point(o.segment?.end);
  if (!start || !end) return null;
  const slope = slopeThrough(start, end), angle = value => value === null ? Math.PI / 2 : Math.atan(value), turn = Math.abs(angle(slope) - angle(line.slope));
  const near = [start, end].every((p, index) => { const q = linePointAt(line, normalizeExtent(o.extent)[index] ?? Infinity); return Math.hypot(p.x - q.x, p.y - q.y) < 1e-3; });
  // A file edited by hand may change only one of the two descriptions; anchor, slope and extent count then.
  if (!near || Math.min(turn, Math.PI - turn) > 1e-3) return null;
  const refined = { anchor: line.anchor, slope }, extent = normalizeExtent([lineParameter(refined, start), lineParameter(refined, end)]);
  return extent ? { ...refined, extent } : null;
}

/** One reader per type: the stored fields of a shape, or null when its geometry is unusable. */
const READ = {
  line(o) {
    const anchor = point(o.anchor), slope = o.slope === null ? null : Number.isFinite(o.slope) ? o.slope : undefined;
    if (!anchor || slope === undefined) return null;
    const extent = o.extent === undefined ? null : normalizeExtent(o.extent);
    if (extent === undefined) return null;
    const refined = extent && segmentGeometry(o, { anchor, slope });
    return refined ?? { anchor, slope, ...(extent ? { extent } : {}) };
  },
  curve(o) {
    const anchor = point(o.anchor);
    if (!anchor) return null;
    if (o.family !== undefined) {
      if (!Object.hasOwn(CURVE_FAMILIES, o.family) || !(o.shape > 0) || !Number.isFinite(o.shape)) return null;
      const oppositeOrigin = o.orientation === 'opposite' ? point(o.oppositeOrigin) : null;
      if (o.orientation === 'opposite' && !oppositeOrigin) return null;
      return { family: o.family, anchor, shape: o.shape, linearAxis: o.linearAxis === 'x' ? 'x' : 'y', ...(oppositeOrigin ? { orientation: 'opposite', oppositeOrigin } : {}) };
    }
    if (!Object.hasOwn(CURVE_PRESETS, o.variant) || !(o.span > 0) || !Number.isFinite(o.span)) return null;
    return { variant: o.variant, slope: number(o.slope, CURVE_PRESETS[o.variant].slope), span: o.span, bend: number(o.bend, 0.25, 0, MAX_BEND), anchor };
  },
  sketch(o) {
    const [start, anchor, end] = [point(o.start), point(o.anchor), point(o.end)];
    if (!start || !anchor || !end || !validPoint(o.tangent)) return null;
    const reach = value => number(value, 0.5, 0.05, 2), through = list(o.through);
    const curve = { start, end, anchor, tangent: unitVector(o.tangent), leftReach: reach(o.leftReach), rightReach: reach(o.rightReach),
      ...(through.length ? { through: normalizedThrough(through) } : {}), ...(typeof o.showMinimum === 'boolean' ? { showMinimum: o.showMinimum } : {}) };
    return (curve.through ?? []).every(item => /^[A-Za-z0-9_-]+$/.test(item.id)) && validSketch(curve) ? curve : null;
  },
  sum(o) {
    return ['vertical', 'horizontal'].includes(o.direction) && Array.isArray(o.sourceIds)
      ? { direction: o.direction, nonnegative: o.nonnegative !== false, sourceIds: o.sourceIds.filter(id => typeof id === 'string') } : null;
  },
  point(o) {
    const anchor = point(o.anchor), named = isObject(o.guideNames) ? { guideNames: { x: text(o.guideNames.x).slice(0, 40), y: text(o.guideNames.y).slice(0, 40) } } : {};
    return anchor && { anchor, showCoordinates: o.showCoordinates === true, ...(o.guides === true ? { guides: true } : {}), ...named };
  },
  text(o) { const anchor = point(o.anchor); return anchor && text(o.name).trim() ? { anchor, size: TEXT_SIZES.includes(o.size) ? o.size : 'normal' } : null; },
  fill(o) {
    if (!validFill(o)) return null;
    const rings = o.rings.map(ring => ring.map(point));
    return { rings, anchor: point(o.anchor) ?? { ...rings[0][0] }, opacity: number(o.opacity, 0.24, 0.1, 0.6), ...(typeof o.label === 'string' ? { label: o.label.slice(0, FILL_LABEL_LENGTH) } : {}) };
  },
  ruler(o) {
    const anchor = point(o.anchor), end = point(o.end);
    return anchor && end ? { anchor, end, style: o.style === 'dashed' ? 'dashed' : 'solid', showMeasurement: o.showMeasurement !== false } : null;
  },
  group: () => ({}),
};
const COLOR = /^#[0-9a-f]{6}$/i;

function readObject(o, type) {
  if (!new RegExp(`^${type}-\\d{1,9}$`).test(o.id ?? '')) return null;
  const fields = READ[type](o);
  if (!fields || (type !== 'group' && !COLOR.test(o.color ?? ''))) return null;
  // Every stroke may be dashed, thin or bold.
  if (OBJECT_TYPES[type].strokeGeometry) {
    if (o.style === 'dashed') fields.style = 'dashed';
    if (WEIGHTS.includes(o.weight) && o.weight !== 'normal') fields.weight = o.weight;
  }
  return { id: o.id, type, name: text(o.name, OBJECT_TYPES[type].label), ...(type === 'group' ? {} : { color: o.color.toLowerCase() }), ...fields, parentId: null, collapsed: type === 'group' };
}

/** A following relation: listed in `links` since version 14, a `binding` on the shape before that. */
function bindingOf(object, source, record, byId) {
  const target = byId.get(source);
  if (object.type === 'line' && target?.type === 'point') return { kind: 'through-point', sourceId: source };
  if (object.type !== 'sketch' || target?.type !== 'line') return null;
  return { kind: 'tangent', sourceId: source, parameter: number(record.parameter, projectOnLine(object.anchor, target).parameter), direction: directionOf(target.slope) };
}

function readLinks(raw, byId) {
  const known = id => byId.has(id) || /^axis(-[a-z]+)*-[xy]$/.test(id), links = [];
  for (const link of list(raw)) {
    const ids = Array.isArray(link.ids) ? link.ids : [];
    if (ids.length < 2 || !ids.every(id => typeof id === 'string' && known(id)) || !byId.has(ids[0])) continue;
    if (link.follow === true) { const object = byId.get(ids[0]); object.binding ??= bindingOf(object, ids[1], link, byId); continue; }
    const at = point(link.at);
    if (!/^link-\d{1,9}$/.test(link.id ?? '') || !LINK_TYPES.includes(link.type) || !isLinkRole(link.role) || !at) continue;
    links.push({ id: link.id, type: link.type, role: link.role, ids: [...ids], at });
  }
  return links;
}

function readFormat(raw) {
  const system = isObject(raw.coordinateSystem) ? raw.coordinateSystem : {}, quadrants = Array.isArray(system.quadrants) ? system.quadrants.length : 1;
  const quadrantMode = TYPE_MODES[system.type] ?? (quadrants >= 4 ? 'all' : quadrants === 2 ? 'upper' : 'first');
  const panelAxisNames = {};
  for (const panel of list(system.panels)) if (['middle', 'lower', 'right', 'lower-right'].includes(panel.id)) panelAxisNames[panel.id] = names(panel.axisNames);
  // Before the panel list, a two-row sheet described its lower graph alone.
  if (!panelAxisNames.lower && isObject(system.lower)) panelAxisNames.lower = names(system.lower.lowerAxisNames);
  return {
    quadrantMode, flipX: system.xPositive === 'left', flipY: system.yPositive === 'down', axisNames: names(system.axisNames),
    ...(quadrantMode === 'edgeworth' ? { boxSize: { width: number(system.totals?.width, 10, 1, 100), height: number(system.totals?.height, 8, 1, 100) }, boxAxisNames: names(system.oppositeAxisNames, { x: 'xᴮ', y: 'yᴮ' }) } : {}),
    ...(quadrantMode === 'face' ? { faceAxisName: text(system.facing?.axisName, 'x′') } : {}),
    ...(Number.isFinite(system.lowerHeight) ? { lowerHeight: number(system.lowerHeight, 6, 2, 40) } : {}),
    ...(Number.isFinite(system.leftWidth) ? { leftWidth: number(system.leftWidth, 9, 2, 40) } : {}),
    panelAxisNames, showGrid: raw.showGrid !== false,
    axisGapEnabled: system.lineAxisGap?.enabled === true, axisGap: number(system.lineAxisGap?.distance, 0.75, 0.25, 2),
  };
}

/**
 * The document in an exported file's text: { document, skipped }, where `skipped` counts shapes the
 * file describes in a way the app cannot draw. Throws ImportError when it is not a drawing at all.
 */
export function parseDocument(source) {
  let file;
  try { file = JSON.parse(source); } catch { throw new ImportError('JSON 파일이 아니거나 내용이 손상되었습니다.'); }
  const diagrams = list(file?.diagrams), raw = diagrams.find(diagram => diagram.id === file.activeDiagramId) ?? diagrams[0];
  if (!raw || !Number.isInteger(file.schemaVersion)) throw new ImportError('Econ Studio에서 저장한 파일이 아닙니다.');
  if (file.schemaVersion > SCHEMA_VERSION) throw new ImportError('더 새로운 버전에서 저장한 파일이라 열 수 없습니다.');
  if (file.schemaVersion < OLDEST_VERSION) throw new ImportError('너무 오래된 형식의 파일이라 열 수 없습니다.');

  const collections = Object.fromEntries(OBJECT_COLLECTIONS.map(collection => [collection, []])), byId = new Map(), originals = new Map();
  let skipped = 0;
  for (const [type, { collection }] of Object.entries(OBJECT_TYPES)) for (const item of list(raw[collection])) {
    const object = readObject(item, type);
    if (!object || byId.has(object.id)) { skipped++; continue; }
    byId.set(object.id, object); originals.set(object.id, item); collections[collection].push(object);
  }
  // A sum needs all of its sources.
  collections.sums = collections.sums.filter(sum => {
    const kept = sum.sourceIds.length >= 2 && sum.sourceIds.every(id => ['line', 'curve'].includes(byId.get(id)?.type));
    if (!kept) { byId.delete(sum.id); skipped++; }
    return kept;
  });
  const objects = [...byId.values()];
  for (const object of objects) {
    const { parentId, binding } = originals.get(object.id);
    if (typeof parentId === 'string' && canReparent(objects, object.id, parentId)) object.parentId = parentId;
    if (isObject(binding)) object.binding = bindingOf(object, binding.sourceId, binding, byId);
  }
  const links = readLinks(raw.links, byId);
  const listed = [...new Set(Array.isArray(raw.objectOrder) ? raw.objectOrder.filter(id => byId.has(id)) : [])], order = new Set(listed);
  return {
    document: { diagrams: [{ name: text(raw.name), ...readFormat(raw), ...collections, objectOrder: [...listed, ...objects.map(object => object.id).filter(id => !order.has(id))], links }] },
    skipped,
  };
}
