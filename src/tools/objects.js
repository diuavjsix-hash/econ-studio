import { canReparent, closureOf, OBJECT_LABELS, objectsOf, selectedIdsOf } from '../objects.js';
import { viewOnto } from '../graph/opening-view.js';
import { icon, objectGlyph } from '../ui/icons.js';
import { shownName, autoNameOf } from '../graph/names.js';
import { isOperationMode } from '../tool-modes.js';

export function mountObjectList(root, store) {
  const list = root.querySelector('#object-list');
  const rootDrop = root.querySelector('#object-root-drop');
  const settings = root.querySelector('#object-settings');
  const nameInput = root.querySelector('#object-name');
  const parentInput = root.querySelector('#object-parent');
  let signature = '', parentSignature = '', draggedId = null, shownId = null;
  let currentObjects = [];
  const label = (object) => object.name || OBJECT_LABELS[object.type];
  const clearDrop = () => {
    for (const node of root.querySelectorAll('.drop-target')) node.classList.remove('drop-target');
  };
  root.querySelector('#add-group').addEventListener('click', () => {
    store.addGroup();
    nameInput.focus();
    nameInput.select();
  });
  // The field shows the name on the sheet, so an automatic one reads as empty; emptying it brings the automatic one back.
  const nameLabel = root.querySelector('label[for="object-name"] .field-label');
  nameInput.addEventListener('input', () => {
    const object = currentObjects.find(item => item.id === store.getState().selectedId);
    if (object && (nameInput.value || object.type !== 'text')) store.updateSelected({ name: nameInput.value || autoNameOf(object) });
  });
  parentInput.addEventListener('change', () => store.moveObject(store.getState().selectedId, parentInput.value || null));
  root.querySelector('#delete-object').addEventListener('click', () => store.removeSelected());
  function choose(id, { toggle = false } = {}) {
    store.selectObject(id, { toggle });
    // A shape outside the page comes into sight when it is chosen here.
    const state = store.getState();
    if (selectedIdsOf(state).includes(id)) store.setView(viewOnto(state, [...closureOf(state, [id])]));
  }
  /** While an operation waits for a shape, a row hands its shape over as a press on the sheet does. */
  function handOver(id) {
    const { sumPanel } = store.getState(), made = store.pickOperand(id);
    if (made && sumPanel) root.querySelector('.diagram-card.is-active .graph-svg')?.dispatchEvent(new CustomEvent('canvas-name', { detail: { id: made } }));
  }
  list.addEventListener('click', (event) => {
    const row = event.target.closest('[data-object-id]');
    if (!row) return;
    if (event.target.closest('[data-action="fold"]')) store.toggleCollapsed(row.dataset.objectId);
    else if (isOperationMode(store.getState())) handOver(row.dataset.objectId);
    else choose(row.dataset.objectId, { toggle: event.ctrlKey || event.metaKey });
  });
  // The arrows go through the rows, choosing each as they reach it.
  list.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    const items = [...list.querySelectorAll('.object-item')], current = items.indexOf(event.target.closest('.object-row')?.querySelector('.object-item'));
    const next = items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : current + (event.key === 'ArrowDown' ? 1 : -1)];
    event.preventDefault();
    if (!next) return;
    next.focus();
    if (!isOperationMode(store.getState())) choose(next.closest('[data-object-id]').dataset.objectId);
  });
  list.addEventListener('dragstart', (event) => {
    const row = event.target.closest('[data-object-id]');
    if (!row || !event.dataTransfer) return;
    draggedId = row.dataset.objectId;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedId);
    rootDrop.hidden = false;
    row.classList.add('is-tree-dragging');
  });
  const finishDrag = () => {
    draggedId = null;
    clearDrop();
    rootDrop.hidden = true;
    for (const row of list.querySelectorAll('.is-tree-dragging')) row.classList.remove('is-tree-dragging');
  };
  list.addEventListener('dragend', finishDrag);
  for (const area of [list, rootDrop]) {
    area.addEventListener('dragover', (event) => {
      const row = event.target.closest('[data-object-id]');
      const parentId = row?.dataset.objectId ?? null;
      clearDrop();
      if (!draggedId || !canReparent(currentObjects, draggedId, parentId)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      (row || rootDrop).classList.add('drop-target');
    });
    area.addEventListener('drop', (event) => {
      if (!draggedId) return;
      event.preventDefault();
      const row = event.target.closest('[data-object-id]');
      store.moveObject(draggedId, row?.dataset.objectId ?? null);
      finishDrag();
    });
  }

  return store.subscribe((state) => {
    const objects = objectsOf(state);
    currentObjects = objects;
    const selected = objects.find((object) => object.id === state.selectedId);
    const nextSignature = JSON.stringify(objects.map(({ id, type, name, color, parentId, collapsed }) => ({ id, type, name, color, parentId, collapsed })));
    if (signature !== nextSignature) {
      const focusRow = list.contains(document.activeElement) ? document.activeElement.closest('[data-object-id]') : null;
      const focusIndex = [...list.querySelectorAll('[data-object-id]')].indexOf(focusRow);
      const focusId = focusRow?.dataset.objectId;
      const focusAction = document.activeElement?.dataset.action;
      const children = new Map();
      for (const object of objects) {
        const parent = object.parentId ?? null;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(object);
      }
      function branch(object) {
        const wrapper = document.createElement('div');
        wrapper.className = 'object-branch';
        wrapper.setAttribute('role', 'treeitem');
        const descendants = children.get(object.id) ?? [];
        if (descendants.length || object.type === 'group') wrapper.setAttribute('aria-expanded', String(!object.collapsed));
        const row = document.createElement('div');
        row.className = 'object-row';
        row.dataset.objectId = object.id;
        row.draggable = true;
        const fold = document.createElement('button');
        fold.className = 'tree-fold';
        fold.dataset.action = 'fold';
        fold.type = 'button';
        fold.innerHTML = icon('chevron');
        fold.classList.toggle('is-collapsed', Boolean(object.collapsed));
        fold.setAttribute('aria-label', `${label(object)} ${object.collapsed ? '펼치기' : '접기'}`);
        fold.disabled = !descendants.length && object.type !== 'group';
        if (fold.disabled) fold.classList.add('empty-fold');
        const item = document.createElement('button');
        item.className = 'object-item';
        item.dataset.action = 'select';
        item.setAttribute('aria-label', label(object));
        const swatch = document.createElement('span');
        swatch.className = `object-symbol ${object.type}`;
        swatch.style.setProperty('--object-color', object.color);
        swatch.innerHTML = objectGlyph(object.type === 'group' || descendants.length ? 'group' : object.type);
        const name = document.createElement('span');
        name.className = 'object-label';
        name.textContent = label(object);
        const grip = document.createElement('span');
        grip.className = 'tree-grip';
        grip.innerHTML = icon('grip');
        grip.setAttribute('aria-hidden', 'true');
        item.append(swatch, name, grip);
        row.append(fold, item);
        wrapper.append(row);
        if (descendants.length && !object.collapsed) {
          const nested = document.createElement('div');
          nested.className = 'object-children';
          nested.setAttribute('role', 'group');
          nested.append(...descendants.map(branch));
          wrapper.append(nested);
        }
        return wrapper;
      }
      list.replaceChildren(...(children.get(null) ?? []).map(branch));
      signature = nextSignature;
      if (focusId && focusAction) {
        // When the focused shape is gone, the row that took its place holds the focus.
        const items = list.querySelectorAll('.object-item');
        (list.querySelector(`[data-object-id="${focusId}"] [data-action="${focusAction}"]`) ?? items[Math.min(focusIndex, items.length - 1)])?.focus();
      }
    }
    for (const row of list.querySelectorAll('[data-object-id]')) {
      const active = selectedIdsOf(state).includes(row.dataset.objectId);
      row.classList.toggle('is-selected', active);
      row.parentElement.setAttribute('aria-selected', String(active));
      row.querySelector('.object-item').setAttribute('aria-pressed', String(active));
    }
    // A shape picked on the sheet shows its row, scrolling the list alone.
    if (state.selectedId !== shownId) {
      shownId = state.selectedId;
      const row = shownId && list.querySelector(`[data-object-id="${shownId}"]`);
      if (row) {
        const box = row.getBoundingClientRect(), view = list.getBoundingClientRect();
        list.scrollTop += Math.min(0, box.top - view.top) + Math.max(0, box.bottom - view.bottom);
      }
    }
    settings.hidden = !selected;
    if (!selected) return;
    root.querySelector('#object-name-field').hidden = selected.type === 'fill';
    nameLabel.textContent = selected.type === 'text' ? '내용' : '이름';
    const shown = selected.type === 'group' ? selected.name : shownName(selected.name);
    if (nameInput.value !== shown && (shown || document.activeElement !== nameInput || nameInput.dataset.objectId !== selected.id)) nameInput.value = shown;
    nameInput.dataset.objectId = selected.id;
    const nextParents = JSON.stringify([state.selectedId, objects.map(({ id, name, parentId }) => ({ id, name, parentId }))]);
    if (parentSignature !== nextParents) {
      const top = document.createElement('option');
      top.value = '';
      top.textContent = '없음';
      parentInput.replaceChildren(top);
      for (const candidate of objects) {
        if (!canReparent(objects, selected.id, candidate.id)) continue;
        const option = document.createElement('option');
        option.value = candidate.id;
        option.textContent = label(candidate);
        parentInput.append(option);
      }
      parentSignature = nextParents;
    }
    parentInput.value = selected.parentId ?? '';
  });
}
