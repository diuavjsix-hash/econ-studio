import { RangeControl, NumberControl } from './ui/controls.js';
import { PANEL_SHEETS, faceToFace, sheetPanels } from './graph/viewport.js';

/** What the first graph of a sheet is called beside the others, or '' when it is the only one. */
export function firstGraphName({ quadrantMode, flipX }) {
  if (quadrantMode === 'edgeworth') return 'A';
  if (faceToFace(quadrantMode)) return flipX ? '왼쪽' : '오른쪽';
  const rows = PANEL_SHEETS[quadrantMode];
  return rows ? [rows[0].length > 1 && '왼쪽', rows.length > 1 && '위'].filter(Boolean).join(' ') : '';
}

export function mountAxes(root, store) {
  const horizontal = root.querySelector('#horizontal-axis-name');
  const vertical = root.querySelector('#vertical-axis-name');
  const faceName = root.querySelector('#face-axis-name');
  const gapToggle = root.querySelector('#axis-gap-toggle');
  const gapSettings = root.querySelector('#axis-gap-settings');
  const gapSlider = new RangeControl(root,'axis-gap-slider');
  const gapValue = root.querySelector('#axis-gap-value');
  horizontal.addEventListener('input', () => store.update({ axisNames: { x: horizontal.value } }));
  vertical.addEventListener('input', () => store.update({ axisNames: { y: vertical.value } }));
  faceName.addEventListener('input', () => store.update({ faceAxisName: faceName.value }));
  gapToggle.addEventListener('change', () => store.update({ axisGapEnabled: gapToggle.checked }));
  gapSlider.bind(value => store.update({ axisGap: value }));
  const lowerHeight = new NumberControl(root, 'lower-height').bind(value => store.update({ lowerHeight: value }));
  const leftWidth = new NumberControl(root, 'left-width').bind(value => store.update({ leftWidth: value }));
  const panelAxes = [...root.querySelectorAll('[data-panel-axes]')];
  for (const group of panelAxes) for (const axis of ['x', 'y']) {
    const key = group.dataset.panelAxes;
    root.querySelector(`#${key}-axis-${axis}`).addEventListener('input', event => store.update({ panelAxisNames: { [key]: { [axis]: event.target.value } } }));
  }
  const totals={};
  for (const key of ['width','height']) totals[key]=new NumberControl(root,`box-${key}`).bind(value=>store.update({boxSize:{[key]:value}}));
  for (const key of ['x','y']) root.querySelector(`#box-axis-${key}`).addEventListener('input',event=>store.update({boxAxisNames:{[key]:event.target.value}}));
  return store.subscribe(state => {
    const { axisNames, axisGapEnabled, axisGap, quadrantMode, boxSize, boxAxisNames, faceAxisName, panelAxisNames } = state;
    // Panel sheets show the sizes and axis names of the graphs they have.
    const panels = new Set(sheetPanels(state).map(panel => panel.key));
    root.querySelector('#panel-settings').hidden = !panels.size;
    root.querySelector('#left-width-setting').hidden = !panels.has('right');
    root.querySelector('#lower-height-setting').hidden = !panels.has('lower');
    lowerHeight.setValue(state.lowerHeight); leftWidth.setValue(state.leftWidth);
    root.querySelector('label[for="lower-height"] .field-label').textContent = panels.has('middle') ? '가운데·아래 그래프 높이' : '아래 그래프 높이';
    root.querySelector('label[for="left-width"] .field-label').textContent = panels.has('middle') ? '왼쪽·가운데 그래프 너비' : '왼쪽 그래프 너비';
    for (const group of panelAxes) {
      const key = group.dataset.panelAxes;
      group.hidden = !panels.has(key);
      for (const axis of ['x', 'y']) {
        const input = root.querySelector(`#${key}-axis-${axis}`);
        if (input.value !== panelAxisNames[key][axis]) input.value = panelAxisNames[key][axis];
      }
    }
    const first = firstGraphName(state);
    root.querySelector('#axis-names').classList.toggle('is-single', !first);
    root.querySelector('#main-axes-label').textContent = first;
    root.querySelector('#face-axes-label').textContent = state.flipX ? '오른쪽' : '왼쪽';
    for (const id of ['edgeworth-settings', 'box-axes']) root.querySelector(`#${id}`).hidden = quadrantMode !== 'edgeworth';
    root.querySelector('#face-settings').hidden=!faceToFace(quadrantMode);
    if (faceName.value !== faceAxisName) faceName.value = faceAxisName;
    for (const key of ['width','height']) {
      totals[key].setValue(boxSize[key]);
    }
    for (const key of ['x','y']) {
      const input=root.querySelector(`#box-axis-${key}`);
      if (input.value!==boxAxisNames[key]) input.value=boxAxisNames[key];
    }
    if (horizontal.value !== axisNames.x) horizontal.value = axisNames.x;
    if (vertical.value !== axisNames.y) vertical.value = axisNames.y;
    gapToggle.checked = axisGapEnabled;
    gapSettings.hidden = !axisGapEnabled;
    gapSlider.setValue(axisGap);
    gapValue.value = String(Number(axisGap.toFixed(2)));
  });
}
