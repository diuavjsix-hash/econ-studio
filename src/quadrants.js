import { QUADRANT_MODES } from './graph/viewport.js';
import { openingView } from './graph/opening-view.js';

/** The format tiles in the side panel. A press applies the format at once; undo takes it back. */
export function mountQuadrants(root, store) {
  const choices = root.querySelectorAll('[data-quadrants]'), names = ['#format-name', '#graph-kind'].map(id => root.querySelector(id));
  for (const choice of choices) choice.addEventListener('click', () => {
    if (store.getState().quadrantMode === choice.dataset.quadrants) return;
    store.configureWorkspace(choice.dataset.quadrants);
    store.setView(openingView(store.getState())); // The page of the new kind may start elsewhere.
  });
  return store.subscribe(({ quadrantMode }) => {
    for (const name of names) name.textContent = QUADRANT_MODES[quadrantMode].label;
    for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.quadrants === quadrantMode));
  });
}
