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
  const dialog=find('graph-settings-dialog'),panel=find('side-panel');
  find('finish-tool').addEventListener('click',()=>{store.setToolMode('hand');find('hand-tool').focus();});
  find('graph-settings-action').addEventListener('click',()=>dialog.showModal());
  for (const id of ['close-graph-settings','done-graph-settings']) find(id).addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>event.stopPropagation());
  // Its settings apply at once, so a press beside it is enough to leave.
  dialog.addEventListener('pointerdown',event=>{if (event.target===dialog) dialog.close();});
  let shown='';
  return store.subscribe(state=>{
    const context=editorContext(state),{kind}=context;
    find('inspector-title').textContent=context.title;
    for (const [id,own] of [['graph-panel','empty'],['creation-inspector','creation'],['operation-inspector','operation'],['selection-inspector','selection'],['multi-selection-inspector','multiple']]) find(id).hidden=kind!==own;
    find('tool-options').hidden=!['creation','operation'].includes(kind);
    find('selection-bar').hidden=!['selection','multiple'].includes(kind);
    // A sum and a painted region cannot be copied by themselves.
    const copyable=objectsOf(state).some(object=>selectedIdsOf(state).includes(object.id)&&DUPLICATABLE_TYPES.includes(object.type));
    for (const id of ['duplicate-object','duplicate-multiple']) find(id).hidden=!copyable;
    find('object-count').textContent=String(state.objectOrder.length);
    find('object-panel').hidden=state.objectOrder.length===0;
    // Other settings start from their top.
    const next=`${kind}:${context.title}:${state.selectedId}`;
    if (next!==shown) { shown=next; panel.scrollTop=0; }
  });
}
