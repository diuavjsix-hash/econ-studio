/** A short message at the bottom of the window, with an optional action: { label, run }. */
export function mountToast(root) {
  const box = root.querySelector('#toast'), text = box.querySelector('.toast-text'), action = root.querySelector('#toast-action');
  let timer, run = null;
  const hide = () => { clearTimeout(timer); run = null; if (box.matches(':popover-open')) box.hidePopover(); };
  action.addEventListener('click', () => { const next = run; hide(); next?.(); });
  return (message, { label, run: next = null, tone = 'info' } = {}) => {
    clearTimeout(timer);
    run = next;
    action.hidden = !next;
    if (label) action.querySelector('span').textContent = label;
    box.classList.toggle('is-warning', tone === 'warn');
    if (!box.matches(':popover-open')) box.showPopover();
    text.textContent = message;
    timer = setTimeout(hide, next || tone === 'warn' ? 7000 : 2600);
  };
}
