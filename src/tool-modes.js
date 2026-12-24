// One inventory for the mutually exclusive tool modes. The store keeps the boolean
// flags for readers, but every write goes through these entries so a new tool is
// registered once instead of being added to each exclusion branch.
/** The two ways to add strokes, by the direction whose values are added. */
export const SUM_LABELS = Object.freeze({ horizontal: '수평합', vertical: '수직합' });
const keepNone = () => false;
const keepSingle = selected => selected.length <= 1;

export const TOOL_MODES = Object.freeze({
  hand: { flag: 'handSelected', kind: 'selection' },
  line: {
    flag: 'lineSelected', kind: 'creation', drawingPointer: true, keepSelection: keepNone,
    context: () => ({ title: '직선' }),
  },
  point: {
    flag: 'mouseSelected', kind: 'creation', drawingPointer: true,
    keepSelection: selected => selected.length === 1 && ['point', 'fill', 'group'].includes(selected[0].type),
    context: () => ({ title: '점' }),
  },
  sketch: {
    flag: 'sketchSelected', kind: 'creation', drawingPointer: true, keepSelection: keepNone,
    context: () => ({ title: '곡선' }),
  },
  text: {
    flag: 'textSelected', kind: 'creation', keepSelection: keepNone,
    context: () => ({ title: '글자' }),
  },
  fill: {
    flag: 'fillSelected', kind: 'creation', keepSelection: keepNone,
    enter: state => { state.fillAutoColor = true; },
    context: () => ({ title: '칠하기' }),
  },
  duplicate: {
    flag: 'duplicatePanel', kind: 'operation', keepSelection: keepSingle,
    context: () => ({ title: '기울기 2배 복제' }),
  },
  sum: {
    flag: 'sumPanel', kind: 'operation', keepSelection: keepSingle,
    context: state => ({ title: SUM_LABELS[state.sumDirection] }),
  },
});
for (const spec of Object.values(TOOL_MODES)) Object.freeze(spec);

export const TOOL_MODE_FLAGS = Object.freeze(Object.values(TOOL_MODES).map(spec => spec.flag));
// When a patch names several modes, the later entry wins; hand stays last as the reset.
const REQUEST_ORDER = Object.freeze(['fill', 'text', 'point', 'line', 'duplicate', 'sketch', 'sum', 'hand']);

/** The active mode of a store snapshot, or null for an inactive diagram view. */
export function toolModeOf(state) {
  for (const [mode, spec] of Object.entries(TOOL_MODES)) if (mode !== 'hand' && state?.[spec.flag]) return mode;
  return state?.handSelected ? 'hand' : null;
}

/** Flags for one mode; `null` clears every mode, as in an inactive diagram. */
export function toolModeFlags(mode) {
  if (mode !== null && !Object.hasOwn(TOOL_MODES, mode)) throw new TypeError(`Unknown tool mode: ${mode}`);
  return Object.fromEntries(Object.entries(TOOL_MODES).map(([name, spec]) => [spec.flag, name === mode]));
}

/** Translate the boolean flags of a store patch into one requested mode. */
export function requestedToolMode(patch, current) {
  let requested = null;
  for (const mode of REQUEST_ORDER) if (patch[TOOL_MODES[mode].flag] === true) requested = mode;
  if (requested) return requested;
  return current && patch[TOOL_MODES[current].flag] === false ? 'hand' : null;
}

export const usesDrawingPointer = state => Boolean(TOOL_MODES[toolModeOf(state)]?.drawingPointer);
/** Operations take shapes from the canvas: a press on one hands it over (store.pickOperand). */
export const isOperationMode = state => TOOL_MODES[toolModeOf(state)]?.kind === 'operation';
