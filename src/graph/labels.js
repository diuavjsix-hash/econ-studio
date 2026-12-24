// Where a name stands beside its shape: at the end of a line or curve, or around a point, in the
// spot that touches the fewest strokes. Pure and in page units, so it is tested in Node.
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

/** How badly a label box sits: leaving the page is worst, then other names, then strokes it crosses, then strokes it nearly touches. */
function crowding(box, page, { segments = [], boxes = [] }) {
  let score = inside(box, page) ? 0 : 100;
  for (const other of boxes) if (overlaps(box, other)) score += 10;
  const m = NAME_CLEARANCE;
  for (const [a, b] of segments) {
    if (Math.max(a.x, b.x) < box.xMin - m || Math.min(a.x, b.x) > box.xMax + m || Math.max(a.y, b.y) < box.yMin - m || Math.min(a.y, b.y) > box.yMax + m) continue;
    score += clipSegment(a, b, box) ? 4 : gapTo(a, b, box) < m ? 2 : 0;
  }
  return score;
}
/**
 * The candidate with the least crowding: { x, y, box }, the middle of the name. `spots(step)` lists the
 * places in order of preference, `step` farther out than usual.
 */
function clearest(spots, size, page, obstacles) {
  const candidates = STEPS.flatMap((step, ring) => spots(step).map((spot, index) => ({ ...spot, cost: (spot.cost ?? index * 0.5) + ring * STEP_COST }))).sort((a, b) => a.cost - b.cost);
  let best = null;
  for (const spot of candidates) {
    if (best && spot.cost >= best.score) break; // No later place can be better.
    const box = boxAt(spot, size), score = crowding(box, page, obstacles) + spot.cost;
    if (!best || score < best.score) best = { x: spot.x, y: spot.y, box, score };
  }
  const x = Math.max(size.width / 2 + 4, Math.min(page.width - size.width / 2 - 4, best.x)), y = Math.max(size.height / 2 + 4, Math.min(page.height - size.height / 2 - 4, best.y));
  return { x, y, box: boxAt({ x, y }, size) };
}
/** The middle of a box of `size` that touches `from` when it lies in direction d. */
const beside = (from, d, size, gap = GAP) => ({ x: from.x + d.x * gap + Math.sign(Math.abs(d.x) < 0.35 ? 0 : d.x) * size.width / 2, y: from.y + d.y * gap + Math.sign(Math.abs(d.y) < 0.35 ? 0 : d.y) * size.height / 2 });

/** A name at the right end of a drawn stroke (`path`: its points in order), running on from it. */
export function strokeLabelSpot(path, size, page, obstacles = {}) {
  if (path.length < 2) return null;
  const unit = (a, b) => { const length = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / length, y: (b.y - a.y) / length }; };
  const ends = [{ at: path[0], from: path[Math.min(2, path.length - 1)] }, { at: path.at(-1), from: path.at(-Math.min(3, path.length)) }];
  // The right end; on a stroke that stands nearly upright, the upper one.
  const spread = Math.abs(ends[0].at.x - ends[1].at.x);
  ends.sort((a, b) => spread > 30 ? b.at.x - a.at.x : a.at.y - b.at.y);
  return clearest(step => ends.flatMap(({ at, from }) => {
    const gap = GAP + step, d = unit(from, at), up = { x: 0, y: -1 }, back = { x: at.x - d.x * (size.width / 2 + GAP), y: at.y - d.y * (size.width / 2 + GAP) };
    return [beside(at, d, size, gap), { x: at.x + size.width / 2 + gap, y: at.y - size.height / 2 }, { x: at.x + size.width / 2 + gap, y: at.y + size.height / 2 },
      { x: back.x, y: back.y - size.height / 2 - gap - 2 }, { x: back.x, y: back.y + size.height / 2 + gap + 2 }, beside(at, up, size, gap)];
  }), size, page, obstacles);
}

const AROUND = [[1, -1], [1, 0], [0, -1], [-1, -1], [1, 1], [-1, 0], [0, 1], [-1, 1]];
// The directions between those eight, for a point whose lines leave only a slanted gap; better than a near touch.
const BETWEEN = [-22.5, -67.5, 22.5, -112.5, -157.5, 67.5, 112.5, 157.5].map(degrees => ({ x: Math.cos(degrees * Math.PI / 180), y: Math.sin(degrees * Math.PI / 180) }));
/** A name around a point, up and to the right when that is free. */
export function pointLabelSpot(point, size, page, obstacles = {}) {
  return clearest(step => [...AROUND.map(([x, y]) => beside(point, x && y ? { x: x * 0.75, y: y * 0.75 } : { x, y }, size, (x && y ? 12 : 14) + step)),
    ...BETWEEN.map((d, index) => { const reach = 12 + step + (Math.abs(d.x) * size.width + Math.abs(d.y) * size.height) / 2; return { x: point.x + d.x * reach, y: point.y + d.y * reach, cost: 1 + index * 0.1 }; })], size, page, obstacles);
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
