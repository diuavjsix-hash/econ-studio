// 수평합 and 수직합: two tools in the toolbar. With strokes selected they add them at once; otherwise the
// canvas takes two presses (store.pickOperand). A selected sum keeps its own settings in the side panel.
import { sumError, sumSources } from '../graph/sum.js';
import { SUM_LABELS } from '../tool-modes.js';
import { listed, withJosa } from '../josa.js';

/** What a sum was made of, in one line. */
export const sumDescription = sources => `${withJosa(listed(sources.map(source => source?.name ?? '지운 선')), '을', '를')} 더한 선`;

export function mountSumTool(root, store) {
  const tools = Object.keys(SUM_LABELS).map(direction => [direction, root.querySelector(`#${direction}-sum-tool`)]);
  const settings = root.querySelector('#sum-selected-settings'), nonnegative = root.querySelector('#sum-selected-nonnegative');
  const start = direction => {
    const id = store.startSum(direction);
    // Like a drawn line, a new sum asks for its name on the sheet.
    if (id) root.querySelector('.diagram-card.is-active .graph-svg')?.dispatchEvent(new CustomEvent('canvas-name', { detail: { id } }));
  };
  for (const [direction, tool] of tools) tool.addEventListener('click', () => start(direction));
  const onCommand = event => start(event.detail);
  document.addEventListener('sum-command', onCommand);
  nonnegative.addEventListener('change', () => store.updateSelected({ nonnegative: nonnegative.checked }));
  const unsubscribe = store.subscribe(state => {
    for (const [direction, tool] of tools) tool.setAttribute('aria-pressed', String(state.sumPanel && state.sumDirection === direction));
    const sum = state.sums.find(item => item.id === state.selectedId);
    settings.hidden = !sum;
    if (!sum) return;
    const operands = sumSources(sum, state);
    nonnegative.checked = sum.nonnegative;
    root.querySelector('#sum-selected-description').textContent = sumDescription(operands);
    root.querySelector('#sum-selected-status').textContent = sumError(operands, sum.direction) ?? '';
  });
  return () => { unsubscribe(); document.removeEventListener('sum-command', onCommand); };
}
