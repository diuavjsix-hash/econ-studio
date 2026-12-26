import { FILL_COLORS, FILL_LABEL_LENGTH } from '../graph/fill-style.js';
import { rangeField, RangeControl, swatches, textField, group } from '../ui/controls.js';

/** The tool's options (`paint`), or the settings of a painted region (`edit`). */
export function fillControls(mode) {
  const opacity = rangeField({id:`fill-${mode}-opacity`,label:'진하기',outputId:`fill-${mode}-value`,output:'16%',min:10,max:60,step:1,value:16});
  return mode === 'paint' ? `<div class="fill-next"><span class="field-label">다음 구역</span><span id="fill-next-badge" class="fill-next-badge">A</span></div>${opacity}`
    : textField({ id: 'fill-label', label: '이름', maxlength: FILL_LABEL_LENGTH }) + group('색', swatches({ label: '구역 색', colors: FILL_COLORS, data: { 'fill-mode': mode } })) + opacity;
}

export function mountFillTool(root, store) {
  const button = root.querySelector('#fill-tool'), options = root.querySelector('#fill-options'), settings = root.querySelector('#fill-settings');
  button.addEventListener('click', () => store.toggleToolMode('fill'));
  for (const swatch of root.querySelectorAll('[data-fill-mode][data-color]')) swatch.addEventListener('click', () => {
    const color = swatch.dataset.color;
    if (swatch.dataset.fillMode === 'paint') store.update({ fillColor: color });
    else store.updateSelected({ color });
  });
  const label = root.querySelector('#fill-label');
  label.addEventListener('input', () => store.updateSelected({ label: label.value }));
  const opacityControls={};
  for (const mode of ['paint', 'edit']) opacityControls[mode]=new RangeControl(root,`fill-${mode}-opacity`).bind(value => {
    const opacity = value / 100;
    if (mode === 'paint') store.update({ fillOpacity: opacity });
    else store.updateSelected({ opacity });
  });
  return store.subscribe(state => {
    const selected = state.fills.find(fill => fill.id === state.selectedId);
    button.setAttribute('aria-pressed', String(state.fillSelected));
    button.setAttribute('aria-expanded', String(state.fillSelected));
    options.hidden = !state.fillSelected; settings.hidden = !selected;
    if (selected && label.value !== (selected.label ?? '')) label.value = selected.label ?? '';
    const next = root.querySelector('#fill-next-badge'); next.textContent = state.fillNextLabel; next.style.setProperty('--fill-color', state.fillColor);
    for (const mode of ['paint', 'edit']) {
      const color = mode === 'paint' ? state.fillColor : selected?.color;
      const opacity = mode === 'paint' ? state.fillOpacity : selected?.opacity;
      (mode === 'paint' ? options : settings).style.setProperty('--selected-color', color ?? state.fillColor);
      for (const swatch of root.querySelectorAll(`[data-fill-mode="${mode}"]`)) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color));
      const value = Math.round((opacity ?? 0.16) * 100);
      opacityControls[mode].setValue(value);
      root.querySelector(`#fill-${mode}-value`).textContent = `${value}%`;
    }
  });
}
