// The right-click menu of the canvas. A row runs the same command as its key in shortcuts.js and
// shows that key, so the menu also teaches the keys. Drawing and operation tools have no menu:
// there a right click does nothing (see canvas.js, which reports a `canvas-menu` event).
import { objectsOf, selectedIdsOf, colorTargets } from './objects.js';
import { DUPLICATABLE, slopeCopyError } from './duplicate.js';
import { sourceError } from './graph/sum.js';
import { SUM_LABELS } from './tool-modes.js';
import { commandKey, runCommand } from './shortcuts.js';
import { menuItems, swatches } from './ui/controls.js';
import { STROKE_PALETTE } from './models/palette.js';

/**
 * The rows for a right click on a shape (the selection, which the click has just made) or on the
 * empty canvas: { command, label, keys, disabled, danger }, 'separator', or { colors: true }. Pure.
 */
export function contextMenuItems(state, { canPaste = false, onShape = false } = {}) {
  const row = (command, label, enabled = true, extra = {}) => ({ command, label, keys: commandKey(command), disabled: !enabled, ...extra });
  const objects = objectsOf(state);
  if (!onShape) return [row('paste', '붙여넣기', canPaste), row('selectAll', '모두 선택', objects.length > 0)];
  const ids = selectedIdsOf(state), selected = objects.filter(object => ids.includes(object.id));
  const copyable = selected.some(object => DUPLICATABLE.includes(object.type));
  const rows = [row('duplicate', '복제', copyable), row('copy', '복사', copyable), row('cut', '잘라내기', copyable), row('paste', '붙여넣기', canPaste)];
  const summable = direction => selected.filter(object => !sourceError(object, direction)).length > 1;
  const making = [...(selected.length === 1 && !slopeCopyError(selected[0]) ? [row('slopeCopy', '기울기 2배 복제')] : []),
    ...['horizontal', 'vertical'].filter(summable).map(direction => row(`${direction}Sum`, SUM_LABELS[direction]))];
  if (making.length) rows.push('separator', ...making);
  const grouping = [...(ids.length > 1 ? [row('group', '묶기')] : []), ...(selected.some(object => object.type === 'group') ? [row('ungroup', '묶기 해제')] : [])];
  if (grouping.length) rows.push('separator', ...grouping);
  // A painted region keeps its own color settings, as in the panel.
  if (colorTargets(state).some(object => object.type !== 'fill')) rows.push('separator', { colors: true });
  rows.push('separator', row('delete', '삭제', true, { danger: true }));
  return rows;
}

const markup = rows => menuItems(rows.map(row => row.colors
  ? { swatches: swatches({ label: '색', colors: STROKE_PALETTE, data: { 'menu-color': true } }) } : row));

/** Places the menu at a screen point, inside the window. */
function place(menu, x, y) {
  const { width, height } = menu.getBoundingClientRect(), margin = 4;
  menu.style.left = `${Math.max(margin, Math.min(x, innerWidth - width - margin))}px`;
  menu.style.top = `${y + height > innerHeight - margin ? Math.max(margin, y - height) : y}px`;
}

export function mountContextMenu(root, store) {
  const menu = root.querySelector('#context-menu');
  let opener = null;
  const isOpen = () => menu.matches(':popover-open');
  const items = () => [...menu.querySelectorAll('.menu-item:enabled')];
  const close = ({ refocus = false } = {}) => {
    if (isOpen()) menu.hidePopover();
    if (refocus && opener?.isConnected) opener.focus({ preventScroll: true });
  };
  root.addEventListener('canvas-menu', event => {
    const { x, y, onShape } = event.detail;
    opener = event.target;
    menu.innerHTML = markup(contextMenuItems(store.getState(), { canPaste: store.canPaste, onShape }));
    if (!isOpen()) menu.showPopover();
    place(menu, x, y);
    // The first row takes focus so arrows and Enter work at once; a mouse opening shows no ring.
    items()[0]?.focus({ preventScroll: true });
  });
  menu.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    close({ refocus: true });
    if (button.dataset.command) runCommand(button.dataset.command, store);
    else if (button.dataset.color) store.colorSelected(button.dataset.color);
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close({ refocus: true }); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const list = items(), index = list.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    list[index < 0 && event.key === 'ArrowUp' ? list.length - 1 : next]?.focus();
  });
  // Any change to the drawing or the tool (a key, an undo) makes the rows stale.
  const unsubscribe = store.subscribe(() => close());
  // A press anywhere else closes it, as does leaving the window. (A manual popover: the browser's own
  // light dismiss could close a menu opened on mouse-down at the following mouse-up.)
  const outside = event => { if (isOpen() && !menu.contains(event.target)) close(); };
  const dismiss = () => close();
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('resize', dismiss);
  window.addEventListener('blur', dismiss);
  return () => { unsubscribe(); document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', dismiss); window.removeEventListener('blur', dismiss); };
}
