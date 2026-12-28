// Turns a short description (src/ai/guide.js explains it) into a drawing. A description says how shapes
// relate, such as "where D and S cross" or "touching the budget line", and the exact places are worked out
// here with the same geometry the drawing tools use, so the result is an ordinary drawing with its links.
import { createStore } from '../state.js';
import { ImportError, parseDocument } from '../import.js';
import { INK } from '../models/palette.js';
import { CURVE_FAMILIES, curveFamilyOf } from '../models/curve-families.js';
import { buildSnapTargets } from '../graph/snap.js';
import { contactBranches, curveTangentsAt, slopeOfDirection } from '../graph/curve-contacts.js';
import { buildFillRegions, fillLabelPosition, findFillRegion, joinRegions, pointInRing, signedArea } from '../graph/fill.js';
import { clipLine, directionOf } from '../graph/math.js';
import { lineEndPoints, lineParameter, onLineExtent, slopeThrough } from '../graph/line-extent.js';
import { pageViewport } from '../graph/page.js';
import { sketchControls, sketchMinimum } from '../graph/sketch.js';
import { listed, withJosa } from '../josa.js';
import { framesFor, graphCount, graphOf, LAYOUTS } from './layout.js';
import { MAX_SHAPES, plainName, readJson } from './read.js';
import { smoothKnots } from './smooth.js';

