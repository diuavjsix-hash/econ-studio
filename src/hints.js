// What the pointer will do next and which keys change it. While a tool is active its sentence stands
// at the top of the side panel and the keys under the sheet; otherwise both are in the bar under the sheet. Canvases report their step (hover, drag, drawing progress) with a `canvas-hint`
// event; the text comes from canvasHint() alone, so tools never write their own instructions.
import { objectsOf, selectedIdsOf } from './objects.js';
import { toolModeOf } from './tool-modes.js';
import { keyHint } from './ui/controls.js';
import { commandKey } from './shortcuts.js';
import { DUPLICATABLE, slopeCopyError } from './duplicate.js';
import { sourceError } from './graph/sum.js';

const NO_SNAP = ['Alt', '맞춤 없이'];
const DUPLICATE = [commandKey('duplicate'), '복제'];
const copyable = objects => objects.some(object => DUPLICATABLE.includes(object.type));
const SELECTED_TEXT = {
  line: '원은 기울기, 채운 점은 위치를 바꿉니다',
  curve: '마름모는 모양·크기, 채운 점은 위치를 바꿉니다',
  sketch: '네모 점을 끌어 모양을 바꾸고, 곡선을 더블클릭해 점을 더합니다',
  point: '끌어서 옮깁니다',
  text: '끌어서 옮기고, 더블클릭해 고칩니다',
  fill: '선과 따로 옮기거나 지울 수 있습니다',
  group: '더블클릭해 안의 도형 하나를 고릅니다',
  sum: '원본을 고치면 함께 바뀝니다',
};

const hint = (text, keys = [], tone = 'info') => ({ text, keys, tone });

function selectionHint(state, hover) {
  const ids = selectedIdsOf(state), objects = objectsOf(state);
  if (hover?.hint) {
    // A handle names its own drag; a through point is also removed by a double click.
    const text = /^sketch-point:/.test(hover.action ?? '') ? `${hover.hint} · 더블클릭해 삭제` : hover.hint;
    return hint(text, [NO_SNAP]);
  }
  if (hover?.shape) {
    if (hover.selected && hover.type === 'sketch') return hint('더블클릭해 지나는 점 추가 · 끌어서 이동', [['Shift', '수평·수직으로만'], NO_SNAP]);
    if (hover.selected && hover.type === 'group') return hint('더블클릭해 안의 도형 하나 선택 · 끌어서 이동', [['Shift', '수평·수직으로만'], NO_SNAP]);
    if (hover.type === 'sum') return hint('클릭해 선택', [['Ctrl', '클릭해 선택 추가']]);
    return hint(hover.selected ? '끌어서 이동' : '클릭해 선택 · 끌어서 이동', [['Ctrl', '클릭해 선택 추가'], ['Shift', '수평·수직으로만'], NO_SNAP]);
  }
  if (ids.length > 1) {
    const keys = [[commandKey('group'), '묶기'], ...(copyable(objects.filter(object => ids.includes(object.id))) ? [DUPLICATE] : [])];
    return hint(`${ids.length}개 선택됨`, [...keys, ['Delete', '삭제'], ['Esc', '선택 해제']]);
  }
  const selected = objects.find(object => object.id === state.selectedId);
  if (selected) {
    const keys = selected.type === 'group' ? [[commandKey('ungroup'), '묶기 해제']] : selected.type === 'sum' ? [] : [['방향키', '조금씩 이동']];
    if (copyable([selected])) keys.push(DUPLICATE);
    // Only a ray or segment has drawn ends, and with them diamond handles.
    const text = selected.type === 'line' && selected.extent?.every(end => end !== null) ? '끝을 끌면 그쪽 끝만 옮겨집니다' : selected.type === 'line' && selected.extent?.some(end => end !== null) ? '원은 기울기, 채운 점은 위치, 마름모는 끝을 바꿉니다' : SELECTED_TEXT[selected.type];
    return hint(text ?? '끌어서 옮깁니다', [...keys, ['Delete', '삭제'], ['Esc', '선택 해제']]);
  }
  const keys = [['Ctrl', '클릭해 선택 추가'], [commandKey('selectAll'), '모두 선택']];
  if (state.paperZoom > 1) keys.push(['Space', '끌어서 화면 이동']);
  return hint(objects.length ? '클릭해 선택하고, 빈 곳을 끌어 여러 개를 고릅니다' : '위 도구로 그리기 시작합니다', objects.length ? keys : []);
}

/** What an operation waits for: a line whose slope to double, or the strokes to add. */
function operandHint(state, hover) {
  const keys = [['Esc', '취소']];
  if (hover?.error) return hint(hover.error, keys, 'warn');
  if (state.duplicatePanel) return hint(state.lines.some(line => !slopeCopyError(line)) ? '기울기를 두 배로 할 직선을 클릭합니다.' : '먼저 기울어진 직선을 그립니다.', keys);
  const available = objectsOf(state).filter(object => !sourceError(object, state.sumDirection)).length;
  return hint(available < 2 ? '먼저 더할 선을 두 개 그립니다.' : selectedIdsOf(state).length ? '함께 더할 선을 클릭합니다.' : '더할 선 두 개를 차례로 클릭합니다.', keys);
}

