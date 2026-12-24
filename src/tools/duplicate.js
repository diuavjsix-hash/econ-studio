// 기울기 2배: a tool in the toolbar that copies a line with twice its slope, and the same copy (or half
// the slope) from the settings of a selected line. The copying itself is the store's duplicateSelected.
import { slopeCopyError } from '../duplicate.js';

export function mountDuplicateTool(root, store) {
  const tool = root.querySelector('#slope-copy-tool'), copies = root.querySelector('#slope-copies');
  tool.addEventListener('click', () => store.startSlopeCopy());
  for (const button of copies.querySelectorAll('[data-copy-factor]')) button.addEventListener('click', () => store.duplicateSelected({ slopeFactor: Number(button.dataset.copyFactor), includeChildren: false }));
  return store.subscribe(state => {
    tool.setAttribute('aria-pressed', String(state.duplicatePanel));
    copies.hidden = Boolean(slopeCopyError(state.lines.find(line => line.id === state.selectedId)));
  });
}