/** A shape that cannot be drawn as described; the message is for the user and the assistant. */
class Problem extends Error {}
/** A shape that refers to one described further on. */
class Later extends Error {}

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const quoted = name => `‘${name}’`;
const COLORS = Object.freeze({ ...INK, purple: INK.plum, grey: INK.gray, 검정: INK.black, 파랑: INK.blue, 빨강: INK.red, 초록: INK.green, 주황: INK.orange, 보라: INK.plum, 청록: INK.teal, 회색: INK.gray });
const colorOf = value => { const name = typeof value === 'string' ? value.trim().toLowerCase() : ''; return Object.hasOwn(COLORS, name) ? COLORS[name] : /^#[0-9a-f]{6}$/.test(name) ? name : null; };
/** The families under the names an assistant may use for them. */
const FAMILIES = Object.freeze({ 'cobb-douglas': 'cobb-douglas', indifference: 'cobb-douglas', isoquant: 'cobb-douglas', hyperbola: 'rectangular-hyperbola', 'rectangular-hyperbola': 'rectangular-hyperbola',
  substitutes: 'substitutes', complements: 'complements', quasilinear: 'quasilinear', ppc: 'ppc', ppf: 'ppc' });
const AXES = Object.freeze({ 'x-axis': 0, 'y-axis': 1 });

/** Half the length, on the sheet, of the shortest line worth drawing. */
const SHORTEST = 0.01;
/** The points one curve may be given. */
const MOST_POINTS = 60;
/** How far, as a share of the graph, a straight line may stop short of what it is said to cross, and how far apart strokes said to touch may run. */
const SHORTFALL = 0.2, NEARLY = 0.03;
const closest = (p, a, b) => { const v = { x: b.x - a.x, y: b.y - a.y }, t = Math.max(0, Math.min(1, ((p.x - a.x) * v.x + (p.y - a.y) * v.y) / (v.x ** 2 + v.y ** 2 || 1))); return { x: a.x + t * v.x, y: a.y + t * v.y }; };
/** How far past the ends of a line a point of its direction is. */
const shortOf = (line, point) => { const t = lineParameter(line, point), [from, to] = line.extent; return Math.max(0, from - t, t - to); };

/** Builds one description. All places inside are coordinates of the sheet; a frame turns a graph's own numbers into them. */
class Builder {
  constructor(store, frames) { this.store = store; this.frames = frames; this.shapes = []; this.waiting = []; this.failed = new Set(); }
  get state() { return this.store.getState(); }
  get bounds() { return pageViewport(this.state).bounds; }

  // Names ------------------------------------------------------------------------------------------
  names(item) { return [item.id, item.name, item.text].filter(value => typeof value === 'string' || typeof value === 'number').flatMap(value => [String(value), plainName(value)]); }
  /** The shape a name means: one of these kinds first, of the same graph first, and the last one drawn when several share it. */
  find(name, frame, kinds) {
    if (typeof name !== 'string' && typeof name !== 'number') throw new Problem('가리키는 도형의 이름이 없습니다.');
    const key = String(name), known = this.shapes.filter(shape => shape.names.includes(key) || shape.names.includes(plainName(key)));
    const fits = known.filter(shape => kinds.includes(shape.kind)), pick = list => list.findLast(shape => shape.frame === frame) ?? list.at(-1);
    const waits = this.waiting.filter(item => this.names(item).includes(key) || this.names(item).includes(plainName(key))), here = item => (graphOf(item) === frame.index);
    if (waits.some(item => kinds.includes(item.type) && (here(item) ? !fits.some(shape => shape.frame === frame) : !fits.length))) throw new Later(key);
    const found = pick(fits) ?? pick(known);
    if (found) return found;
    if (this.failed.has(key) || this.failed.has(plainName(key))) throw new Problem(`${withJosa(quoted(key), '을', '를')} 그리지 못해 함께 빠졌습니다.`);
    throw new Problem(`${withJosa(quoted(key), '이라는', '라는')} 이름의 도형이 없습니다.`);
  }
  /** A stroke that can be crossed or touched, or an axis of the graph. */
  stroke(name, frame) {
    if (Object.hasOwn(AXES, name)) return { ids: [frame.axisIds[AXES[name]]], frame, axis: name, label: name === 'x-axis' ? '가로축' : '세로축' };
    const shape = this.find(name, frame, ['line', 'curve']);
    if (!['line', 'curve'].includes(shape.kind)) throw new Problem(`${withJosa(quoted(name), '은', '는')} 선이나 곡선이 아닙니다.`);
    return { ...shape, label: plainName(name) };
  }
  objects(ids) { const { lines, curves, sketches } = this.state; return [...lines, ...curves, ...sketches].filter(object => ids.includes(object.id)); }

  // Places -----------------------------------------------------------------------------------------
  /** Where two strokes meet, from the magnets' own search over just these two. */
  meetings(a, b, kinds = ['intersection', 'tangent', 'intercept'], ...extra) {
    const state = this.state, ids = [...a.ids, ...b.ids], only = list => list.filter(object => ids.includes(object.id));
    const alone = { ...state, lines: [...only(state.lines), ...extra], curves: only(state.curves), sketches: only(state.sketches), sums: [], points: [], texts: [], fills: [], groups: [], links: [] };
    return buildSnapTargets(alone, this.bounds).crossings.filter(target => kinds.includes(target.kind)
      && a.ids.some(id => target.ids?.includes(id)) && b.ids.some(id => target.ids?.includes(id)));
  }
  /** Where two strokes would meet if a straight one that stops short of the other went on: it is drawn on to there. */
  meetingsBeyond(a, b, frame) {
    const lines = [a, b].map(stroke => { const [object] = stroke.axis ? [] : this.objects(stroke.ids); return object?.type === 'line' && stroke.ids.length === 1 ? object : null; });
    const full = (stroke, line, i) => line ? { ids: [`line-0${i}`], line: { ...line, id: `line-0${i}`, extent: undefined } } : stroke;
    const [whole, other] = [full(a, lines[0], 0), full(b, lines[1], 1)], extra = [whole.line, other.line].filter(Boolean);
    if (!extra.length) return [];
    const { region: r } = frame, longest = Math.min(r.xMax - r.xMin, r.yMax - r.yMin) * SHORTFALL;
    const near = this.meetings(whole, other, ['intersection', 'intercept'], ...extra).map(({ point }) => ({ point, gap: Math.max(...lines.map(line => line ? shortOf(line, point) : 0)) })).filter(({ gap }) => gap <= longest);
    if (!near.length) return [];
    const { point } = near.reduce((best, next) => next.gap < best.gap ? next : best);
    for (const line of lines) if (line && !onLineExtent(line, point)) this.lengthen(line, point);
    return [{ point, kind: 'intersection', ids: [...a.ids.slice(0, 1), ...b.ids.slice(0, 1)] }];
  }
  lengthen(line, point) {
    const t = lineParameter(line, point), [from, to] = line.extent;
    this.store.selectObject(line.id);
    this.store.updateSelected({ extent: [Math.min(from, t), Math.max(to, t)] });
    const shape = this.shapes.find(({ ids }) => ids.includes(line.id));
    if (shape?.ends) shape.ends = shape.ends.map(end => { const own = lineParameter(line, end); return (t < from && Math.abs(own - from) < 1e-6) || (t > to && Math.abs(own - to) < 1e-6) ? point : end; });
  }
  /** Where two strokes come nearest, when that is as good as meeting: curves given by their points only seldom touch exactly. */
  nearest(a, b, frame) {
    const [one, two] = [a, b].map(stroke => this.traces(stroke)), { region: r } = frame, limit = Math.min(r.xMax - r.xMin, r.yMax - r.yMin) * NEARLY;
    const found = [];
    for (const line of one) for (const [i, p] of line.entries()) {
      const next = line[i + 1] ?? p;
      for (const other of two) for (let j = 1; j < other.length; j++) {
        const at = closest(p, other[j - 1], other[j]), gap = distance(p, at);
        if (gap <= limit) { const u = { x: next.x - p.x, y: next.y - p.y }, v = { x: other[j].x - other[j - 1].x, y: other[j].y - other[j - 1].y }; found.push({ point: p, gap, turn: Math.abs(u.x * v.y - u.y * v.x) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || Infinity) }); }
      }
    }
    return found;
  }
  /** The drawn strokes as many short steps. */
  traces(stroke) {
    if (stroke.axis) return [];
    return this.objects(stroke.ids).flatMap(object => {
      if (object.type === 'line') { const [p, q] = lineEndPoints(object); return [Array.from({ length: 201 }, (_, i) => ({ x: p.x + (q.x - p.x) * i / 200, y: p.y + (q.y - p.y) * i / 200 }))]; }
      if (object.type === 'sketch') return [sketchControls(object).flatMap(([p, q, s]) => Array.from({ length: 41 }, (_, i) => { const t = i / 40, u = 1 - t; return { x: u * u * p.x + 2 * u * t * q.x + t * t * s.x, y: u * u * p.y + 2 * u * t * q.y + t * t * s.y }; }))];
      return CURVE_FAMILIES[object.family]?.clip(object, this.bounds) ?? [];
    });
  }
  /** Where two strokes nearly touch: running the same way, and closest there. The place is on the first one. */
  touchingNearly(a, b, near, frame) {
    const found = this.nearest(a, b, frame).filter(({ turn }) => turn < 0.35);
    if (!found.length) return [];
    const { point } = near ? this.place(near, frame) : { point: null };
    // Of the places that run side by side, the most parallel; `near` chooses between separate ones.
    const best = found.reduce((kept, next) => { const cost = item => item.gap + item.turn + (point ? distance(item.point, point) * 0.2 : 0); return cost(next) < cost(kept) ? next : kept; });
    return [{ point: best.point, kind: 'shape', ids: a.ids.slice(0, 1) }];
  }
  /** Where the end of a curve stops just short of a stroke. */
  endingAt(a, b, frame) {
    const found = this.nearest(a, b, frame);
    if (!found.length) return [];
    return [{ point: found.reduce((best, next) => next.gap < best.gap ? next : best).point, kind: 'shape', ids: a.ids.slice(0, 1) }];
  }
  /** One of several places: the nearest to `near`, or else the one farthest right. */
  pick(targets, near, frame) {
    if (!near) return targets.reduce((best, target) => target.point.x > best.point.x + 1e-9 ? target : best);
    const { point } = this.place(near, frame);
    return targets.reduce((best, target) => distance(target.point, point) < distance(best.point, point) ? target : best);
  }
  /** A number of a place: as it is, or the x or y that another place has. */
  number(value, axis, frame) {
    if (Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
    if (value === undefined || value === null) throw new Problem('좌표가 빠졌습니다.');
    const place = this.place(value, frame);
    return place.frame.toOwn(place.point)[axis];
  }
  /**
   * A place on the sheet: { point, snap, frame }. `snap` tells what it stands on, as a magnet would.
   * Written as [x, y], the name of a point, or an object such as { cross: ["D", "S"] }.
   */
  place(value, frame) {
    const at = (point, snap = null, own = frame) => {
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y) || Math.abs(point.x) > 1e5 || Math.abs(point.y) > 1e5) throw new Problem('좌표를 읽을 수 없습니다.');
      return { point: { x: point.x, y: point.y }, snap: snap && { ...snap, point }, frame: own };
    };
    if (typeof value === 'string') {
      const shape = this.find(value, frame, ['point']);
      if (shape.kind !== 'point') throw new Problem(`${withJosa(quoted(value), '은', '는')} 점이 아닙니다.`);
      return at(shape.point, { kind: 'point', ids: shape.ids }, shape.frame);
    }
    if (Array.isArray(value)) {
      if (value.length !== 2) throw new Problem('좌표는 [x, y]로 적습니다.');
      const own = { x: this.number(value[0], 'x', frame), y: this.number(value[1], 'y', frame) }, related = value.some(part => !Number.isFinite(part));
      const axis = own.y === 0 && own.x !== 0 ? 0 : own.x === 0 && own.y !== 0 ? 1 : null;
      return at(frame.toSheet(own), related && axis !== null ? { kind: 'shape', ids: [frame.axisIds[axis]] } : null);
    }
    if (!isObject(value)) throw new Problem('위치가 빠졌습니다.');
    if (value.cross || value.touch && Array.isArray(value.touch)) {
      const names = value.cross ?? value.touch;
      if (!Array.isArray(names) || names.length !== 2) throw new Problem('만나는 두 도형의 이름을 적습니다.');
      const [a, b] = names.map(name => this.stroke(name, frame)), own = a.axis ? b.frame : a.frame;
      let targets = this.meetings(a, b, value.cross ? undefined : ['tangent']);
      if (!targets.length) targets = value.cross ? this.meetingsBeyond(a, b, own) : this.touchingNearly(a, b, value.near, frame);
      if (!targets.length && value.cross) targets = this.endingAt(a, b, own);
      if (!targets.length) throw new Problem(`${withJosa(listed([a.label, b.label]), '이', '가')} ${value.cross ? '만나지' : '닿지'} 않습니다.`);
      if (value.cross && !value.near) {
        // Strokes that both start at the origin are meant to meet again.
        const again = targets.filter(target => distance(target.point, own.origin) > 1e-6);
        if (!again.length) throw new Problem(`${withJosa(listed([a.label, b.label]), '은', '는')} 원점에서만 만납니다. 다시 만나도록 그립니다.`);
        targets = again;
      }
      const target = this.pick(targets, value.near, frame);
      return at(target.point, { kind: target.kind, ids: target.ids }, own);
    }
    for (const key of ['lowest', 'highest']) if (value[key] !== undefined) {
      const stroke = this.stroke(value[key], frame), curves = this.objects(stroke.ids).filter(object => object.type === 'sketch'), sign = key === 'lowest' ? 1 : -1;
      if (!curves.length) throw new Problem(`${quoted(value[key])}의 가장 ${key === 'lowest' ? '낮은' : '높은'} 점을 찾을 수 없습니다.`);
      const best = curves.map(curve => ({ id: curve.id, point: sign > 0 ? sketchMinimum(curve) : highestOf(curve) })).reduce((kept, next) => (next.point.y - kept.point.y) * sign < 0 ? next : kept);
      const inside = curves.every(curve => [curve.start, curve.end].every(end => distance(end, best.point) > 1e-6));
      return at(best.point, { kind: sign > 0 && inside ? 'minimum' : 'shape', ids: [best.id] }, stroke.frame);
    }
    for (const key of ['start', 'end']) if (value[key] !== undefined) {
      const stroke = this.stroke(value[key], frame);
      if (!stroke.ends) throw new Problem(`${quoted(value[key])}의 끝점을 찾을 수 없습니다.`);
      return at(stroke.ends[key === 'start' ? 0 : 1], { kind: 'endpoint', ids: stroke.ids }, stroke.frame);
    }
    if (value.middle !== undefined) {
      if (!Array.isArray(value.middle) || !value.middle.length) throw new Problem('가운데를 잡을 위치들이 빠졌습니다.');
      const points = value.middle.map(part => this.place(part, frame).point);
      return at({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });
    }
    if (value.on !== undefined) return this.placeOn(value, frame);
    if ('x' in value && 'y' in value) return this.place([value.x, value.y], frame);
    throw new Problem('위치를 읽을 수 없습니다.');
  }
  /** A place on a stroke: at an x, at a y, or where it runs in a direction. */
  placeOn(value, frame) {
    const stroke = this.stroke(value.on, frame), own = stroke.frame;
    const done = point => ({ point, snap: { kind: 'shape', ids: stroke.ids.slice(0, 1), point }, frame: own });
    if (value.parallelTo !== undefined || value.slope !== undefined) {
      const found = this.contactsAlong(stroke, this.slopeOf(value, frame));
      if (!found.length) throw new Problem(`${quoted(stroke.label)}에 그 기울기인 곳이 없습니다.`);
      return done(this.pick(found.map(point => ({ point })), value.near, frame).point);
    }
    const axis = value.x !== undefined ? 'x' : value.y !== undefined ? 'y' : null;
    if (!axis) throw new Problem(`${quoted(stroke.label)}의 어디인지 x나 y로 적습니다.`);
    const number = this.number(value[axis], axis, frame), anchor = own.toSheet({ x: 0, y: 0, [axis]: number });
    const guide = { id: 'line-0', type: 'line', anchor, slope: axis === 'x' ? null : 0 };
    if (stroke.axis) return done(own.toSheet({ x: 0, y: 0, [stroke.axis[0]]: number }));
    const [object] = this.objects(stroke.ids), along = object?.type === 'line' && Math.abs(directionOf(object.slope)[axis]) < 1e-9;
    if (along) throw new Problem(`${withJosa(quoted(stroke.label), '은', '는')} ${axis === 'x' ? '수직선이므로 y로' : '수평선이므로 x로'} 자리를 적습니다.`);
    let targets = this.meetings(stroke, { ids: ['line-0'] }, ['intersection', 'tangent'], guide);
    if (!targets.length && object?.type === 'line' && stroke.ids.length === 1) targets = this.reached(object, guide, own);
    if (!targets.length) throw new Problem(`${withJosa(quoted(stroke.label), '은', '는')} ${axis} = ${Number(number.toPrecision(4))}까지 이어지지 않습니다.`);
    return done(this.pick(targets, value.near, frame).point);
  }

  /** The place of a straight line on a guide a little past its end, drawn on to there. */
  reached(line, guide, frame) {
    const { region: r } = frame, [target] = this.meetings({ ids: ['line-00'] }, { ids: [guide.id] }, ['intersection'], { ...line, id: 'line-00', extent: undefined }, guide);
    if (!target || shortOf(line, target.point) > Math.min(r.xMax - r.xMin, r.yMax - r.yMin) * SHORTFALL) return [];
    this.lengthen(line, target.point);
    return [target];
  }

  // Directions -------------------------------------------------------------------------------------
  /** The slope on the sheet that `slope` or `parallelTo` asks for; null is upright. */
  slopeOf(value, frame) {
    if (value.parallelTo !== undefined) {
      const line = this.objects(this.stroke(value.parallelTo, frame).ids).find(object => object.type === 'line');
      if (!line) throw new Problem(`${withJosa(quoted(value.parallelTo), '은', '는')} 직선이 아닙니다.`);
      return line.slope;
    }
    if (value.slope === 'vertical') return null;
    if (!Number.isFinite(value.slope)) throw new Problem('기울기를 읽을 수 없습니다.');
    return frame.slopeToSheet(value.slope);
  }
  contactsAlong(stroke, slope) {
    const d = directionOf(slope), angle = Math.atan2(d.y, d.x);
    return this.objects(stroke.ids).flatMap(object => contactBranches(object, this.bounds)).filter(branch => !branch.straight)
      .map(branch => branch.contact(angle)).filter(Boolean).map(contact => contact.point);
  }
  /** The slope of a stroke at a place on it. */
  slopeAt(stroke, point) {
    if (stroke.axis) return stroke.axis === 'x-axis' ? 0 : null;
    const [object] = this.objects(stroke.ids);
    if (object?.type === 'line') return object.slope;
    const [found] = curveTangentsAt(this.state, this.bounds, point, stroke.ids);
    if (!found) throw new Problem(`${quoted(stroke.label)}의 그 자리에서는 방향을 정할 수 없습니다.`);
    return slopeOfDirection(found.direction);
  }
  /** Where a line through an outside place touches a curve. */
  contactsFrom(stroke, from) {
    const found = [];
    for (const branch of this.objects(stroke.ids).flatMap(object => contactBranches(object, this.bounds))) {
      if (branch.straight) continue;
      const [low, high] = branch.range, steps = 64;
      const side = angle => { const p = branch.contact(angle)?.point; return p ? (p.x - from.x) * Math.sin(angle) - (p.y - from.y) * Math.cos(angle) : NaN; };
      for (let i = 0; i < steps; i++) {
        let a = low + (high - low) * i / steps, b = low + (high - low) * (i + 1) / steps;
        const start = side(a);
        if (!(start * side(b) <= 0)) continue;
        for (let n = 0; n < 60; n++) { const middle = (a + b) / 2; if (start * side(middle) <= 0) b = middle; else a = middle; }
        const point = branch.contact((a + b) / 2)?.point;
        if (point && distance(point, from) > 1e-6 && !found.some(other => distance(other, point) < 1e-6)) found.push(point);
      }
    }
    return found;
  }

  // Shapes -----------------------------------------------------------------------------------------
  frameOf(item) {
    const index = graphOf(item), frame = this.frames[index - 1];
    if (!frame) throw new Problem(Number.isInteger(index) ? `${index}번 그래프가 없습니다.` : '그래프 번호는 1, 2처럼 적습니다.');
    return frame;
  }
  /** Name, color and stroke of a new shape, and its place in the list of names. */
  finish(item, ids, record) {
    const name = plainName(item.name), color = colorOf(item.color);
    for (const [index, id] of ids.entries()) {
      this.store.selectObject(id);
      this.store.updateSelected({ ...(name && !index ? { name } : {}), style: item.dashed === true || item.style === 'dashed' ? 'dashed' : 'solid', weight: item.bold === true ? 'bold' : item.thin === true ? 'thin' : 'normal' });
      this.store.colorSelected(color ?? INK.black);
    }
    if (ids.length > 1) { this.store.selectObjects(ids); this.store.groupSelected(); }
    this.shapes.push({ names: this.names(item), ids, ...record });
  }
  /** Two straight lines do not touch: one lies on the other, which is no relation to record. */
  touching(id, stroke, point, roles) { if (stroke.ids[0] !== id && this.objects([id, ...stroke.ids]).some(object => object.type !== 'line')) this.store.recordSnaps(id, { roles, snaps: { shape: { kind: 'tangent', ids: stroke.ids.slice(0, 1), point } } }); }

  line(item) {
    const frame = this.frameOf(item), across = ([a, b]) => a.x > b.x || (a.x === b.x && a.y > b.y) ? [b, a] : [a, b];
    let ends, snaps = null, touched = null;
    /** The part of a straight line inside the graph, or `length` of it around a place. */
    const within = (point, slope) => {
      const d = directionOf(slope), half = Number.isFinite(item.length) && item.length > 0 ? item.length / 2 / Math.hypot(d.x / frame.scale.x, d.y / frame.scale.y) : Infinity;
      if (half < SHORTEST) throw new Problem('길이가 너무 짧습니다.');
      if (half < distance({ x: frame.whole.xMin, y: frame.whole.yMin }, { x: frame.whole.xMax, y: frame.whole.yMax })) return [{ x: point.x - d.x * half, y: point.y - d.y * half }, { x: point.x + d.x * half, y: point.y + d.y * half }];
      const part = clipLine({ anchor: point, slope }, slope ? frame.whole : frame.region);
      if (!part || distance(...part) < 1e-6) throw new Problem('그래프 안을 지나지 않습니다.');
      return across(part);
    };
    if (item.from !== undefined && item.to !== undefined) {
      const from = this.place(item.from, frame), to = this.place(item.to, frame);
      if (distance(from.point, to.point) < 1e-6) throw new Problem('시작점과 끝점이 같습니다.');
      if (item.extend === true) ends = within(from.point, slopeThrough(from.point, to.point));
      else { ends = [from.point, to.point]; snaps = { ...(from.snap ? { start: from.snap } : {}), ...(to.snap ? { end: to.snap } : {}) }; }
    } else if (item.touch !== undefined) {
      const stroke = this.stroke(item.touch, frame);
      let point, slope;
      if (item.at !== undefined || item.x !== undefined || item.y !== undefined) {
        point = this.contactPlace(item, frame).point; slope = this.slopeAt(stroke, point);
      } else if (item.through !== undefined) {
        const from = this.place(item.through, frame).point, found = this.contactsFrom(stroke, from);
        if (!found.length) throw new Problem(`그 점에서 ${quoted(stroke.label)}에 닿는 직선이 없습니다.`);
        point = this.pick(found.map(p => ({ point: p })), item.near, frame).point; slope = slopeThrough(from, point);
      } else {
        const found = this.contactsAlong(stroke, slope = this.slopeOf(item, frame));
        if (!found.length) throw new Problem(`그 기울기로는 ${quoted(stroke.label)}에 닿지 않습니다.`);
        point = this.pick(found.map(p => ({ point: p })), item.near, frame).point;
      }
      ends = within(point, slope); touched = { stroke, point };
    } else if (item.through !== undefined) ends = within(this.place(item.through, frame).point, this.slopeOf(item, frame));
    else if (item.x !== undefined) ends = within(frame.toSheet({ x: this.number(item.x, 'x', frame), y: 0 }), null);
    else if (item.y !== undefined) ends = within(frame.toSheet({ x: 0, y: this.number(item.y, 'y', frame) }), 0);
    else throw new Problem('직선의 위치가 빠졌습니다.');
    const id = this.store.addLine(...ends, { kind: 'segment', snaps });
    if (!id) throw new Problem('직선을 그릴 수 없습니다.');
    this.finish(item, [id], { kind: 'line', frame, ends });
    if (touched) this.touching(id, touched.stroke, touched.point, ['shape']);
  }
  /** Where `touch` is meant to happen: at an x or y of the touched stroke, or at a place on it. */
  contactPlace(item, frame) {
    if (item.at === undefined) return this.placeOn({ on: item.touch, x: item.x, y: item.y, near: item.near }, frame);
    const place = this.place(item.at, frame), stroke = this.stroke(item.touch, frame);
    if (!stroke.axis && !this.onStroke(stroke, place.point)) return this.placeOn({ on: item.touch, x: { x: item.at, y: 0 } }, frame);
    return place;
  }
  onStroke(stroke, point) {
    const [object] = this.objects(stroke.ids);
    if (object?.type === 'line') { const d = directionOf(object.slope); return Math.abs((point.x - object.anchor.x) * d.y - (point.y - object.anchor.y) * d.x) < 1e-6; }
    return curveTangentsAt(this.state, this.bounds, point, stroke.ids).length > 0;
  }

  curve(item) {
    if (item.family !== undefined) { this.familyCurve(item); return; }
    const frame = this.frameOf(item);
    if (!Array.isArray(item.points) || item.points.length < 2) throw new Problem('곡선이 지나는 점을 세 개 이상 적습니다.');
    if (item.points.length > MOST_POINTS) throw new Problem(`곡선이 지나는 점은 ${MOST_POINTS}개까지입니다.`);
    const knots = [];
    for (const part of item.points) {
      let place, tangent = null, touched = null;
      if (isObject(part) && part.touch !== undefined && !Array.isArray(part.touch)) {
        place = this.contactPlace(part, frame); touched = this.stroke(part.touch, frame);
        tangent = directionOf(this.slopeAt(touched, place.point));
        place.snap = { kind: 'tangent', ids: touched.ids.slice(0, 1), point: place.point };
      } else place = this.place(part, frame);
      if (!knots.length || distance(place.point, knots.at(-1).point) > 1e-6) knots.push({ point: place.point, snap: place.snap, tangent, touched });
    }
    if (knots.length > 3 && distance(knots[0].point, knots.at(-1).point) < 1e-6) this.loop(item, frame, knots.slice(0, -1));
    else this.sketch(item, frame, knots);
  }
  /** A curve that comes back to where it began: two halves that meet at its outermost places, running straight on there. */
  loop(item, frame, ring) {
    const outermost = axis => { const values = ring.map(knot => knot.point[axis]); return [values.indexOf(Math.min(...values)), values.indexOf(Math.max(...values))].sort((a, b) => a - b); };
    for (const [axis, tangent] of [['x', { x: 0, y: 1 }], ['y', { x: 1, y: 0 }]]) {
      const [i, j] = outermost(axis), turned = ring.map((knot, n) => n === i || n === j ? { ...knot, tangent: knot.tangent ?? tangent } : knot);
      if (j - i < 2 || i + ring.length - j < 2) continue;
      this.finish(item, [turned.slice(i, j + 1), [...turned.slice(j), ...turned.slice(0, i + 1)]].map(half => this.addSketch(half).id), { kind: 'curve', frame });
      return;
    }
    throw new Problem('닫힌 곡선은 지나는 점을 네 개 이상 적습니다.');
  }
  sketch(item, frame, knots) {
    if (knots.length === 2) {
      // A straight line only meets what a curve would have touched.
      const role = (name, knot) => knot.snap ? { [name]: knot.touched ? { ...knot.snap, kind: 'shape' } : knot.snap } : {};
      const id = this.store.addLine(knots[0].point, knots[1].point, { kind: 'segment', snaps: { ...role('start', knots[0]), ...role('end', knots[1]) } });
      this.finish(item, [id], { kind: 'line', frame, ends: knots.map(knot => knot.point) });
      return;
    }
    if (knots.length < 2) throw new Problem('곡선이 지나는 점을 세 개 이상 적습니다.');
    const { id, start, end } = this.addSketch(knots);
    this.finish(item, [id], { kind: 'curve', frame, ends: [start.point, end.point] });
  }
  /** One free curve through at least three knots. */
  addSketch(knots) {
    const role = (name, knot) => knot.snap ? { [name]: knot.snap } : {};
    const { start, end, inner } = smoothKnots(knots), middle = Math.max(0, inner.findIndex(knot => knot.touched)) || Math.floor((inner.length - 1) / 2), anchor = inner[middle];
    const id = this.store.addSketch(start.point, end.point, anchor.point, { mode: 'auto', tangent: anchor.tangent, before: inner.slice(0, middle), after: inner.slice(middle + 1),
      snaps: { ...role('start', start), ...role('end', end), ...role('anchor', anchor) } });
    if (!id) throw new Problem('이 점들로는 곡선을 그릴 수 없습니다.');
    const { through = [] } = this.state.sketches.find(sketch => sketch.id === id), others = inner.filter(knot => knot !== anchor);
    this.store.updateSelected({ leftReach: anchor.leftReach, rightReach: anchor.rightReach,
      ...(through.length ? { through: through.map((point, i) => ({ ...point, leftReach: others[i].leftReach, rightReach: others[i].rightReach })) } : {}) });
    return { id, start, end };
  }

  /** A library curve: through a place, or touching a line or curve at a place or wherever its shape does. */
  familyCurve(item) {
    const frame = this.frameOf(item), family = Object.hasOwn(FAMILIES, item.family) ? FAMILIES[item.family] : null;
    if (!family) throw new Problem(`${withJosa(quoted(plainName(item.family)), '은', '는')} 없는 곡선 종류입니다.`);
    // Worked out as seen from the graph's own origin, in the units of the sheet.
    const mirror = { x: Math.sign(frame.scale.x), y: Math.sign(frame.scale.y) }, turned = mirror.x * mirror.y;
    const local = p => ({ x: (p.x - frame.origin.x) * mirror.x, y: (p.y - frame.origin.y) * mirror.y }), sheet = p => ({ x: frame.origin.x + p.x * mirror.x, y: frame.origin.y + p.y * mirror.y });
    let curve = { type: 'curve', family, anchor: { x: 3, y: 3 }, shape: item.shape > 0 && Number.isFinite(item.shape) ? item.shape : 1, linearAxis: 'y' }, touched = null, snap = null;
    if (family === 'substitutes' && item.slope !== undefined) curve.shape = -turned * this.slopeOf({ slope: item.slope }, frame);
    if (item.touch !== undefined) {
      const stroke = this.stroke(item.touch, frame);
      if (item.at !== undefined || item.x !== undefined || item.y !== undefined) {
        const { point } = this.contactPlace(item, frame), slope = this.slopeAt(stroke, point);
        curve = this.fitted(curve, local(point), slope === null ? null : slope * turned);
        touched = { stroke, point };
      } else {
        const line = this.objects(stroke.ids).find(object => object.type === 'line');
        if (!line) throw new Problem(`${quoted(stroke.label)}의 어디에 닿는지 x로 적습니다.`);
        const found = curveFamilyOf(curve).onLine(curve, { anchor: local(line.anchor), slope: line.slope === null ? null : line.slope * turned });
        if (!found) throw new Problem(`${quoted(stroke.label)}에 닿게 그릴 수 없습니다.`);
        curve.anchor = found.anchor; touched = { stroke, point: sheet(found.point) };
      }
    } else if (family === 'ppc' && Array.isArray(item.ends)) {
      const [x, y] = [this.number(item.ends[0], 'x', frame) * Math.abs(frame.scale.x), this.number(item.ends[1], 'y', frame) * Math.abs(frame.scale.y)];
      curve.anchor = { x: x / Math.SQRT2, y: y / Math.SQRT2 };
    } else {
      const place = this.place(item.through ?? item.at, frame);
      curve.anchor = local(place.point); snap = place.snap;
    }
    if (!(curve.anchor.x > 0.05 && curve.anchor.y > 0.05)) throw new Problem('이 곡선은 두 축 안쪽을 지나야 합니다.');
    if (!(curve.shape > 0)) throw new Problem('이 곡선은 오른쪽 아래로 내려가야 합니다.');
    if (frame.home) {
      const id = this.store.addIndifference(family, { anchor: sheet(curve.anchor), opposite: Boolean(frame.opposite), oppositeOrigin: frame.opposite });
      if (frame.opposite && !this.state.curves.find(object => object.id === id)?.orientation) { this.store.removeSelected(); throw new Problem('B의 자리에는 그릴 수 없는 곡선입니다.'); }
      this.store.updateSelected({ shape: curve.shape });
      if (Math.abs((this.state.curves.find(object => object.id === id)?.shape ?? curve.shape) - curve.shape) > 1e-6) { this.store.removeSelected(); throw new Problem('닿는 자리가 축에 너무 가깝습니다.'); }
      this.finish(item, [id], { kind: 'curve', frame });
      if (snap) this.store.recordSnaps(id, { roles: ['anchor'], snaps: { anchor: snap } });
    } else this.copyOfFamily(item, frame, curve, sheet, mirror, touched);
    const { ids } = this.shapes.at(-1);
    if (touched && family !== 'complements' && frame.home) this.touching(ids[0], touched.stroke, touched.point, ['shape']);
  }
  /** The curve of its family through a point with a slope there. */
  fitted(curve, p, slope) {
    const next = { ...curve, anchor: { ...p } };
    if (curve.family === 'complements') return next;
    if (slope === null || slope >= 0) throw new Problem('이 곡선은 오른쪽 아래로 내려가는 선에만 닿습니다.');
    const steep = -slope * p.x / p.y;
    if (curve.family === 'ppc') {
      const up = 1 / (p.y * (p.y - slope * p.x)), side = -slope * up * p.y / p.x;
      return { ...next, anchor: { x: 1 / Math.sqrt(2 * side), y: 1 / Math.sqrt(2 * up) } };
    }
    if (curve.family === 'substitutes') return { ...next, shape: -slope };
    if (curve.family === 'quasilinear') return { ...next, shape: -slope * p.x };
    if (curve.family === 'rectangular-hyperbola' && Math.abs(steep - 1) > 1e-6) next.family = 'cobb-douglas';
    if (steep < 0.15 || steep > 20) throw new Problem('닿는 자리가 축에 너무 가깝습니다.');
    return { ...next, shape: steep };
  }
  /** The same shape as a free curve that stays in its graph. */
  copyOfFamily(item, frame, curve, sheet, mirror, touched) {
    const { region: r } = frame, a = curve.anchor, width = r.xMax - r.xMin, height = r.yMax - r.yMin;
    if (curve.family === 'complements') {
      const [up, across] = [{ x: a.x, y: height }, { x: width, y: a.y }].map(end => this.store.addLine(sheet(a), sheet(end), { kind: 'segment' }));
      this.finish(item, [across, up], { kind: 'curve', frame }); return;
    }
    const family = CURVE_FAMILIES[curve.family], own = { xMin: 0, xMax: width, yMin: 0, yMax: height }, range = family.parameterRange(curve, own);
    if (!range) throw new Problem('그래프 안을 지나지 않습니다.');
    const pieces = family.clip(curve, own).flatMap(piece => [piece[0], piece.at(-1)]), first = pieces[0], last = pieces.at(-1);
    if (curve.family === 'substitutes') { this.sketch(item, frame, [first, last].map(point => ({ point: sheet(point), snap: null }))); return; }
    const vector = p => family.tangentVector(curve, p), angle = p => Math.atan2(vector(p).y, vector(p).x), from = angle(first), to = angle(last), knots = [];
    // Places at even turns of direction, with the touching place among them.
    for (let i = 1; i < 8; i++) { const p = family.contact(curve, Math.tan(from + (to - from) * i / 8)); if (p) knots.push({ p }); }
    const meets = touched && { x: (touched.point.x - frame.origin.x) * mirror.x, y: (touched.point.y - frame.origin.y) * mirror.y };
    const kept = knots.filter(({ p }) => distance(p, first) > 0.05 && distance(p, last) > 0.05 && (!meets || distance(p, meets) > 0.3));
    if (meets) kept.push({ p: meets, touched: touched.stroke });
    kept.sort((m, n) => m.p.x - n.p.x);
    this.sketch(item, frame, [{ point: sheet(first), snap: null }, ...kept.map(({ p, touched: stroke }) => ({ point: sheet(p), tangent: { x: vector(p).x * mirror.x, y: vector(p).y * mirror.y }, touched: stroke,
      snap: stroke ? { kind: 'tangent', ids: stroke.ids.slice(0, 1), point: sheet(p) } : null })), { point: sheet(last), snap: null }]);
  }

  point(item) {
    const frame = this.frameOf(item), place = this.place(item.at ?? (item.x !== undefined ? [item.x, item.y] : undefined), frame), name = plainName(item.name);
    const id = this.store.addPoint(place.point, { snap: place.snap }), guides = item.guides;
    const named = Array.isArray(guides) ? { x: guides[0], y: guides[1] } : isObject(guides) ? guides : null, short = value => plainName(value).slice(0, 40);
    this.store.updateSelected({ ...(name ? { name } : {}), ...(guides ? { guides: true } : {}), ...(named ? { guideNames: { x: short(named.x), y: short(named.y) } } : {}) });
    const color = colorOf(item.color);
    if (color) this.store.colorSelected(color);
    this.shapes.push({ names: this.names(item), ids: [id], kind: 'point', frame, point: place.point });
  }
  text(item) {
    const frame = this.frameOf(item), text = plainName(item.text ?? item.name), { point } = this.place(item.at, frame);
    if (!text) throw new Problem('글자가 비어 있습니다.');
    this.store.addText(point, text);
    if (['small', 'large'].includes(item.size)) this.store.updateSelected({ size: item.size });
    this.store.colorSelected(colorOf(item.color) ?? INK.black);
  }
  fill(item) {
    const frame = this.frameOf(item);
    const region = Array.isArray(item.corners) ? this.areaBetween(item.corners.map(part => this.place(part, frame).point)) : this.areaAt(this.place(item.at, frame).point);
    if (!region) throw new Problem('선으로 둘러싸인 곳이 아닙니다.');
    const color = colorOf(item.color);
    if (color) this.store.update({ fillColor: color });
    if (!this.store.addFill(region)) throw new Problem('칠할 수 없는 곳입니다.');
    this.store.updateSelected({ label: plainName(item.name) });
  }
  areaAt(point) {
    for (const sides of [false, true]) { const region = findFillRegion(buildFillRegions(this.state, this.bounds, { sides }), point); if (region) return region; }
    return null;
  }
  /** The area with these corners: the drawn areas between them where strokes bound it, or else the plain polygon. */
  areaBetween(corners) {
    const outline = this.outlineOf(corners), size = Math.abs(signedArea(outline));
    if (outline.length < 3 || size < 1e-6) throw new Problem('칠할 곳의 모서리를 세 개 이상 적습니다.');
    const inside = buildFillRegions(this.state, this.bounds).filter(region => { const middle = fillLabelPosition(region); return middle && pointInRing(middle, outline, false); });
    const joined = inside.length ? joinRegions(inside) : null, share = joined ? joined.area / size : 0;
    const near = corner => joined.rings.some(ring => ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length], v = { x: b.x - a.x, y: b.y - a.y }, t = Math.max(0, Math.min(1, ((corner.x - a.x) * v.x + (corner.y - a.y) * v.y) / (v.x ** 2 + v.y ** 2 || 1)));
      return distance(corner, { x: a.x + t * v.x, y: a.y + t * v.y }) < 0.05;
    }));
    return joined && share > 0.7 && share < 1.4 && corners.every(near) ? joined : { rings: [outline] };
  }
  /** The corners joined up: along a curve that two neighbours both lie on, and straight otherwise. */
  outlineOf(corners) {
    const lines = this.state.lines.filter(line => line.extent), curves = [...this.state.sketches, ...this.state.curves].map(object => this.traces({ ids: [object.id] })).filter(traces => traces.length);
    const taken = new Set();
    return corners.flatMap((p, i) => {
      const q = corners[(i + 1) % corners.length], straight = lines.find(line => !taken.has(line) && [p, q].every(corner => { const d = directionOf(line.slope); return Math.abs((corner.x - line.anchor.x) * d.y - (corner.y - line.anchor.y) * d.x) < 0.02 && shortOf(line, corner) < 0.02; }));
      // Two corners alone enclose what lies between two strokes, so each side takes another one.
      if (straight) { if (corners.length === 2) taken.add(straight); return [p]; }
      for (const traces of curves) for (const trace of traces) {
        if (taken.has(trace)) continue;
        const [from, to] = [p, q].map(corner => trace.reduce((best, at, n) => distance(at, corner) < distance(trace[best], corner) ? n : best, 0));
        if (from === to || distance(trace[from], p) > 0.12 || distance(trace[to], q) > 0.12) continue;
        if (corners.length === 2) taken.add(trace);
        const count = Math.min(32, Math.abs(to - from));
        return [p, ...Array.from({ length: Math.max(0, count - 1) }, (_, n) => trace[Math.round(from + (to - from) * (n + 1) / count)])];
      }
      return [p];
    });
  }

  /** Draw everything, each shape once what it refers to is there; areas last, since every stroke bounds them. */
  draw(items) {
    const problems = [], label = item => plainName(item.name ?? item.text ?? item.id) || (Object.hasOwn(DRAWN, item.type) ? `이름 없는 ${DRAWN[item.type]}` : '도형');
    const turns = [items.filter(item => item.type !== 'fill'), items.filter(item => item.type === 'fill')];
    for (const turn of turns) {
      this.waiting = [...turn];
      for (let moved = true; moved && this.waiting.length;) {
        moved = false;
        for (const item of [...this.waiting]) {
          this.waiting = this.waiting.filter(other => other !== item);
          try {
            if (!Object.hasOwn(DRAWN, item.type)) throw new Problem(`${withJosa(quoted(plainName(item.type) || '?'), '은', '는')} 없는 종류입니다.`);
            this[item.type](item); moved = true;
          } catch (error) {
            if (error instanceof Later) { this.waiting.push(item); continue; }
            problems.push({ name: label(item), reason: error instanceof Problem ? error.message : '그릴 수 없습니다.' }); this.names(item).forEach(name => this.failed.add(name)); moved = true;
          }
        }
      }
      for (const item of this.waiting) problems.push({ name: label(item), reason: '도형들이 서로를 기준으로 삼고 있습니다.' });
    }
    return problems;
  }
}
/** The types a description may hold, each drawn by the method of its name. */
const DRAWN = Object.freeze({ line: '직선', curve: '곡선', point: '점', text: '글자', fill: '색칠' });

