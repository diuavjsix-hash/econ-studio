// Where a name stands beside its shape: at the end of a line or curve, or around a point, in the
// spot that touches the fewest strokes. The names of a sheet are placed together, so that one placed
// early gives way to a later one. Pure and in page units, so it is tested in Node.
import { clipSegment } from './ruler.js';

const GAP = 8;
/** The room a name keeps from every stroke, and how much farther out it is tried where that room is missing. */
export const NAME_CLEARANCE = 6;
const STEPS = [0, 5, 10, 15], STEP_COST = 0.4;
const boxAt = ({ x, y }, { width, height }, pad = 1) => ({ xMin: x - width / 2 - pad, xMax: x + width / 2 + pad, yMin: y - height / 2 - pad, yMax: y + height / 2 + pad });
const overlaps = (a, b) => a.xMin < b.xMax && b.xMin < a.xMax && a.yMin < b.yMax && b.yMin < a.yMax;
const inside = (box, page) => box.xMin >= 4 && box.yMin >= 4 && box.xMax <= page.width - 4 && box.yMax <= page.height - 4;

const toBox = (p, box) => Math.hypot(Math.max(box.xMin - p.x, 0, p.x - box.xMax), Math.max(box.yMin - p.y, 0, p.y - box.yMax));
function toSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy, t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** The distance between a segment and a box they do not share a point with. */
const gapTo = (a, b, box) => Math.min(toBox(a, box), toBox(b, box), ...[[box.xMin, box.yMin], [box.xMin, box.yMax], [box.xMax, box.yMin], [box.xMax, box.yMax]].map(([x, y]) => toSegment({ x, y }, a, b)));

const OVERLAP = 20, CROSSING = 7, TOUCH = 2;
/** How badly a label box sits: leaving the page is worst, then other names, then strokes it crosses, then strokes it nearly touches. */
function crowding(box, page, { segments = [], strokes = [], boxes = [] }) {
  let score = inside(box, page) ? 0 : 100;
  for (const other of boxes) if (overlaps(box, other)) score += OVERLAP;
  const m = NAME_CLEARANCE;
  const met = ([a, b]) => Math.max(a.x, b.x) < box.xMin - m || Math.min(a.x, b.x) > box.xMax + m || Math.max(a.y, b.y) < box.yMin - m || Math.min(a.y, b.y) > box.yMax + m ? 0 : clipSegment(a, b, box) ? CROSSING : gapTo(a, b, box) < m ? TOUCH : 0;
  for (const segment of segments) score += met(segment);
  // A stroke counts once, however many short pieces it is drawn with.
  for (const pieces of strokes) { let worst = 0; for (const piece of pieces) if ((worst = Math.max(worst, met(piece))) === CROSSING) break; score += worst; }
  return score;
}
/** How easily the name of the point `at` is read as another's: `dots` are all the points, and a name nearer to one of those is worst. */
function doubt(box, at, dots) {
  if (!at) return 0;
  const own = toBox(at, box);
  let score = 0;
  for (const dot of dots) if (Math.hypot(dot.x - at.x, dot.y - at.y) > 1) score = Math.max(score, Math.min(6, Math.max(0, 6 * (1.35 - toBox(dot, box) / Math.max(own, 1)) / 0.35)));
  return score;
}
/** The same for the name of a stroke, one of `strokes`: it should not stand nearer to another. */
function mistaken(box, own, strokes) {
  if (own === undefined) return 0;
  const near = (pieces, reach) => pieces.reduce((least, [a, b]) => Math.max(a.x, b.x) < box.xMin - least || Math.min(a.x, b.x) > box.xMax + least || Math.max(a.y, b.y) < box.yMin - least || Math.min(a.y, b.y) > box.yMax + least ? least : Math.min(least, clipSegment(a, b, box) ? 0 : gapTo(a, b, box)), reach);
  const reach = near(strokes[own], 60) - 1;
  return strokes.some((pieces, index) => index !== own && near(pieces, reach) < reach) ? 5 : 0;
}
/**
 * The places of several names together: { x, y, box } each, the middle of the name. An item is { size, spots, at, of }:
 * `spots(step)` lists its places in order of preference, `step` farther out than usual,
 * `at` is the point it names and `of` the index of its stroke in `strokes`, if any. First each name takes its clearest place in turn; then those that could stand better move, and
 * two that still cover each other look for a pair of places. Obstacles are `segments`, whole `strokes` as lists
 * of segments, `boxes` of other letters and the `dots` of all points.
 */
