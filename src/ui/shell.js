// Static application shell. Every control is built with ui/controls.js and every icon
// comes from ui/icons.js; tool modules find their elements by id and data attributes,
// so this file only decides arrangement and wording.
import { rangeField, numberField, textField, selectField, switchField, checkField, group, disclosure, fieldTable, steps, tooltip, hint, hintBar, keyRow, button, iconButton, toolButton, segmented, swatches, menu, menuItems } from './controls.js';
import { STROKE_PALETTE } from '../models/palette.js';
import { icon } from './icons.js';
import { PANEL_NAMES } from '../graph/viewport.js';
import { fillControls } from '../tools/fill.js';
import { toolKey, commandKey } from '../shortcuts.js';

// Glyphs inside segmented choices share one 32×12 frame so every option row aligns.
const glyph = path => `<svg viewBox="0 0 32 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const curveGlyph = path => `<svg class="curve-glyph" viewBox="0 0 48 32" fill="none" aria-hidden="true"><path d="${path}"/></svg>`;

const lineKinds = () => segmented({ label: '선 종류', items: [
  { data: { 'line-kind': 'segment' }, label: '선분', ariaLabel: '선분', title: '두 점 사이의 선분', glyph: glyph('<path d="M5 6H27"/><circle cx="4" cy="6" r="2" fill="currentColor"/><circle cx="28" cy="6" r="2" fill="currentColor"/>') },
  { data: { 'line-kind': 'ray' }, label: '반직선', ariaLabel: '반직선', title: '한쪽으로 끝까지 뻗는 반직선', glyph: glyph('<path d="M5 6H30M27 3l3 3-3 3"/><circle cx="4" cy="6" r="2" fill="currentColor"/>') },
  { data: { 'line-kind': 'line' }, label: '직선', ariaLabel: '직선', title: '양쪽으로 끝까지 뻗는 직선', glyph: glyph('<path d="M2 6H30M5 3 2 6l3 3M27 3l3 3-3 3"/>') },
] });
const lineStyles = () => segmented({ label: '선 모양', items: [
  { data: { 'line-style': 'solid' }, ariaLabel: '실선', title: '실선', glyph: glyph('<path d="M3 6H29"/>') },
  { data: { 'line-style': 'dashed' }, ariaLabel: '점선', title: '점선', glyph: glyph('<path d="M3 6H29" stroke-dasharray="4 3" stroke-linecap="butt"/>') },
] });
const weights = () => segmented({ label: '굵기', items: [['thin', '얇게', 1], ['normal', '보통', 2], ['bold', '굵게', 3.5]].map(([value, label, width]) =>
  ({ data: { 'line-weight': value }, ariaLabel: label, title: label, glyph: glyph(`<path d="M3 6H29" stroke-width="${width}"/>`) })) });

const libraryItem = ({ attr, value, label, path, id, ariaLabel }) =>
  `<button type="button" class="library-item" ${attr}="${value}"${id ? ` id="${id}"` : ''}${ariaLabel ? ` aria-label="${ariaLabel}"` : ''}>${curveGlyph(path)}<span class="library-label">${label}</span></button>`;
const choice = (mode, label, art, pressed = false) =>
  `<button type="button" class="choice" data-quadrants="${mode}" aria-pressed="${pressed}"><svg viewBox="0 0 64 64" aria-hidden="true">${art}</svg><span class="choice-label">${label}</span></button>`;

const documentBar = () => `
    <header class="top-bar">
      <div class="top-bar-file">
        ${iconButton({ id: 'file-menu-toggle', icon: icon('menu'), label: '그림 메뉴', title: '새 그림 · 열기 · 저장', opens: 'file-menu' })}
        <input id="diagram-name" class="input document-name" type="text" maxlength="80" placeholder="제목 없는 그림" aria-label="그림 이름" autocomplete="off" spellcheck="false" />
        <div class="history-actions" role="group" aria-label="편집 기록">
          ${iconButton({ id: 'undo-action', icon: icon('undo'), label: '되돌리기', title: '되돌리기 (Ctrl+Z)', disabled: true })}${iconButton({ id: 'redo-action', icon: icon('redo'), label: '다시 실행', title: '다시 실행 (Ctrl+Shift+Z / Ctrl+Y)', disabled: true })}
        </div>
      </div>${toolbar()}
      <div class="top-bar-output">
        ${button({ id: 'graph-settings-action', label: '1사분면', labelId: 'format-name', icon: icon('axes'), variant: 'ghost', title: '그래프 종류', controls: 'graph-kinds' })}
        ${button({ id: 'draw-with-ai', label: 'JSON으로 입력하기', size: 'lg', popup: 'dialog' })}
        ${button({ id: 'export-json', label: 'JSON으로 내보내기', variant: 'primary', size: 'lg', popup: 'dialog' })}
      </div>
      <div id="file-menu" class="menu file-menu" popover="auto" aria-label="그림 메뉴">
        ${menuItems([{ command: 'new', label: '새 그림' }, { command: 'open', label: '파일 열기…', keys: commandKey('open') }, { command: 'download', label: '파일로 저장' }, { command: 'clear', id: 'clear-all', label: '도형 전체 삭제', danger: true, disabled: true }, 'separator'])}
        <h2 class="section-title menu-title">이 브라우저의 그림</h2>
        <div id="drawing-list" class="drawing-list"></div>
      </div>
      <input id="open-file" type="file" accept=".json,application/json" hidden aria-label="그림 파일" />
    </header>`;

// Six drawing tools and, past a divider, three that make a new line out of drawn ones. Always in the same
// place; each is used on the sheet. What a finished shape can become is in the side panel.
const toolbar = () => `
      <div class="editor-toolbar toolbar" role="group" aria-label="그리기 도구">
        ${toolButton({ id: 'hand-tool', label: '선택', ariaLabel: '선택 도구', title: '선택·이동', shortcut: `${toolKey('hand')}, Esc`, keyshortcuts: `${toolKey('hand')} Escape`, pressed: 'true', icon: icon('select') })}${toolButton({ id: 'line-tool', label: '직선', ariaLabel: '직선 그리기', title: '직선 그리기', shortcut: toolKey('line'), pressed: 'false', controls: 'line-options', icon: icon('line') })}${toolButton({ id: 'sketch-tool', label: '곡선', ariaLabel: '곡선 도구', title: '곡선 그리기', shortcut: toolKey('sketch'), pressed: 'false', controls: 'sketch-options', icon: icon('curve') })}${toolButton({ id: 'mouse-tool', label: '점', ariaLabel: '점 찍기', title: '점 찍기', shortcut: toolKey('point'), pressed: 'false', controls: 'mouse-settings', icon: icon('point') })}${toolButton({ id: 'text-tool', label: '글자', ariaLabel: '글자 쓰기', title: '글자 쓰기', shortcut: toolKey('text'), pressed: 'false', icon: icon('text') })}${toolButton({ id: 'fill-tool', label: '칠하기', ariaLabel: '구역 칠하기', title: '구역 칠하기', shortcut: toolKey('fill'), pressed: 'false', controls: 'fill-options', icon: icon('fill') })}<span class="toolbar-divider" aria-hidden="true"></span>${toolButton({ id: 'slope-copy-tool', label: '기울기 2배', ariaLabel: '기울기 2배 복제', title: '기울기를 두 배로 복제', pressed: 'false', icon: icon('slopeDouble') })}${toolButton({ id: 'horizontal-sum-tool', label: '수평합', title: '선의 가로 값을 더하기', pressed: 'false', icon: icon('sumHorizontal') })}${toolButton({ id: 'vertical-sum-tool', label: '수직합', title: '선의 세로 값을 더하기', pressed: 'false', icon: icon('sumVertical') })}
      </div>`;

const curveShapes = () => segmented({ label: '곡선 모양', className: 'curve-shapes', items: [
  ['in', '안으로 휜 곡선', 'M5 1.5C7 8 15 10.5 28 10.5'], ['out', '밖으로 휜 곡선', 'M5 1.5C18 1.5 26 5 28 10.5'], ['cup', '∪ 모양', 'M7 1.5c0 12 18 12 18 0'], ['cap', '∩ 모양', 'M7 10.5c0-12 18-12 18 0'],
].map(([value, label, path]) => ({ data: { 'curve-shape': value }, ariaLabel: label, title: label, glyph: glyph(`<path d="${path}"/>`), pressed: value === 'in' })) });

// What the active tool will draw.
const creationInspector = () => `
        <div id="creation-inspector" hidden><section id="line-options" class="panel-group" aria-label="직선 그리기 설정" hidden>
          ${group('길이', lineKinds())}
          ${group('선', lineStyles())}
          ${disclosure({ id: 'line-details', body: switchField({ id: 'line-snap-toggle', label: '가까운 곳에 붙기', checked: true }) })}
        </section><section id="sketch-options" class="panel-group" aria-label="곡선 그리기" hidden>
          ${group('모양', curveShapes())}
          ${disclosure({ id: 'curve-library', label: '경제 곡선 넣기', body: `<div class="library" role="group" aria-label="경제 곡선">
            ${libraryItem({ attr: 'data-add-indifference', value: 'cobb-douglas', label: '콥더글라스', path: 'M7 3C8 20 17 24 43 26' })}
            ${libraryItem({ attr: 'data-add-indifference', value: 'substitutes', label: '완전대체재', path: 'M6 4L43 27' })}
            ${libraryItem({ attr: 'data-add-indifference', value: 'complements', label: '완전보완재', path: 'M12 3V24H44' })}
            ${libraryItem({ attr: 'data-add-indifference', value: 'quasilinear', label: '준선형효용', path: 'M5 3Q12 19 43 26M5 10Q12 26 43 33' })}
            ${libraryItem({ attr: 'data-add-indifference', value: 'ppc', label: 'PPC', path: 'M6 5C28 5 42 13 42 28' })}
            ${libraryItem({ attr: 'data-add-indifference', value: 'rectangular-hyperbola', label: '직각 쌍곡선', path: 'M7 3C8 20 17 24 43 26' })}
            ${libraryItem({ attr: 'data-add-curve', value: 'descending', label: '우하향', path: 'M5 5Q13 26 43 27', id: 'curve-tool', ariaLabel: '우하향 곡선 추가' })}
            ${libraryItem({ attr: 'data-add-curve', value: 'ascending', label: '우상향', path: 'M5 27Q27 26 43 5', id: 'ascending-curve-tool', ariaLabel: '우상향 곡선 추가' })}
          </div>${checkField({ id: 'indifference-opposite-new', label: '반대 원점에서 보기' })}` })}
          ${disclosure({ id: 'sketch-details', body: selectField({ id: 'sketch-mode', label: '여러 점으로 그릴 때', stacked: true, options: [['auto', '방향 자동'], ['horizontal', '수평 · ∪ ∩'], ['vertical', '수직 · 옆으로']] }) })}
        </section><section id="mouse-settings" class="panel-group" aria-label="점 도구 설정" hidden>
          ${disclosure({ id: 'point-tool-details', body: switchField({ id: 'point-snap-toggle', label: '가까운 곳에 붙기', checked: true }) + switchField({ id: 'point-coordinates-toggle', label: '좌표도 쓰기' }) })}
        </section><section id="fill-options" class="panel-group" aria-label="구역 칠하기 설정" hidden>
          ${fillControls('paint')}
        </section></div>`;

const operationInspector = () => `
        <div id="operation-inspector" hidden>${button({ id: 'finish-tool', label: '취소', title: '취소 (Esc)', block: true })}</div>`;

const toolOptions = () => `
      <section id="tool-options" class="panel-group" aria-labelledby="inspector-title" hidden>${creationInspector()}${operationInspector()}
      </section>`;

const slopePresets = () => segmented({ label: '기울기 프리셋', className: 'slope-presets', items: [
  { data: { slope: '-1' }, ariaLabel: '기울기 −1', title: '기울기 −1', label: '−1', glyph: glyph('<path d="M8 1.5 24 10.5"/>') },
  { data: { slope: '0' }, ariaLabel: '기울기 0', title: '기울기 0', label: '0', glyph: glyph('<path d="M6 6H26"/>') },
  { data: { slope: '1' }, ariaLabel: '기울기 1', title: '기울기 1', label: '1', glyph: glyph('<path d="M8 10.5 24 1.5"/>'), pressed: true },
  { data: { slope: 'vertical' }, ariaLabel: '수직선', title: '수직선', label: '수직', glyph: glyph('<path d="M16 1V11"/>') },
] });

const sketchShapes = () => segmented({ label: '자유 곡선 모양', className: 'sketch-shapes', items: [
  { data: { 'sketch-shape': 'cup' }, ariaLabel: '아래로 볼록 ∪', title: '∪', glyph: glyph('<path d="M8 1.5c0 5.5 3.5 9 8 9s8-3.5 8-9"/>') },
  { data: { 'sketch-shape': 'cap' }, ariaLabel: '위로 볼록 ∩', title: '∩', glyph: glyph('<path d="M8 10.5c0-5.5 3.5-9 8-9s8 3.5 8 9"/>') },
  { data: { 'sketch-shape': 'left' }, ariaLabel: '왼쪽으로 볼록 ⊂', title: '⊂', glyph: glyph('<path d="M21 1.5h-4.5a4.5 4.5 0 0 0 0 9H21"/>') },
  { data: { 'sketch-shape': 'right' }, ariaLabel: '오른쪽으로 볼록 ⊃', title: '⊃', glyph: glyph('<path d="M11 1.5h4.5a4.5 4.5 0 0 1 0 9H11"/>') },
] });

// One color row for a shape, a set or several shapes; colorSelected decides what it paints.
const colorRow = scope => group('색', swatches({ label: '색', colors: STROKE_PALETTE, data: { 'color-scope': scope }, customId: `${scope}-color-custom` }), { note: { id: `${scope}-color-mixed`, text: '섞임' } });

/**
 * The settings of the selected shape: name, color and look first, then what this kind of shape offers,
 * duplicate and delete, and the exact values under "자세히". Each section belongs to one tool module.
 */
const selectionInspector = () => `
        <div id="selection-inspector" class="panel-group" hidden><section id="object-settings" class="panel-group" aria-label="도형 설정" hidden>
          <div id="object-name-field">${textField({ id: 'object-name', label: '이름' })}</div>
          <div id="object-color-row">${colorRow('object')}</div>
          <div id="stroke-settings" class="panel-group">${group('굵기', weights())}${group('선', lineStyles())}</div>
        </section><section id="point-settings" class="panel-group" aria-label="점 설정" hidden>
          ${switchField({ id: 'point-guides', label: '축까지 점선', controls: 'point-guide-names' })}
          <div id="point-guide-names" class="panel-stack" hidden>${textField({ id: 'point-guide-y', label: '세로축', maxlength: 40 })}${textField({ id: 'point-guide-x', label: '가로축', maxlength: 40 })}</div>
        </section><section id="text-settings" class="panel-group" aria-label="글자 설정" hidden>
          ${group('크기', segmented({ label: '글자 크기', items: [['small', '작게'], ['normal', '보통'], ['large', '크게']].map(([value, label]) => ({ data: { 'text-size': value }, label })) }))}
        </section><section id="fill-settings" class="panel-group" aria-label="구역 설정" hidden>
          ${fillControls('edit')}
        </section>
        <div id="group-settings" hidden>${button({ id: 'ungroup-selection', label: '묶기 해제', block: true, title: '묶기 해제 (Ctrl+Shift+G)' })}</div>
        <div id="binding-settings" class="panel-group" hidden><p id="binding-description" class="hint"></p>${button({ id: 'detach-binding', label: '연결 해제', block: true })}</div>
        <div id="sum-selected-settings" class="panel-group" hidden>
          <p id="sum-selected-description" class="hint"></p>
          ${checkField({ id: 'sum-selected-nonnegative', label: '음수인 부분은 0으로 계산' })}
          ${hint('', { id: 'sum-selected-status', live: true })}
        </div>
        <div class="action-pair">${button({ id: 'duplicate-object', label: '복제', title: '복제 (Ctrl+D)' })}${button({ id: 'delete-object', label: '삭제', title: '삭제 (Delete)', ariaLabel: '선택한 항목 삭제' })}</div>
        ${disclosure({ id: 'shape-details', body: `<section id="line-settings" class="panel-group" aria-label="직선 설정" hidden>
          <div id="line-shape-selected">${group('길이', lineKinds())}</div>
          <div class="range-field"><div class="range-head"><label for="slope-slider">기울기</label><input id="slope-input" class="input input-number value-input" type="number" step="any" value="1" aria-label="기울기 직접 입력" /></div>
          <input id="slope-slider" class="range" type="range" min="-90" max="90" step="0.01" value="45" /></div>
          ${slopePresets()}
          <output id="equation-value" class="equation-value">y = x</output>
          <div id="slope-copies">${group('기울기 바꿔 복제', `<div class="action-pair">${button({ label: '2배', ariaLabel: '기울기 2배로 복제', data: { 'copy-factor': '2' } })}${button({ label: '절반', ariaLabel: '기울기 절반으로 복제', data: { 'copy-factor': '0.5' } })}</div>`, { stacked: true })}</div>
        </section><section id="curve-settings" class="panel-group" aria-label="곡선 설정" hidden>
          ${segmented({ label: '곡선 방향', className: 'curve-presets', items: [
            { data: { 'curve-variant': 'ascending' }, label: '우상향' },
            { data: { 'curve-variant': 'descending' }, label: '우하향', pressed: true },
          ] })}
          <div id="bend-row">${rangeField({ id: 'bend-slider', label: '휘어짐', min: 0, max: 100, step: 1, value: 71, outputId: 'bend-value', output: '71%' })}${iconButton({ id: 'reset-curve', icon: icon('reset'), label: '휘어짐 초기화' })}</div>
        </section><section id="indifference-settings" class="panel-group" aria-label="곡선 설정" hidden>
          <span id="indifference-title" class="visually-hidden"></span>
          ${checkField({ id: 'indifference-opposite', label: '반대 원점에서 보기', rowId: 'indifference-opposite-row' })}
          ${selectField({ id: 'indifference-axis', label: '선형 축', rowId: 'indifference-axis-row', options: [['y', 'y축 · 세로 이동'], ['x', 'x축 · 가로 이동']] })}
          <div id="indifference-shape-row">${rangeField({ id: 'indifference-shape', label: '휘어짐', labelId: 'indifference-shape-label', min: 0, max: 100, step: 0.1, value: 50 })}</div>
          <div id="ppc-radii" class="panel-stack" hidden>
            ${numberField({ id: 'ppc-radius-x', label: '가로 반지름', min: 0.1, max: 100, step: 'any' })}
            ${numberField({ id: 'ppc-radius-y', label: '세로 반지름', min: 0.1, max: 100, step: 'any' })}
          </div>
          <p id="indifference-movement" class="hint"></p>
        </section><section id="sketch-settings" class="panel-group" aria-label="자유 곡선 설정" hidden>
          ${sketchShapes()}
          ${rangeField({ id: 'sketch-left', label: '시작 쪽 휘어짐', min: 5, max: 200, step: 1, value: 50 })}
          ${rangeField({ id: 'sketch-right', label: '끝 쪽 휘어짐', min: 5, max: 200, step: 1, value: 50 })}
          ${checkField({ id: 'sketch-minimum', label: '최저점 표시' })}
        </section><section id="point-details" class="panel-group" aria-label="점 자세히" hidden>
          ${switchField({ id: 'point-show-coordinates', label: '좌표 쓰기' })}
          ${button({ id: 'point-through-line', label: '이 점을 지나는 직선', block: true })}
          ${checkField({ id: 'point-line-follow', label: '직선이 점을 따라가기', checked: true })}
        </section>${selectField({ id: 'object-parent', label: '상위 항목', options: [['', '없음']] })}` })}</div>`;

const multiInspector = () => `
        <section id="multi-selection-inspector" class="panel-group" aria-label="여러 도형 선택" hidden>
          ${colorRow('multi')}
          ${button({ id: 'group-selection', label: '하나로 묶기', block: true, title: '묶기 (Ctrl+G)' })}
          <div class="action-pair">${button({ id: 'duplicate-multiple', label: '복제', title: '복제 (Ctrl+D)' })}${button({ id: 'delete-multiple', label: '삭제', title: '삭제 (Delete)', ariaLabel: '선택한 도형 삭제' })}</div>
        </section>`;

// One graph down the left column, several on one sheet down the right.
const graphKinds = () => `
      <div class="quadrant-choices">
        ${choice('first', '1사분면', '<rect x="32" y="8" width="24" height="24" class="quadrant-fill"/><path d="M8 32h48M32 8v48"/>', true)}
        ${choice('upper', '1·2사분면', '<rect x="8" y="8" width="48" height="24" class="quadrant-fill"/><path d="M8 32h48M32 8v48"/>')}
        ${choice('all', '전체 사분면', '<rect x="8" y="8" width="48" height="48" class="quadrant-fill"/><path d="M8 32h48M32 8v48"/>')}
        ${choice('face', '대면', '<rect x="8" y="8" width="48" height="24" class="quadrant-fill"/><path d="M8 32h48M32 32V8M12 28l-4 4 4 4M52 28l4 4-4 4"/>')}
        ${choice('edgeworth', '에지워드 상자', '<rect x="10" y="14" width="44" height="36" class="quadrant-fill"/><path d="M10 14h44v36H10zM10 42v8h8M46 14h8v8"/>')}
        ${choice('side', '좌우 2단', '<path d="M8 14v36h22M36 14v36h22M5 17l3-3 3 3M33 17l3-3 3 3"/><path d="M12 32h42" stroke-dasharray="3 3"/>')}
        ${choice('side3', '좌우 3단', '<path d="M5 18v28h15M25 18v28h15M45 18v28h15M2 21l3-3 3 3M22 21l3-3 3 3M42 21l3-3 3 3"/><path d="M9 32h48" stroke-dasharray="3 3"/>')}
        ${choice('stacked', '상하 2단', '<path d="M12 6v22h44M12 36v22h44M9 9l3-3 3 3M9 39l3-3 3 3"/><path d="M34 14v40" stroke-dasharray="3 3"/>')}
        ${choice('stacked3', '상하 3단', '<path d="M12 4v15h44M12 25v15h44M12 46v15h44M9 7l3-3 3 3M9 28l3-3 3 3M9 49l3-3 3 3"/><path d="M34 10v51" stroke-dasharray="3 3"/>')}
        ${choice('grid', '2×2', '<path d="M8 6v22h22M36 6v22h22M8 36v22h22M36 36v22h22M5 9l3-3 3 3M33 9l3-3 3 3M5 39l3-3 3 3M33 39l3-3 3 3"/><path d="M20 14v44M12 16h38" stroke-dasharray="3 3"/>')}
      </div>`;

/** The names on the axes, a row for each graph; src/axes.js shows the rows the sheet has. */
const axisNames = () => {
  const names = (name, y, x) => [y && { id: y, label: `${name}세로축 이름` }, x && { id: x, label: `${name}가로축 이름` }];
  return fieldTable({ id: 'axis-names', label: '축 이름', columns: ['세로축 이름', '가로축 이름'], placeholder: '없음', rows: [
    { id: 'main-axes', labelId: 'main-axes-label', label: '', fields: names('', 'vertical-axis-name', 'horizontal-axis-name') },
    { id: 'face-settings', labelId: 'face-axes-label', label: '왼쪽', hidden: true, fields: names('맞은편 ', null, 'face-axis-name') },
    ...['middle', 'right', 'lower', 'lower-right'].map(key => ({ data: { 'panel-axes': key }, label: PANEL_NAMES[key], hidden: true, fields: names(`${PANEL_NAMES[key]} `, `${key}-axis-y`, `${key}-axis-x`) })),
    { id: 'box-axes', label: 'B', hidden: true, fields: names('B ', 'box-axis-y', 'box-axis-x') },
  ] });
};

// Nothing selected: the sheet itself.
const graphInspector = () => `
        <section id="graph-panel" class="panel-group" aria-label="그래프 설정">
          ${disclosure({ id: 'graph-kinds', label: '종류', valueId: 'graph-kind', body: graphKinds() })}
          ${axisNames()}
          <div id="edgeworth-settings" class="panel-stack" hidden>
            ${numberField({ id: 'box-width', label: '가로 총량', min: 1, max: 100, step: 0.5 })}
            ${numberField({ id: 'box-height', label: '세로 총량', min: 1, max: 100, step: 0.5 })}
          </div>
          ${switchField({ id: 'grid-toggle', label: '모눈 보기' })}
          ${disclosure({ id: 'graph-details', body: `<div id="panel-settings" class="panel-stack" hidden>
            <div id="lower-height-setting" class="panel-stack" hidden>${numberField({ id: 'lower-height', label: '아래 그래프 높이', min: 2, max: 40, step: 0.5 })}</div>
            <div id="left-width-setting" class="panel-stack" hidden>${numberField({ id: 'left-width', label: '왼쪽 그래프 너비', min: 2, max: 40, step: 0.5 })}</div>
          </div>
          ${selectField({ id: 'diagram-x-direction', label: '가로축 방향', options: [['right', '오른쪽 →'], ['left', '왼쪽 ←']] })}
          ${selectField({ id: 'diagram-y-direction', label: '세로축 방향', options: [['up', '위쪽 ↑'], ['down', '아래쪽 ↓']] })}
          ${switchField({ id: 'axis-gap-toggle', label: '축에서 선 띄우기', controls: 'axis-gap-settings' })}
          <div id="axis-gap-settings" hidden>
            ${rangeField({ id: 'axis-gap-slider', label: '간격', min: 0.25, max: 2, step: 0.05, value: 0.75, outputId: 'axis-gap-value', output: '0.75', ariaLabel: '축과 선 사이 간격' })}
          </div>` })}
        </section>`;

// Always at the foot of the panel, so a row stays under the pointer whatever is chosen.
const objectPanel = () => `
      <section id="object-panel" class="object-section" aria-labelledby="object-title" hidden>
        <div class="object-heading"><h3 id="object-title" class="section-title">그린 것 <span id="object-count" class="count">0</span></h3>${iconButton({ id: 'add-group', icon: icon('folder'), label: '빈 묶음 추가' })}<div id="object-root-drop" class="root-drop-zone" hidden>묶음 밖으로 빼기</div></div>
        <div id="object-list" class="object-list" role="tree" aria-multiselectable="true" aria-labelledby="object-title"></div>
      </section>`;

/** The right side: the settings of what is being worked on, and under them the list of what is drawn. */
const sidePanel = () => `
    <aside id="side-panel" class="side-panel" aria-labelledby="inspector-title">
      <div id="panel-now" class="panel-now">
      <h2 id="inspector-title" class="panel-title">그래프</h2>
      <p id="tool-guide" class="tool-guide"></p>${graphInspector()}${toolOptions()}
      <div id="selection-bar" class="panel-group" hidden>${multiInspector()}${selectionInspector()}</div>
      </div>${objectPanel()}
    </aside>`;

const viewBar = () => `
      <div class="view-bar">
        ${hintBar({ id: 'canvas-hint' })}${keyRow({ className: 'view-keys', items: [['Ctrl+휠', '확대·축소'], ['휠 클릭+끌기', '확대한 화면 옮기기']] })}
        <div id="zoom-controls" class="zoom-controls" role="group" aria-label="확대·축소">
          ${iconButton({ id: 'zoom-out', icon: icon('minus'), label: '축소', title: `축소 (${commandKey('zoomOut')})` })}${button({ id: 'zoom-reset', label: '100%', variant: 'ghost', labelId: 'zoom-level', title: `화면에 맞추기 (${commandKey('zoomFit')})`, disabled: true, className: 'zoom-reset' })}${iconButton({ id: 'zoom-in', icon: icon('plus'), label: '확대', title: `확대 (${commandKey('zoomIn')})` })}
        </div>
      </div>`;

const dialogs = () => `
  <dialog id="json-dialog" class="dialog json-dialog" aria-labelledby="json-title">
    <div class="dialog-heading"><h2 id="json-title">JSON으로 내보내기</h2>${iconButton({ id: 'close-json', icon: icon('close'), label: 'JSON 닫기' })}</div>
    <div class="json-gist"><span id="json-picture" class="drawing-picture"></span><div><strong id="json-name" class="json-name"></strong><p id="json-summary" class="empty-state"></p></div></div>
    <textarea id="json-output" class="code-output" aria-label="JSON 출력" readonly spellcheck="false"></textarea>
    <div class="dialog-footer"><span class="footer-spacer"></span>${button({ id: 'save-json', label: '파일로 저장' })}${button({ id: 'copy-json', label: '복사', variant: 'primary' })}</div>
  </dialog>
  <dialog id="ai-dialog" class="dialog json-dialog" aria-labelledby="ai-title">
    <div class="dialog-heading"><h2 id="ai-title">JSON으로 입력하기</h2>${iconButton({ id: 'close-ai', icon: icon('close'), label: 'JSON으로 입력하기 닫기' })}</div>
    ${steps([
      { text: '설명문을 AI에게 보냅니다', action: button({ id: 'copy-ai-guide', label: '설명문 복사', variant: 'primary' }) },
      { text: 'AI가 준 코드를 붙여 넣습니다', body: `<textarea id="ai-answer" class="code-output" aria-label="AI가 준 코드" spellcheck="false"></textarea>${hint('', { id: 'ai-problem', live: true })}` },
    ])}
    <div class="dialog-footer"><span class="footer-spacer"></span>${button({ id: 'draw-ai-answer', label: '그리기', disabled: true })}</div>
  </dialog>`;

/** Tools along the top, the sheet of paper in the middle, settings on the right. */
export function appShell() {
  return `
  <main class="app-layout">${documentBar()}
    <section class="workspace" aria-label="그래프">
      <div class="canvas-area"><div class="canvas-scroll"><div class="canvas-card"><div class="diagram-grid" id="graph"></div></div></div></div>${viewBar()}
    </section>${sidePanel()}
  </main>${dialogs()}
  ${menu({ id: 'context-menu', label: '도형 메뉴' })}${tooltip({ id: 'tooltip' })}
  <div id="toast" class="toast" role="status" popover="manual"><span class="toast-text"></span>${button({ id: 'toast-action', label: '되돌리기', variant: 'ghost', size: 'sm', hidden: true })}</div>`;
}
