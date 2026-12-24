// Every app-wide keyboard command in one table: what the key is, when it applies and what it runs.
// Keys that belong to one canvas gesture stay with the canvas (Space to pan, Enter/Backspace while
// drawing, arrows on a focused shape, Alt/Shift during a drag), and Esc stays with the selection tool.
import { selectedIdsOf } from './objects.js';

/** Focus where keys type text or pick an option: commands leave these alone. */
const EDITABLE = 'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="color"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

const hasSelection = ({ state }) => selectedIdsOf(state).length > 0;

/**
 * `letter` matches the typed letter, or the key's position when the layout types something else
 * (Korean input), so V is V in either. `keys` is the label shown in titles, hints and the guide.
 */
export const SHORTCUTS = Object.freeze([
  { command: 'undo', keys: 'Ctrl+Z', ctrl: true, letter: 'Z', repeat: true },
  { command: 'redo', keys: 'Ctrl+Shift+Z', ctrl: true, shift: true, letter: 'Z', repeat: true },
  { command: 'redo', keys: 'Ctrl+Y', ctrl: true, letter: 'Y', repeat: true },
  // The browser's own Ctrl+S and Ctrl+O would save or replace the page, so these work in text fields too.
  { command: 'open', keys: 'Ctrl+O', ctrl: true, letter: 'O', anywhere: true },
  { command: 'save', keys: 'Ctrl+S', ctrl: true, letter: 'S', anywhere: true },
  { command: 'selectAll', keys: 'Ctrl+A', ctrl: true, letter: 'A' },
  { command: 'copy', keys: 'Ctrl+C', ctrl: true, letter: 'C', when: context => hasSelection(context) && !context.textSelected },
  { command: 'cut', keys: 'Ctrl+X', ctrl: true, letter: 'X', when: context => hasSelection(context) && !context.textSelected },
  { command: 'paste', keys: 'Ctrl+V', ctrl: true, letter: 'V', when: context => context.canPaste },
  { command: 'duplicate', keys: 'Ctrl+D', ctrl: true, letter: 'D', when: hasSelection },
  { command: 'group', keys: 'Ctrl+G', ctrl: true, letter: 'G' },
  { command: 'ungroup', keys: 'Ctrl+Shift+G', ctrl: true, shift: true, letter: 'G' },
  { command: 'delete', keys: 'Delete', key: ['Delete', 'Backspace'], when: context => context.state.handSelected && hasSelection(context) },
  // The paper, not the whole app with its panels, grows with the keys every page editor uses.
  { command: 'zoomIn', keys: 'Ctrl++', ctrl: true, key: ['+', '='], anyShift: true, anywhere: true, repeat: true },
  { command: 'zoomOut', keys: 'Ctrl+-', ctrl: true, key: ['-', '_'], anyShift: true, anywhere: true, repeat: true },
  { command: 'zoomFit', keys: 'Ctrl+0', ctrl: true, key: ['0'], anywhere: true },
  { command: 'tool', tool: 'hand', keys: 'V', letter: 'V' },
  { command: 'tool', tool: 'line', keys: 'L', letter: 'L' },
  { command: 'tool', tool: 'sketch', keys: 'C', letter: 'C' },
  { command: 'tool', tool: 'point', keys: 'P', letter: 'P' },
  { command: 'tool', tool: 'text', keys: 'T', letter: 'T' },
  { command: 'tool', tool: 'fill', keys: 'F', letter: 'F' },
].map(entry => Object.freeze(entry)));

/** The key that switches to a tool mode, e.g. toolKey('line') === 'L'. */
export const toolKey = mode => SHORTCUTS.find(entry => entry.tool === mode)?.keys ?? null;
/** The label of a command's first key, e.g. commandKey('duplicate') === 'Ctrl+D'. */
export const commandKey = command => SHORTCUTS.find(entry => entry.command === command)?.keys ?? null;

function matches(entry, event) {
  if (Boolean(event.ctrlKey || event.metaKey) !== Boolean(entry.ctrl) || (!entry.anyShift && Boolean(event.shiftKey) !== Boolean(entry.shift)) || event.altKey) return false;
  if (entry.key) return entry.key.includes(event.key);
  const typed = event.key ?? '';
  return /^[a-z]$/i.test(typed) ? typed.toLowerCase() === entry.letter.toLowerCase() : event.code === `Key${entry.letter}`;
}

/**
 * The shortcut a keydown runs, or null to leave the key to the browser or the focused control.
 * context: { state, canPaste, dialogOpen, busy (a canvas drag or pan), textSelected }. Pure.
 */
export function shortcutFor(event, context) {
  if (event.defaultPrevented || event.isComposing || context.dialogOpen || context.busy) return null;
  const entry = SHORTCUTS.find(candidate => matches(candidate, event));
  if (!entry || (!entry.anywhere && event.target?.closest?.(EDITABLE)) || (event.repeat && !entry.repeat) || (entry.when && !entry.when(context))) return null;
  return entry;
}

// File commands act on the app around the drawing, so src/documents.js runs them.
const fileCommand = command => () => document.dispatchEvent(new CustomEvent('file-command', { detail: command }));
// A new sum asks for its name on the sheet, so src/tools/sum.js runs these.
const sumCommand = direction => () => document.dispatchEvent(new CustomEvent('sum-command', { detail: direction }));
// The size of the paper needs its place on screen, so src/view-controls.js runs these.
const viewCommand = command => () => document.dispatchEvent(new CustomEvent('view-command', { detail: command }));
const RUN = {
  zoomIn: viewCommand('zoomIn'),
  zoomOut: viewCommand('zoomOut'),
  zoomFit: viewCommand('zoomFit'),
  open: fileCommand('open'),
  save: fileCommand('save'),
  undo: store => store.undo(),
  redo: store => store.redo(),
  selectAll: store => store.selectAll(),
  copy: store => store.copySelection(),
  cut: store => store.cutSelection(),
  paste: store => store.paste(),
  duplicate: store => store.duplicateSelection(),
  slopeCopy: store => store.startSlopeCopy(),
  horizontalSum: sumCommand('horizontal'),
  verticalSum: sumCommand('vertical'),
  group: store => store.groupSelected(),
  ungroup: store => store.ungroupSelected(),
  delete: store => store.removeSelected(),
  tool: (store, entry) => store.setToolMode(entry.tool),
};

export function runShortcut(entry, store) { return RUN[entry.command](store, entry); }
/** Runs a command by name, as a menu row does: runCommand('duplicate', store). */
export function runCommand(command, store) { return RUN[command](store); }

const textSelected = () => {
  const selection = document.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim());
};

/** One keydown listener for the whole app. */
export function mountShortcuts(root, store) {
  const onKey = event => {
    const entry = shortcutFor(event, {
      state: store.getState(), canPaste: store.canPaste, dialogOpen: Boolean(root.querySelector('dialog[open]')),
      busy: Boolean(root.querySelector('.graph-svg.is-dragging, .graph-svg.is-panning')), textSelected: textSelected(),
    });
    if (!entry) return;
    event.preventDefault();
    runShortcut(entry, store);
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