/** Other words for the same thing, as the guide has them. */
const TYPES = Object.freeze({ segment: 'line', ray: 'line', area: 'fill', region: 'fill', polygon: 'fill', label: 'text', dot: 'point' });
function asTaught(item) {
  const type = typeof item.type === 'string' ? item.type.trim().toLowerCase() : item.type, ends = item.type === 'line' && Array.isArray(item.points) && item.points.length === 2 && item.from === undefined;
  return { ...item, type: Object.hasOwn(TYPES, type) ? TYPES[type] : type, ...(item.name === undefined && item.label !== undefined ? { name: item.label } : {}), ...(ends ? { from: item.points[0], to: item.points[1] } : {}) };
}

function highestOf(curve) {
  const flip = p => ({ x: p.x, y: -p.y });
  return flip(sketchMinimum({ ...curve, start: flip(curve.start), end: flip(curve.end), anchor: flip(curve.anchor), tangent: flip(curve.tangent),
    through: curve.through?.map(point => ({ ...point, point: flip(point.point), tangent: flip(point.tangent) })) }));
}

/** The totals of a box as given, and as drawn: a size the sheet takes, in the same proportions while they are not extreme. */
function boxSizes(box) {
  const read = value => Number.isFinite(value) && value > 0 ? value : null, width = read(box?.[0] ?? box?.width) ?? 10, height = read(box?.[1] ?? box?.height) ?? 8;
  const scale = Math.max(width, height) > 60 || Math.max(width, height) < 4 ? 10 / Math.max(width, height) : 1, least = Math.max(width, height) * scale / 2.5;
  return { given: { width, height }, drawn: { width: Math.max(width * scale, least), height: Math.max(height * scale, least) } };
}