export function placeNames(items, page, { segments = [], strokes = [], boxes = [], dots = [] } = {}) {
  const names = items.map(({ size, spots, at, of }) => ({ size, of, spots: STEPS.flatMap((step, ring) => spots(step).map((spot, index) => ({ x: spot.x, y: spot.y, box: boxAt(spot, size), cost: (spot.cost ?? index * 0.5) + ring * STEP_COST }))).sort((a, b) => a.cost - b.cost), at }));
  // Only the strokes a name could come near are compared with its places.
  for (const name of names) {
    const all = name.spots.map(spot => spot.box), m = NAME_CLEARANCE, reach = { xMin: Math.min(...all.map(box => box.xMin)) - m, xMax: Math.max(...all.map(box => box.xMax)) + m, yMin: Math.min(...all.map(box => box.yMin)) - m, yMax: Math.max(...all.map(box => box.yMax)) + m };
    const near = ([a, b]) => Math.max(a.x, b.x) >= reach.xMin && Math.min(a.x, b.x) <= reach.xMax && Math.max(a.y, b.y) >= reach.yMin && Math.min(a.y, b.y) <= reach.yMax;
    name.around = { boxes, segments: segments.filter(near), strokes: strokes.map(pieces => pieces.filter(near)) };
  }
  // What a place costs whatever the other names do; found only for the places that are looked at.
  const least = (name, spot) => spot.least ??= crowding(spot.box, page, name.around) + doubt(spot.box, name.at, dots) + spot.cost;
  const own = (name, spot) => spot.own ??= least(name, spot) + mistaken(spot.box, name.of, name.around.strokes);
  const chosen = names.map(() => null);
  const covered = (box, ...but) => chosen.reduce((sum, spot, index) => sum + (spot && !but.includes(index) && overlaps(box, spot.box) ? OVERLAP : 0), 0);
  const clearest = index => {
    let best = null;
    for (const spot of names[index].spots) {
      if (best && spot.cost >= best.score) break; // No later place can be better.
      if (best && least(names[index], spot) >= best.score) continue;
      const score = own(names[index], spot) + covered(spot.box, index);
      if (!best || score < best.score) best = { spot, score };
    }
    return best;
  };
  const settle = () => {
    for (let round = 0, moved = true; moved && round < 4; round++) {
      moved = false;
      for (const index of names.keys()) {
        const best = clearest(index), now = own(names[index], chosen[index]) + covered(chosen[index].box, index);
        if (best.score < now - 1e-9) { chosen[index] = best.spot; moved = true; }
      }
    }
  };
  for (const index of names.keys()) chosen[index] = clearest(index).spot;
  settle();
  let paired = false;
  for (const i of names.keys()) for (let j = i + 1; j < names.length; j++) {
    if (!overlaps(chosen[i].box, chosen[j].box)) continue;
    const [first, second] = [i, j].map(index => names[index].spots.map(spot => ({ spot, score: own(names[index], spot) + covered(spot.box, i, j) })).sort((a, b) => a.score - b.score).slice(0, 24));
    let best = { score: own(names[i], chosen[i]) + covered(chosen[i].box, i, j) + own(names[j], chosen[j]) + covered(chosen[j].box, i, j) + OVERLAP };
    for (const a of first) for (const b of second) {
      const score = a.score + b.score + (overlaps(a.spot.box, b.spot.box) ? OVERLAP : 0);
      if (score < best.score - 1e-9) best = { score, a: a.spot, b: b.spot };
    }
    if (best.a) { chosen[i] = best.a; chosen[j] = best.b; paired = true; }
  }
  if (paired) settle();
  return chosen.map((spot, index) => {
    const { size } = names[index], x = Math.max(size.width / 2 + 4, Math.min(page.width - size.width / 2 - 4, spot.x)), y = Math.max(size.height / 2 + 4, Math.min(page.height - size.height / 2 - 4, spot.y));
    return { x, y, box: boxAt({ x, y }, size) };
  });
}
/** The middle of a box of `size` that touches `from` when it lies in direction d. */
const beside = (from, d, size, gap = GAP) => ({ x: from.x + d.x * gap + Math.sign(Math.abs(d.x) < 0.35 ? 0 : d.x) * size.width / 2, y: from.y + d.y * gap + Math.sign(Math.abs(d.y) < 0.35 ? 0 : d.y) * size.height / 2 });

