// A smooth curve through a few given points. The curve keeps the shape the points describe: it bends
// one way where they do, and its lowest, highest and outermost points stay exactly where they were given.
import { REACH_MIN, REACH_MAX, sketchControls, unitVector } from '../graph/sketch.js';

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a, b) => a.x * b.y - a.y * b.x;
const length = v => Math.hypot(v.x, v.y);
const FLAT = 1e-6;
const keep = reach => Math.max(REACH_MIN, Math.min(REACH_MAX, reach));

/**
 * The direction at a point between its neighbours: level at a turn up or down and upright at a turn
 * sideways, which are fixed; elsewhere anywhere between the ways to the two neighbours, `from` and `turn` on.
 */
function directionAt(before, point, after) {
  const u = sub(point, before), v = sub(after, point), flat = FLAT * (length(u) + length(v));
  const turns = axis => Math.abs(u[axis]) <= flat || Math.abs(v[axis]) <= flat || Math.sign(u[axis]) !== Math.sign(v[axis]);
  const across = u.x + v.x, up = u.y + v.y;
  if (turns('y') && Math.abs(across) > flat) return { tangent: { x: Math.sign(across), y: 0 } };
  if (turns('x') && Math.abs(up) > flat) return { tangent: { x: 0, y: Math.sign(up) } };
  const from = Math.atan2(u.y, u.x), turn = Math.atan2(cross(u, v), u.x * v.x + u.y * v.y);
  // The nearer neighbour counts more, as on a circle through the three points.
  return { from, turn, share: length(u) / (length(u) + length(v)) };
}
const turned = ({ from, turn }, share) => ({ x: Math.cos(from + turn * share), y: Math.sin(from + turn * share) });

/** Reaches between two inner points: one plain arc when their tangents meet between them, and `pull` on both sides of a bend that turns. */
function reachesBetween(a, b, pull) {
  const chord = sub(b.point, a.point), span = length(chord), turn = cross(a.tangent, b.tangent);
  if (Math.abs(turn) > 1e-6) {
    const ahead = cross(chord, b.tangent) / turn, behind = cross(a.tangent, chord) / turn;
    if (ahead > 0 && behind > 0 && ahead < 2 * span && behind < 2 * span) return [ahead / (2 * span), behind / (2 * span)];
  }
  return [pull, pull];
}
/** How far a side may reach toward an end without passing it. */
function limitToEnd(knot, end) {
  const chord = sub(end, knot.point), span = length(chord);
  const limits = ['x', 'y'].filter(axis => Math.abs(knot.tangent[axis]) > 1e-9).map(axis => Math.abs(chord[axis]) / (Math.abs(knot.tangent[axis]) * span));
  return Math.min(1, ...limits.filter(limit => limit > 0.1).map(limit => limit * 0.9));
}

/** The reach with which the curve leaves or meets an end in its own direction, if it can. */
function reachToEnd(knot, end) {
  if (!end.tangent) return null;
  const chord = sub(end.point, knot.point), span = length(chord), turn = cross(knot.tangent, end.tangent);
  const along = cross(chord, end.tangent) / turn, reach = Math.abs(along) / span;
  // The end's own direction goes on from there, not back.
  return Math.abs(turn) > 1e-6 && along * (knot.tangent.x * chord.x + knot.tangent.y * chord.y) > 0 && reach >= REACH_MIN && reach < 1.5 ? reach : null;
}

/** How hard the curve bends altogether: the square of its curvature along its length. A sharp corner costs the most. */
function bending(knots) {
  const [anchor, ...rest] = knots.slice(1, -1), through = rest.map((knot, i) => ({ id: `p${i}`, side: 'end', ...knot }));
  let total = 0;
  for (const points of sketchControls({ start: knots[0].point, end: knots.at(-1).point, anchor: anchor.point, tangent: anchor.tangent, leftReach: anchor.leftReach, rightReach: anchor.rightReach, through })) {
    const [a, b, c] = points, bend = { x: 2 * (a.x - 2 * b.x + c.x), y: 2 * (a.y - 2 * b.y + c.y) }, steps = 12;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps, speed = { x: 2 * (1 - t) * (b.x - a.x) + 2 * t * (c.x - b.x), y: 2 * (1 - t) * (b.y - a.y) + 2 * t * (c.y - b.y) }, pace = Math.max(length(speed), 1e-9);
      total += cross(speed, bend) ** 2 / pace ** 5 / steps;
    }
  }
  return total;
}

const SHARES = Object.freeze([0.04, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.96]);
const END_SHARES = Object.freeze([0.35, 0.5, 0.65, 0.8, 0.95]);
const PULLS = Object.freeze([0.12, 0.17, 0.22, 0.28, 1 / 3]);
/**
 * Points in order, each { point, tangent? } (at an end too), as { start, end, inner }, where every inner point has its
 * tangent and the reaches on both sides. Directions left open by the points are chosen for the gentlest curve.
 */
export function smoothKnots(points) {
  const inner = points.slice(1, -1).map((knot, i) => {
    const heading = sub(points[i + 2].point, points[i].point), given = knot.tangent && unitVector(knot.tangent);
    if (given) return { ...knot, tangent: given.x * heading.x + given.y * heading.y < 0 ? { x: -given.x, y: -given.y } : given };
    const free = directionAt(points[i].point, knot.point, points[i + 2].point);
    return { ...knot, tangent: free.tangent ?? turned(free, free.share), free: free.tangent ? null : free };
  });
  const first = inner[0], last = inner.at(-1), ends = { start: 0.5, end: 0.5 }, pulls = inner.map(() => 0.25), knots = [points[0], ...inner, points.at(-1)];
  const reach = () => {
    first.leftReach = reachToEnd(first, points[0]) ?? keep(limitToEnd(first, points[0].point) * ends.start);
    last.rightReach = reachToEnd(last, points.at(-1)) ?? keep(limitToEnd(last, points.at(-1).point) * ends.end);
    for (let i = 0; i < inner.length - 1; i++) { const [out, into] = reachesBetween(inner[i], inner[i + 1], pulls[i]); inner[i].rightReach = keep(out); inner[i + 1].leftReach = keep(into); }
    return bending(knots);
  };
  let best = reach();
  /** Try each value, keep the one that bends least. */
  const settle = (values, current, set) => {
    let kept = current;
    for (const value of values) { set(value); const cost = reach(); if (cost < best - 1e-12) { best = cost; kept = value; } }
    set(kept); reach();
    return kept;
  };
  for (let sweep = 0; sweep < 4; sweep++) {
    for (const knot of inner) if (knot.free) knot.free.share = settle(SHARES, knot.free.share, share => { knot.tangent = turned(knot.free, share); });
    for (let i = 0; i < inner.length - 1; i++) pulls[i] = settle(PULLS, pulls[i], pull => { pulls[i] = pull; });
    for (const side of ['start', 'end']) settle(END_SHARES, ends[side], share => { ends[side] = share; });
  }
  return { start: points[0], end: points.at(-1), inner: inner.map(({ free, ...knot }) => knot) };
}