/** The document a description makes: { document, problems }. Throws ImportError when nothing can be drawn. */
export function buildDrawing(description) {
  const items = (Array.isArray(description.shapes) ? description.shapes : []).filter(isObject).slice(0, MAX_SHAPES).map(asTaught);
  if (!items.length) throw new ImportError('그릴 도형이 없습니다. 설명문을 AI에게 먼저 보내 주세요.');
  const axes = Array.isArray(description.axes) ? (description.axes.every(name => typeof name === 'string') ? [description.axes] : description.axes) : isObject(description.axes) ? [description.axes] : [];
  const asked = Math.max(axes.length, ...items.map(item => graphOf(item)));
  const mode = Object.hasOwn(LAYOUTS, description.layout) ? LAYOUTS[description.layout] : asked > 3 ? 'grid' : asked > 2 ? 'stacked3' : asked > 1 ? 'stacked' : 'first';
  const store = createStore(), box = boxSizes(description.box);
  store.configureWorkspace(mode, { boxSize: box.drawn });
  store.updateDiagram({ name: plainName(description.title) });
  const frames = framesFor(store.getState(), items, box.given), panels = ['upper', ...frames.slice(1).map(frame => frame.axisIds[0].slice(5, -2))];
  axes.slice(0, graphCount(mode)).forEach((names, index) => {
    const read = isObject(names) ? names : { x: names?.[0], y: names?.[1] }, given = Object.fromEntries(['x', 'y'].filter(axis => plainName(read[axis])).map(axis => [axis, plainName(read[axis])]));
    if (index === 0) store.update({ axisNames: given });
    else if (mode === 'face') { if (given.x) store.update({ faceAxisName: given.x }); }
    else if (mode === 'edgeworth') store.update({ boxAxisNames: given });
    else store.update({ panelAxisNames: { [panels[index]]: given } });
  });
  const problems = new Builder(store, frames).draw(items);
  if (!store.getState().objectOrder.length) throw Object.assign(new ImportError(`그리지 못했습니다. ${problems[0].name}: ${problems[0].reason}`), { problems });
  return { document: store.getDocument(), problems };
}

/** A pasted answer as a document: a description, or a whole file saved by the app. */
export function drawingFromText(text) {
  const value = readJson(text);
  if (Number.isInteger(value.schemaVersion)) {
    const { document, skipped } = parseDocument(JSON.stringify(value));
    return { document, problems: Array.from({ length: skipped }, () => ({ name: '도형', reason: '읽을 수 없습니다.' })) };
  }
  return buildDrawing(value);
}
/** The problems as text to send back to the assistant. */
export const problemReport = problems => `다음 도형이 그려지지 않았습니다. 고쳐서 JSON 전체를 다시 출력해 주세요.\n${problems.map(({ name, reason }) => `- ${name}: ${reason}`).join('\n')}`;
