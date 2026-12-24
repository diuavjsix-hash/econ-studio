// How the selected stroke is drawn, whatever its kind: weight, and solid or dashed. The size of a note
// and the text tool are here too: letters are the other thing whose look is chosen.
import { objectsOf } from '../objects.js';
import { OBJECT_TYPES } from '../models/object-types.js';

export function mountLookTool(root, store) {
  const strokes = root.querySelector('#stroke-settings'), texts = root.querySelector('#text-settings'), textTool = root.querySelector('#text-tool');
  const choices = [[strokes, 'lineWeight', 'weight', 'normal'], [strokes, 'lineStyle', 'style', 'solid'], [texts, 'textSize', 'size', 'normal']]
    .map(([section, data, key, usual]) => ({ data, key, usual, buttons: [...section.querySelectorAll('button')].filter(button => button.dataset[data]) }));
  for (const { data, key, buttons } of choices) for (const button of buttons) button.addEventListener('click', () => store.updateSelected({ [key]: button.dataset[data] }));
  textTool.addEventListener('click', () => store.toggleToolMode('text'));
  return store.subscribe(state => {
    const object = objectsOf(state).find(item => item.id === state.selectedId);
    textTool.setAttribute('aria-pressed', String(state.textSelected));
    strokes.hidden = !object || !OBJECT_TYPES[object.type].strokeGeometry;
    texts.hidden = object?.type !== 'text';
    for (const { data, key, usual, buttons } of choices) for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset[data] === (object?.[key] ?? usual)));
  });
}
