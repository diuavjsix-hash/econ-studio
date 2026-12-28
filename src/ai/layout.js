// The sheet a description asks for, and how each graph's own numbers are laid out on it. Every graph is
// described from its own origin in any numbers; here they are scaled so that the drawing fills its place.
import { pageViewport } from '../graph/page.js';
import { sheetPanels } from '../graph/viewport.js';

/** Names of the formats in a description. */
export const LAYOUTS = Object.freeze({ single: 'first', 'two-quadrants': 'upper', 'four-quadrants': 'all', 'back-to-back': 'face', box: 'edgeworth',
  stacked: 'stacked', 'stacked-3': 'stacked3', side: 'side', 'side-3': 'side3', grid: 'grid' });
const GRAPHS = Object.freeze({ face: 2, edgeworth: 2, stacked: 2, stacked3: 3, side: 2, side3: 3, grid: 4 });
export const graphCount = mode => GRAPHS[mode] ?? 1;

/** The number of the graph an item belongs to, also when it is written as text. */
export const graphOf = item => Number(item.graph ?? 1);

const isPair = value => Array.isArray(value) && value.length === 2;
/** Texts and settings, whose numbers are not places. */
const NOT_PLACES = new Set(['guides', 'axes', 'box', 'graph', 'slope', 'shape', 'length', 'near', 'name', 'id', 'text']);

/** Beyond this a number is a slip, and must not shrink everything else to nothing. */
const FARTHEST = 1e9;
/** The largest x and y an item mentions, whatever their sign. */
function reachOf(value, reach = { x: 0, y: 0 }) {
  const count = (axis, number) => { if (typeof number === 'number' && Math.abs(number) <= FARTHEST) reach[axis] = Math.max(reach[axis], Math.abs(number)); };
  if (isPair(value)) { count('x', value[0]); count('y', value[1]); }
  if (Array.isArray(value)) value.forEach(item => reachOf(item, reach));
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
    if (key === 'x' || key === 'y') count(key, item);
    if (!NOT_PLACES.has(key)) reachOf(item, reach);
  }
  return reach;
}

/** Room for what a shape does past the numbers that place it: a library curve goes on beyond its place, and a sloped line to the axes. */
const BEYOND = 1.8;
function reachBeyond(item, items) {
  const isPlace = value => isPair(value) && value.every(Number.isFinite), placed = isPlace(item.through) ? item.through : items.find(other => other.type === 'point' && typeof item.through === 'string' && [other.id, other.name].includes(item.through))?.at;
  if (!isPlace(placed)) return { x: 0, y: 0 };
  const [x, y] = placed.map(Math.abs);
  if (item.family !== undefined) return { x: x * BEYOND, y: y * BEYOND };
  return item.slope < 0 && Number.isFinite(item.slope) ? { x: Math.min(x - y / item.slope, x * 3), y: Math.min(y - x * item.slope, y * 4) } : { x: 0, y: 0 };
}

/** A graph may be this much wider than tall, or taller than wide, when its numbers do not say. */
const LONGEST = 2.2;
/** Numbers are kept as they are while they use at least this much of a graph, and one scale serves both axes when it can. */
const ENOUGH = 0.5;
function scalesFor(used, room) {
  const fit = { x: room.x / used.x, y: room.y / used.y }, both = Math.min(fit.x, fit.y);
  const filled = scale => Math.min(used.x * scale / room.x, used.y * scale / room.y) >= ENOUGH;
  if (both >= 1 && filled(1)) return { x: 1, y: 1 };
  if (filled(both)) return { x: both, y: both };
  const wide = Math.min(room.x, LONGEST * room.y), tall = Math.min(room.y, LONGEST * room.x);
  return { x: wide / used.x, y: tall / used.y };
}

/**
 * One frame for each graph of the format: { index, toSheet, toOwn, slopeToSheet, region, axisIds, home,
 * opposite }. `region` is the part of the sheet the shapes fill, and `whole` all of it that the graph has; `home` graphs hold the
 * library curves as they are. Those are measured from the first graph's origin and run to the edge of the
 * page, so on a sheet of several graphs they are drawn as free curves instead.
 */