function sketchHint(step) {
  if (step?.dragging) return hint('놓으면 곡선이 그려집니다', [NO_SNAP]);
  const clicks = step?.clicks ?? 0, keys = [];
  if (clicks >= 3) keys.push(['Enter', '여기서 끝']);
  if (clicks) keys.push(['Backspace', '점 취소']);
  keys.push(NO_SNAP, ['Esc', clicks ? '취소' : '끝내기']);
  if (step?.notice) return hint(step.notice, keys, 'warn');
  if (!clicks) return hint('끌어서 그립니다. 점을 차례로 클릭해도 됩니다.', keys);
  if (step.touching) return hint('이 직선에 접하게 찍힙니다', keys);
  return hint(clicks === 1 ? '지나갈 점을 차례로 클릭합니다' : '점을 더 찍거나, 끝점에서 더블클릭합니다', keys);
}

/**
 * The hint for the app state and a canvas step ({ hover, drag, pan, wheel, creation }, see canvas.js
 * emitHint): { text, keys: [[key, label]], tone: 'info' | 'warn' }. Pure, so it is tested in Node.
 */
export function canvasHint(state, step = null) {
  if (step?.pan) return hint(state.paperZoom > 1 ? '끌어서 화면을 옮깁니다' : '화면을 확대하면 끌어서 옮길 수 있습니다');
  // The wheel turned with nothing to scroll: name the key that zooms, beside what the tool says. At rest it stands there anyway.
  if (step?.wheel && toolModeOf(state) !== 'hand') return { ...canvasHint(state, { ...step, wheel: false }), keys: [['Ctrl+휠', '확대·축소']] };
  if (step?.drag) return step.drag.action === 'move' ? hint('옮기는 중', [['Shift', '수평·수직으로만'], NO_SNAP]) : hint('조절하는 중', [NO_SNAP]);
  const mode = toolModeOf(state), creation = step?.creation ?? null;
  switch (mode) {
    case 'line': return creation?.placed
      ? hint('끝나는 곳을 클릭합니다', [['Shift', '수평·수직·접선'], NO_SNAP, ['Esc', '취소']])
      : hint('끌어서 그립니다. 시작과 끝을 클릭해도 됩니다.', [NO_SNAP, ['Esc', '끝내기']]);
    case 'point': return hint(state.activeTool === 'point' ? '종이를 클릭하면 점이 찍힙니다. 선이 만나는 곳에는 저절로 붙습니다.' : '점 생성이 꺼져 있습니다', [NO_SNAP, ['Esc', '끝내기']]);
    case 'text': return hint('글자를 넣을 곳을 클릭합니다.', [['Esc', '끝내기']]);
    case 'sketch': return sketchHint(creation);
    case 'fill': return creation?.message ? hint(creation.message, [['Esc', '끝내기']], 'warn') : hint('선으로 둘러싸인 곳을 클릭합니다. 여러 칸은 끌어서 한 번에 칠합니다.', [['Esc', '끝내기']]);
    case 'duplicate': case 'sum': return operandHint(state, step?.hover);
    default: return selectionHint(state, step?.hover);
  }
}

/**
 * One step from the reports of every graph on the sheet: the pointer is over at most one of them,
 * and only the active graph draws, so each part comes from whichever graph has it.
 */
export function mergeHintSteps(steps) {
  const first = key => steps.find(step => step?.[key])?.[key] ?? null;
  return { hover: first('hover'), drag: first('drag'), pan: steps.some(step => step?.pan), wheel: steps.some(step => step?.wheel), creation: first('creation') };
}

/**
 * Whether the bar gives way to the keys of the view (ui/shell.js): selecting and moving need no words.
 * It shows while a tool draws, while something is dragged, and over a handle, whose effect its shape alone cannot say.
 */
export function isQuiet(state, step = null) {
  return toolModeOf(state) === 'hand' && !step?.drag && !step?.pan && !step?.hover?.hint;
}

/** Renders canvasHint() into #canvas-hint for the store state and the latest step of each graph. */
export function mountHintBar(root, store) {
  const bar = root.querySelector('#canvas-hint'), text = bar.querySelector('.hint-bar-text'), keys = bar.querySelector('.hint-bar-keys');
  const guide = root.querySelector('#tool-guide'), steps = new Map();
  let signature = '';
  const render = () => {
    for (const source of steps.keys()) if (!source.isConnected) steps.delete(source);
    const state = store.getState(), step = mergeHintSteps([...steps.values()]);
    const next = canvasHint(state, step), quiet = isQuiet(state, step), working = toolModeOf(state) !== 'hand', key = JSON.stringify([next, quiet, working]);
    if (key === signature) return;
    signature = key;
    text.textContent = next.text;
    guide.textContent = working ? next.text : '';
    guide.classList.toggle('is-warning', working && next.tone === 'warn');
    bar.classList.toggle('is-working', working);
    keys.innerHTML = next.keys.map(([keyName, label]) => keyHint({ keys: keyName, label })).join('');
    bar.classList.toggle('is-warning', next.tone === 'warn');
    bar.classList.toggle('is-quiet', quiet);
    // Only a warning is announced; pointer hints change too often to be read aloud.
    bar.setAttribute('aria-live', next.tone === 'warn' ? 'polite' : 'off');
  };
  root.addEventListener('canvas-hint', event => { steps.set(event.target, event.detail); render(); });
  const unsubscribe = store.subscribe(render);
  render();
  return unsubscribe;
}
