// The JSON dialog: which drawing goes out, then its text to copy or save. The text is the one a saved
// file has (src/export.js).
import { exportJson } from './export.js';
import { drawingPicture } from './drawing-picture.js';
import { UNTITLED } from './documents.js';
import { DEFAULT_DIAGRAM_NAME } from './state.js';

/** What the text holds, in one line: every listed shape, and the relations that hold. */
export function jsonSummary(text) {
  const [{ objectOrder, links = [] }] = JSON.parse(text).diagrams, kept = links.filter(link => link.status === 'holds').length;
  return `도형 ${objectOrder.length}개${kept ? `, 맞춘 관계 ${kept}개` : ''}`;
}

export function mountJsonDialog(root, store) {
  const find = id => root.querySelector(`#${id}`), dialog = find('json-dialog'), output = find('json-output'), copy = find('copy-json');
  find('export-json').addEventListener('click', () => {
    const [{ name }] = store.getState().diagrams;
    output.value = exportJson(store.getState());
    find('json-name').textContent = !name || name === DEFAULT_DIAGRAM_NAME ? UNTITLED : name;
    find('json-summary').textContent = jsonSummary(output.value);
    let picture = null;
    try { picture = drawingPicture(store.getDocument()); } catch { /* The text goes out without its picture. */ }
    find('json-picture').replaceChildren(...[picture].filter(Boolean));
    dialog.showModal();
    output.scrollTop = 0;
    copy.focus();
  });
  find('close-json').addEventListener('click', () => dialog.close());
  find('save-json').addEventListener('click', () => document.dispatchEvent(new CustomEvent('file-command', { detail: 'download' })));
  copy.addEventListener('click', async () => {
    const label = copy.querySelector('span');
    try {
      await navigator.clipboard.writeText(output.value);
      label.textContent = '복사됨';
    } catch {
      output.focus();
      output.select();
      label.textContent = 'Ctrl+C';
    }
    setTimeout(() => { label.textContent = '복사'; }, 1500);
  });
}