export function framesFor(state, items, boxTotals) {
  const mode = state.quadrantMode, { bounds } = pageViewport(state), count = graphCount(mode);
  if (mode === 'edgeworth') {
    const { width, height } = state.boxSize, region = { xMin: 0, xMax: width, yMin: 0, yMax: height };
    const scale = { x: width / boxTotals.width, y: height / boxTotals.height };
    return [frame({ index: 1, origin: { x: 0, y: 0 }, scale, region, axisIds: ['axis-x', 'axis-y'], home: true }),
      frame({ index: 2, origin: { x: width, y: height }, scale: { x: -scale.x, y: -scale.y }, region, axisIds: ['axis-b-x', 'axis-b-y'], home: true, opposite: { x: width, y: height } })];
  }
  const signed = mode === 'upper' || mode === 'all' || mode === 'face';
  const panels = sheetPanels(state), places = panels.length ? panels.map(panel => ({ origin: panel.origin, row: panel.row, column: panel.column, axisIds: panel.axisIds,
    room: { x: (panel.xEnd ?? bounds.xMax) - panel.origin.x, y: (panel.yEnd ?? bounds.yMax) - panel.origin.y } }))
    : Array.from({ length: count }, () => ({ origin: { x: 0, y: 0 }, row: 0, column: 0, axisIds: ['axis-x', 'axis-y'], room: { x: bounds.xMax, y: bounds.yMax } }));
  // The ends of the axes stay free for their names.
  const beside = places.some(place => place.column > 0);
  for (const place of places) { place.room.x *= beside ? 0.84 : panels.length ? 0.9 : 0.96; place.room.y *= panels.length ? 0.9 : 0.96; }
  // Graphs above each other share their x scale, and graphs beside each other their y scale.
  const used = places.map(() => ({ x: 0, y: 0 }));
  for (const item of items) { const reach = reachBeyond(item, items), own = used[graphOf(item) - 1]; reachOf(item, reach); if (own) { own.x = Math.max(own.x, reach.x); own.y = Math.max(own.y, reach.y); } }
  const along = (key, line, axis) => Math.max(...places.map((place, i) => place[key] === line ? used[i][axis] : 0)) || 10;
  const needs = places.map(place => ({ x: along('column', place.column, 'x'), y: along('row', place.row, 'y') }));
  const found = places.map((place, i) => scalesFor(needs[i], place.room));
  const plain = found.every(scale => scale.x === scale.y), one = Math.min(...found.map(scale => scale.x));
  return places.map((place, i) => {
    const row = places.findIndex(other => other.row === place.row), column = places.findIndex(other => other.column === place.column);
    const scale = plain ? { x: one, y: one } : { x: Math.min(...found.filter((_, j) => places[j].column === place.column).map(s => s.x)), y: Math.min(...found.filter((_, j) => places[j].row === place.row).map(s => s.y)) };
    // A full line ends a little past what the graph holds, and never outside its place.
    const end = { x: Math.min(place.room.x, Math.max(needs[column].x * scale.x * 1.06, place.room.x * ENOUGH)), y: Math.min(place.room.y, Math.max(needs[row].y * scale.y * 1.06, place.room.y * ENOUGH)) };
    const mirrored = mode === 'face' && i === 1, o = place.origin;
    const around = end => ({ xMin: mirrored || (signed && mode !== 'face') ? o.x - end.x : o.x, xMax: mirrored ? o.x : o.x + end.x, yMin: mode === 'all' ? o.y - end.y : o.y, yMax: o.y + end.y });
    return frame({ index: i + 1, origin: o, scale: { x: mirrored ? -scale.x : scale.x, y: scale.y }, region: around(end), whole: around(place.room), axisIds: place.axisIds, home: !panels.length && i === 0 });
  });
}

function frame({ index, origin: o, scale, region, whole = region, axisIds, home, opposite = null }) {
  const tidy = value => Math.abs(value) < 1e-12 ? 0 : value;
  return { index, origin: o, scale, region, whole, axisIds, home, opposite,
    toSheet: p => ({ x: tidy(o.x + p.x * scale.x), y: tidy(o.y + p.y * scale.y) }),
    toOwn: p => ({ x: tidy((p.x - o.x) / scale.x), y: tidy((p.y - o.y) / scale.y) }),
    slopeToSheet: slope => slope * scale.y / scale.x };
}
