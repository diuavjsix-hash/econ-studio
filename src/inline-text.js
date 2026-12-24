// Letters on the sheet are typed where they stand: axis names, the names of shapes and of the places
// they mark on the axes, and notes. The canvas reports what to edit (`canvas-edit-text`), and a text
// field opens over it in the same letters.
import { autoNameOf } from './graph/names.js';
import { objectsOf } from './objects.js';

/** A store patch that sets one axis name, from its path: 'axisNames.x', 'panelAxisNames.lower.y', 'faceAxisName'. */
export function axisNamePatch(path, value) {
  return path.split('.').reduceRight((inner, key) => ({ [key]: inner }), value);
}

export function mountInlineText(root, store) {
  const field = document.createElement('input');
  Object.assign(field, { type: 'text', maxLength: 80, className: 'inline-text', hidden: true, autocomplete: 'off', spellcheck: false });
  root.querySelector('.workspace').append(field);
  let edit = null, typed = false;
  /**
   * The letters in the field stand on the letters they replace, whichever side they grow to. The name
   * of a shape looks for a free place as it grows (`at`).
   */
  function place() {
    const { x, y, align } = { ...edit, ...edit.at?.() }, width = field.offsetWidth, inset = parseFloat(getComputedStyle(field).paddingLeft) + field.clientLeft;
    const room = field.parentElement.getBoundingClientRect(), left = align === 'end' ? x - width + inset : align === 'middle' ? x - width / 2 : x - inset;
    field.style.left = `${Math.max(4, Math.min(left, room.width - width - 4))}px`;
    field.style.top = `${Math.max(4, Math.min(y - field.offsetHeight / 2, room.height - field.offsetHeight - 4))}px`;
  }
  const write = value => {
    if (edit.create) return; // A note is made once, from the finished words.
    if (edit.axis) { store.update(axisNamePatch(edit.axis, value)); return; }
    if (store.getState().selectedId !== (edit.objectId ?? edit.guide.id)) return;
    store.updateSelected(edit.guide ? { guideNames: { [edit.guide.axis]: value } } : { name: value });
  };
  function close() {
    if (!edit) return;
    const finished = edit, value = field.value.trim();
    if (finished.create) { if (value) store.addText(finished.anchor, value); else store.setToolMode('hand'); }
    else if (finished.objectId && !value && typed) {
      // Without letters a shape goes back to its automatic, unseen name; a note is gone.
      const object = objectsOf(store.getState()).find(item => item.id === finished.objectId);
      if (object?.type === 'text') { if (store.getState().selectedId === object.id) store.removeSelected(); } else if (object) write(autoNameOf(object));
    }
    edit = null; field.hidden = true;
    finished.done?.();
  }
  root.addEventListener('canvas-edit-text', ({ detail }) => {
    close();
    edit = { ...detail, original: detail.value }; typed = false;
    field.hidden = false;
    field.value = detail.shown ?? detail.value;
    field.placeholder = detail.label;
    field.setAttribute('aria-label', detail.label);
    field.dataset.kind = detail.kind ?? 'name'; field.dataset.size = detail.size ?? 'normal';
    field.style.setProperty('--scale', detail.scale ?? 1);
    field.style.color = detail.color ?? '';
    place();
    // Focus starts the history step that src/history.js keeps for text fields.
    field.focus({ preventScroll: true }); field.select();
  });
  field.addEventListener('input', () => { if (edit) { typed = true; write(field.value); place(); } });
  field.addEventListener('blur', close);
  field.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing) return;
    // In the empty name field of a shape just drawn, Delete and the Ctrl keys still mean the shape.
    if (edit?.fresh && !typed && (event.key === 'Delete' || event.ctrlKey || event.metaKey) && !['Control', 'Meta'].includes(event.key) && !(event.key.toLowerCase() === 'v')) {
      const { key, code, ctrlKey, metaKey, shiftKey } = event;
      event.preventDefault(); field.blur();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey, metaKey, shiftKey, bubbles: true, cancelable: true }));
      return;
    }
    if (event.key === 'Escape' && edit) { typed = false; if (edit.create) field.value = ''; else { write(edit.original); field.value = edit.shown ?? edit.original; } }
    if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); field.blur(); }
  });
}