/** Where along a stroke, from the end a name prefers, it may stand on either side when both ends are taken. */
const ALONG = [0, 0.12, 0.24, 0.36, 0.5];
/** A stroke this short is named beside its middle, as at its end the name runs into the next shape. An upright one, such as a bar, keeps its name on top while there is room. */
const SHORT = 140, STUB = 70;
/** A name at the right end of a drawn stroke (`path`: its points in order), running on from it. */
export function strokeSpots(path, size) {
  if (path.length < 2) return null;
  const unit = (a, b) => { const length = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / length, y: (b.y - a.y) / length }; };
  const ends = [{ at: path[0], from: path[Math.min(2, path.length - 1)] }, { at: path.at(-1), from: path.at(-Math.min(3, path.length)) }];
  // The right end; on a stroke that stands nearly upright, the upper one.
  const spread = Math.abs(ends[0].at.x - ends[1].at.x);
  ends.sort((a, b) => spread > 30 ? b.at.x - a.at.x : a.at.y - b.at.y);
  const course = ends[0].at === path[0] ? path : [...path].reverse(), lengths = [0];
  for (let i = 1; i < course.length; i++) lengths.push(lengths[i - 1] + Math.hypot(course[i].x - course[i - 1].x, course[i].y - course[i - 1].y));
  const total = lengths.at(-1);
  // Beside the stroke, just far enough for the whole box to clear it.
  const short = total < SHORT, middle = total < STUB || spread > Math.abs(ends[0].at.y - ends[1].at.y) ? -0.5 : 1.2, beyond = step => total < 1 ? [] : (short ? [0.5] : ALONG).flatMap((part, order) => {
    const along = short ? total / 2 : Math.min(total / 2, size.width / 2 + GAP + part * total), i = Math.max(1, lengths.findIndex(length => length >= along)), a = course[i - 1], b = course[i], t = (along - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1), d = unit(a, b);
    const reach = (Math.abs(d.y) * size.width + Math.abs(d.x) * size.height) / 2 + NAME_CLEARANCE + 2 + step;
    return [-1, 1].map(side => { const up = d.x >= 0 ? side : -side; return { x: a.x + (b.x - a.x) * t - d.y * up * reach, y: a.y + (b.y - a.y) * t + d.x * up * reach, cost: (short ? middle : 3.4) + order * 0.4 + (side === 1 ? 0.2 : 0) }; });
  });
  return step => [...ends.flatMap(({ at, from }, end) => {
    const gap = GAP + step, d = unit(from, at), up = { x: 0, y: -1 }, back = { x: at.x - d.x * (size.width / 2 + GAP), y: at.y - d.y * (size.width / 2 + GAP) };
    return [beside(at, d, size, gap), { x: at.x + size.width / 2 + gap, y: at.y - size.height / 2 }, { x: at.x + size.width / 2 + gap, y: at.y + size.height / 2 },
      { x: back.x, y: back.y - size.height / 2 - gap - 2 }, { x: back.x, y: back.y + size.height / 2 + gap + 2 }, beside(at, up, size, gap), { x: at.x + size.width / 2 + gap, y: at.y }].map((spot, index) => ({ ...spot, cost: (end * 6 + (index === 6 ? 2.2 : index)) * 0.5 }));
  }), ...beyond(step)];
}
export function strokeLabelSpot(path, size, page, obstacles) { const spots = strokeSpots(path, size); return spots && placeNames([{ size, spots }], page, obstacles)[0]; }

