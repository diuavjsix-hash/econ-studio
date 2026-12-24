import { faceToFace, panelAt } from './viewport.js';

/** The dotted lines from a point to the axes of the graph it is in: [to the vertical axis, to the horizontal one]. */
export function guideSegments({ anchor }, state) {
  const origin = panelAt(anchor, state)?.origin ?? { x: 0, y: 0 };
  return [[anchor, { x: origin.x, y: anchor.y }], [anchor, { x: anchor.x, y: origin.y }]].filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) > 1e-9);
}
/**
 * The names a point's places on the axes start with: P and Q give p* and q*. One already on the
 * sheet gets a prime, and an axis called by a word leaves the place unnamed.
 */
export function defaultGuideNames(state, id = null) {
  const panel = panelAt(state.points?.find(point => point.id === id)?.anchor ?? { x: 0, y: 0 }, state);
  const axes = !panel || panel.key === 'upper' ? state.axisNames : state.panelAxisNames?.[panel.key] ?? {};
  const taken = axis => new Set((state.points ?? []).filter(point => point.id !== id && point.guides).map(point => point.guideNames?.[axis]));
  return Object.fromEntries(['x', 'y'].map(axis => {
    if (!/^[a-z]$/i.test(axes[axis] ?? '')) return [axis, ''];
    const used = taken(axis);
    let name = `${axes[axis].toLowerCase()}*`;
    while (used.has(name)) name += '′';
    return [axis, name];
  }));
}

/**
 * Display rounding only; full precision stays in the stored anchor. On a face-to-face
 * sheet the facing graph (internal x < 0) reads its own x as positive; on a panel sheet
 * (상하 2단·3단, 2×2) each graph reads its coordinates from its own origin.
 * `sheet` carries the panel sizes ({ lowerHeight, leftWidth }) of the graph being labelled.
 */
export function pointCoordinatesLabel(anchor, quadrantMode, sheet = {}) {
  const format = (value) => String(Number(value.toFixed(2)));
  const origin = panelAt(anchor, { ...sheet, quadrantMode })?.origin ?? { x: 0, y: 0 };
  const x = faceToFace(quadrantMode) ? Math.abs(anchor.x) : anchor.x - origin.x;
  return `(${format(x)}, ${format(anchor.y - origin.y)})`;
}
