// Editing handles share five roles. The role, not the shape type, decides how a handle looks and
// which cursor it shows, so a handle tells what a drag does before it is tried:
//   move  filled circle   the whole shape                 move cursor
//   turn  open circle     a direction (slope, tangent)    turning cursor
//   point open square     one point of the shape          crosshair, as when placing a point
//   end   open circle     an end of a segment             crosshair
//   size  open diamond    a length, size or bend          a two-way arrow along the drag
// Its name and drag ("기울기 · 끌어서 돌리기") go to the hint bar through data-hint.
import { SVG_RENDERER } from './svg-renderer.js';

export const HANDLE_ROLES = Object.freeze({
  move: Object.freeze({ shape: 'circle', size: 5 }),
  turn: Object.freeze({ shape: 'circle', size: 7 }),
  point: Object.freeze({ shape: 'square', size: 5.5 }),
  end: Object.freeze({ shape: 'circle', size: 6.5 }),
  size: Object.freeze({ shape: 'diamond', size: 5.5 }),
});

/** The two-way arrow cursor nearest to a screen direction (y down); null without a direction. */
export function resizeCursor(direction) {
  if (!direction || !Number.isFinite(direction.x) || !Number.isFinite(direction.y) || Math.hypot(direction.x, direction.y) < 1e-9) return null;
  const angle = ((Math.atan2(-direction.y, direction.x) * 180 / Math.PI) % 180 + 180) % 180;
  return angle < 22.5 || angle >= 157.5 ? 'ew-resize' : angle < 67.5 ? 'nesw-resize' : angle < 112.5 ? 'ns-resize' : 'nwse-resize';
}

/** "이름 · 끌어서 …": the hint bar's text for a handle. */
export const handleHint = (name, drag) => `${name} · ${drag}`;

/**
 * One handle at screen point p. `direction` (screen vector) aims a size handle's cursor; `label`
 * makes it a keyboard stop. `className` keeps a handle's own hook (e.g. sketch-handle). `paperZoom` keeps
 * its size on screen when the paper is enlarged.
 */
export function handleNode({ id, action, role, p, name, drag, label = null, direction = null, className = '', large = false, paperZoom = 1 }) {
  const spec = HANDLE_ROLES[role];
  if (!spec) throw new TypeError(`Unknown handle role: ${role}`);
  const size = (spec.size + (large ? 1 : 0)) / paperZoom, cursor = role === 'size' ? resizeCursor(direction) ?? 'grab' : null;
  const attributes = { class: `handle handle-${role}${className ? ` ${className}` : ''}`, 'data-id': id, 'data-action': action, 'data-role': role,
    'data-hint': handleHint(name, drag), ...(cursor ? { style: `cursor:${cursor}` } : {}),
    ...(label ? { tabindex: 0, role: 'button', 'aria-label': label } : {}) };
  if (spec.shape === 'circle') return SVG_RENDERER.element('circle', { cx: p.x, cy: p.y, r: size, ...attributes });
  const square = { x: p.x - size, y: p.y - size, width: size * 2, height: size * 2, rx: 1.5 / paperZoom, ...attributes };
  return SVG_RENDERER.element('rect', spec.shape === 'diamond' ? { ...square, transform: `rotate(45 ${p.x} ${p.y})` } : square);
}

/** Widens a rendered handle to a ring around a placed point at the same spot. `size` is its new half width. */
export function widenHandle(node, size) {
  const { x, y } = handleCenter(node);
  node.classList.add('is-around');
  for (const [name, value] of Object.entries(node.tagName === 'circle' ? { cx: x, cy: y, r: size } : { x: x - size, y: y - size, width: size * 2, height: size * 2 })) node.setAttribute(name, value);
}

/** The screen center of a rendered handle, whatever its shape. */
export function handleCenter(node) {
  if (node.tagName === 'circle') return { x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')) };
  return { x: Number(node.getAttribute('x')) + Number(node.getAttribute('width')) / 2, y: Number(node.getAttribute('y')) + Number(node.getAttribute('height')) / 2 };
}
