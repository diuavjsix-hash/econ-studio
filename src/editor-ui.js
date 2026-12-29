import { objectsOf, OBJECT_LABELS, selectedIdsOf } from './objects.js';
import { TOOL_MODES, toolModeOf, SUM_LABELS } from './tool-modes.js';
import { DUPLICATABLE_TYPES } from './models/object-types.js';
import { CURVE_FAMILIES } from './models/curve-families.js';

/** What a shape is called at the top of its settings. */
const kindOf = object => object.type === 'sum' ? SUM_LABELS[object.direction] : object.type === 'curve' ? CURVE_FAMILIES[object.family]?.metadata.label ?? '곡선' : { sketch: '곡선', group: '묶음', fill: '칠한 구역' }[object.type] ?? OBJECT_LABELS[object.type];

/** One task decides what the side panel shows; opening it never changes the document. What the pointer does next is said by src/hints.js. */
export function editorContext(state) {
  const object=objectsOf(state).find(object=>object.id===state.selectedId);
  const tool=TOOL_MODES[toolModeOf(state)];
  if (tool?.context) return {kind:tool.kind,...tool.context(state)};
  if (selectedIdsOf(state).length>1) return {kind:'multiple',title:`${selectedIdsOf(state).length}개 선택`};
  if (object) return {kind:'selection',title:kindOf(object),object};
  return {kind:'empty',title:'그래프'};
}

export function mountEditorUI(root,store) {
  const find=id=>root.querySelector(`#${id}`);
  const kinds=find('graph-kinds'),panel=find('panel-now');
  find('finish-tool').addEventListener('click',()=>{store.setToolMode('hand');find('hand-tool').focus();});
  // The button in the bar brings the kinds of graph to the top of the panel, and a passing ring shows where they are.
  find('graph-settings-action').addEventListener('click',()=>{
    store.setToolMode('hand'); store.selectObject(null);
    kinds.open=true; panel.scrollTop=0;
    kinds.querySelector('[data-quadrants][aria-pressed=true]').focus({preventScroll:true});
    kinds.classList.remove('is-called'); void kinds.offsetWidth; kinds.classList.add('is-called');
  });
  kinds.addEventListener('animationend',()=>kinds.classList.remove('is-called'));
  // What is folded under a word near the foot of the panel comes into sight when it is opened.
  panel.addEventListener('toggle',({target})=>{if (target.open) target.scrollIntoView({block:'nearest'});},true);
  let shown='',blank=null;
  return store.subscribe(state=>{
    const context=editorContext(state),{kind}=context;
    find('inspector-title').textContent=context.title;
    for (const [id,own] of [['graph-panel','empty'],['creation-inspector','creation'],['operation-inspector','operation'],['selection-inspector','selection'],['multi-selection-inspector','multiple']]) find(id).hidden=kind!==own;
    find('tool-options').hidden=!['creation','operation'].includes(kind);
    find('selection-bar').hidden=!['selection','multiple'].includes(kind);
    // A sum and a painted region cannot be copied by themselves.
    const copyable=objectsOf(state).some(object=>selectedIdsOf(state).includes(object.id)&&DUPLICATABLE_TYPES.includes(object.type));
    for (const id of ['duplicate-object','duplicate-multiple']) find(id).hidden=!copyable;
    // The kinds lie open on a blank sheet, the one time most drawings need them, and fold once something is drawn.
    const empty=state.objectOrder.length===0;
    if (empty!==blank) { blank=empty; kinds.open=empty; }
    else if (!empty&&kind!=='empty') kinds.open=false;
    find('object-count').textContent=String(state.objectOrder.length);
    find('object-panel').hidden=empty;
    // Other settings start from their top.
    const next=`${kind}:${context.title}:${state.selectedId}`;
    if (next!==shown) { shown=next; panel.scrollTop=0; }
  });
}