const AROUND = [[1, -1], [1, 0], [0, -1], [-1, -1], [1, 1], [-1, 0], [0, 1], [-1, 1]];
// The directions between those eight, for a point whose lines leave only a slanted gap; better than a near touch.
const BETWEEN = [-22.5, -67.5, 22.5, -112.5, -157.5, 67.5, 112.5, 157.5].map(degrees => ({ x: Math.cos(degrees * Math.PI / 180), y: Math.sin(degrees * Math.PI / 180) }));
/** A name around a point, up and to the right when that is free. */
export function pointSpots(point, size) {
  return step => [...AROUND.map(([x, y]) => beside(point, x && y ? { x: x * 0.75, y: y * 0.75 } : { x, y }, size, (x && y ? 12 : 14) + step)),
    ...BETWEEN.map((d, index) => { const reach = 12 + step + (Math.abs(d.x) * size.width + Math.abs(d.y) * size.height) / 2; return { x: point.x + d.x * reach, y: point.y + d.y * reach, cost: 1 + index * 0.1 }; })];
}
/** Beside a mark at `point`, `gap` away from it; `side` is where the words stood last (sideOf), kept while it is clear. */
export const markSpots = (point, size, gap, side) => step => AROUND.map(([x, y], index) => ({ ...beside(point, x && y ? { x: x * 0.75, y: y * 0.75 } : { x, y }, size, gap + step), cost: index === side ? 0 : 1 + index * 0.3 }));
/** Which of those places a box around `spot` is, as an index for markSpots. */
export function sideOf(point, spot) {
  const sign = value => Math.abs(value) < 1 ? 0 : Math.sign(value), dx = sign(spot.x - point.x), dy = sign(spot.y - point.y);
  return AROUND.findIndex(([x, y]) => x === dx && y === dy);
}
export const pointLabelSpot = (point, size, page, obstacles) => placeNames([{ size, spots: pointSpots(point, size), at: point }], page, obstacles)[0];

/**
 * Names in one row (or column) under the places they mark, moved apart just enough to be read: the new middles.
 * An item is { at, size } along the row, `walls` are { min, max } stretches taken by other letters. Names keep
 * their order and the side of a wall they are on.
 */
export function spreadNames(items, walls = [], gap = 5) {
  const result = items.map(({ at }) => at);
  const side = at => walls.filter(wall => (wall.min + wall.max) / 2 < at).length;
  const order = [...items.keys()].sort((a, b) => items[a].at - items[b].at);
  for (const part of new Set(order.map(index => side(items[index].at)))) {
    const row = order.filter(index => side(items[index].at) === part), middle = wall => (wall.min + wall.max) / 2;
    const low = Math.max(-Infinity, ...walls.filter(wall => middle(wall) < items[row[0]].at).map(wall => wall.max + gap)), high = Math.min(Infinity, ...walls.filter(wall => middle(wall) >= items[row[0]].at).map(wall => wall.min - gap));
    // Blocks of touching names, each as near to its places as it can be.
    const offsets = [0];
    for (let i = 1; i < row.length; i++) offsets.push(offsets[i - 1] + (items[row[i - 1]].size + items[row[i]].size) / 2 + gap);
    const blocks = [];
    for (const [i, index] of row.entries()) {
      blocks.push({ sum: items[index].at - offsets[i], count: 1 });
      while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).count > blocks.at(-1).sum / blocks.at(-1).count) { const last = blocks.pop(); blocks.at(-1).sum += last.sum; blocks.at(-1).count += last.count; }
    }
    const first = low + items[row[0]].size / 2, last = high - items[row.at(-1)].size / 2 - offsets.at(-1);
    let i = 0;
    for (const { sum, count } of blocks) for (let k = 0; k < count; k++, i++) result[row[i]] = Math.min(last, Math.max(first, sum / count)) + offsets[i];
  }
  return result;
}

/** The drawn pieces of a stroke as one path of screen points; quadratic pieces become short chords. */
export function strokePath(pieces, project, quadratic = false) {
  const path = [];
  for (const piece of pieces) {
    const [a, b, c] = piece.map(project);
    if (!path.length || Math.hypot(path.at(-1).x - a.x, path.at(-1).y - a.y) > 1e-6) path.push(a);
    if (!quadratic || !c) { for (const point of [b, c]) if (point) path.push(point); continue; }
    for (let i = 1; i <= 6; i++) { const t = i / 6, s = 1 - t; path.push({ x: s * s * a.x + 2 * s * t * b.x + t * t * c.x, y: s * s * a.y + 2 * s * t * b.y + t * t * c.y }); }
  }
  return path;
}
export const pathSegments = path => path.slice(1).map((point, index) => [path[index], point]);
