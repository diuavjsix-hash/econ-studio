import { runCommand } from '../shortcuts.js';

export function mountSelectionTool(root,store) {
  for (const id of ['duplicate-object','duplicate-multiple']) root.querySelector(`#${id}`).addEventListener('click',()=>runCommand('duplicate',store));
  root.querySelector('#delete-multiple').addEventListener('click',()=>store.removeSelected());
  root.querySelector('#group-selection').addEventListener('click',()=>store.groupSelected());
  root.querySelector('#ungroup-selection').addEventListener('click',()=>store.ungroupSelected());
  const groupSettings=root.querySelector('#group-settings');
  return store.subscribe(state=>{
    groupSettings.hidden=!state.groups.some(item=>item.id===state.selectedId);
  });
}
