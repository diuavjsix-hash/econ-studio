import { defaultGuideNames } from '../graph/point.js';

export function mountPointTool(root, store) {
  const settings = root.querySelector('#point-settings');
  const snapToggle = root.querySelector('#point-snap-toggle');
  const coordinatesToggle = root.querySelector('#point-coordinates-toggle');
  const showCoordinates = root.querySelector('#point-show-coordinates');
  const mouseButton = root.querySelector('#mouse-tool');
  const mouseSettings = root.querySelector('#mouse-settings');
  mouseButton.addEventListener('click', () => {
    store.toggleToolMode('point');
  });
  snapToggle.addEventListener('change', () => store.update({ pointSnap: snapToggle.checked }));
  coordinatesToggle.addEventListener('change', () => store.update({ pointCoordinates: coordinatesToggle.checked }));
  showCoordinates.addEventListener('change', () => store.updateSelected({ showCoordinates: showCoordinates.checked }));
  // Dotted lines to the axes, and the names where they meet them (p*, q*): named on first use, then as typed.
  const guides = root.querySelector('#point-guides'), guideNames = root.querySelector('#point-guide-names');
  const nameInputs = { x: root.querySelector('#point-guide-x'), y: root.querySelector('#point-guide-y') };
  guides.addEventListener('change', () => {
    const state = store.getState(), point = state.points.find(item => item.id === state.selectedId);
    if (point) store.updateSelected({ guides: guides.checked, ...(guides.checked && !point.guideNames ? { guideNames: defaultGuideNames(state, point.id) } : {}) });
  });
  for (const [axis, input] of Object.entries(nameInputs)) input.addEventListener('input', () => store.updateSelected({ guideNames: { [axis]: input.value } }));
  const details = root.querySelector('#point-details');
  return store.subscribe(({ points, selectedId, mouseSelected, pointSnap, pointCoordinates }) => {
    mouseSettings.hidden = !mouseSelected;
    mouseButton.setAttribute('aria-pressed', String(mouseSelected));
    mouseButton.setAttribute('aria-expanded', String(mouseSelected));
    snapToggle.checked = pointSnap;
    coordinatesToggle.checked = pointCoordinates;
    const point = points.find((item) => item.id === selectedId);
    settings.hidden = details.hidden = !point;
    if (!point) return;
    showCoordinates.checked = point.showCoordinates;
    guides.checked = Boolean(point.guides); guideNames.hidden = !point.guides;
    for (const [axis, input] of Object.entries(nameInputs)) if (input.value !== (point.guideNames?.[axis] ?? '')) input.value = point.guideNames?.[axis] ?? '';
  });
}
