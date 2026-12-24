export function mountHandTool(root, store) {
  const button = root.querySelector('#hand-tool');
  button.addEventListener('click', () => store.setToolMode('hand'));
  // On the document: after a name is typed on the sheet, nothing in the app holds the focus.
  const onKey = event => {
    if (event.key !== 'Escape' || root.querySelector('dialog[open]')) return;
    if (store.getState().handSelected) store.selectObject(null);
    store.setToolMode('hand');
  };
  document.addEventListener('keydown', onKey);
  const unsubscribe = store.subscribe(({ handSelected }) => button.setAttribute('aria-pressed', String(handSelected)));
  return () => { unsubscribe(); document.removeEventListener('keydown', onKey); };
}
