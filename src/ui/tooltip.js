// The one tooltip: what a control is called and the key that does the same. Controls carry the words in
// data-tip and data-tip-keys (written by ui/controls.js); nothing else shows a tooltip of its own.
const DELAY = 500, NEAR = 400, GAP = 6, MARGIN = 4;

export function mountTooltip(root) {
  const box = root.querySelector('#tooltip'), text = box.querySelector('.tooltip-text'), keys = box.querySelector('.tooltip-keys');
  let owner = null, timer = null, closedAt = -Infinity;
  const isOpen = () => box.matches(':popover-open');
  function hide() {
    clearTimeout(timer); timer = null; owner = null;
    if (isOpen()) { box.hidePopover(); closedAt = performance.now(); }
  }
  function show() {
    timer = null;
    if (!owner?.isConnected) { owner = null; return; }
    text.textContent = owner.dataset.tip;
    keys.replaceChildren(...(owner.dataset.tipKeys ?? '').split(/, | \/ /).filter(Boolean).map(key => {
      const cap = document.createElement('kbd'); cap.className = 'kbd'; cap.textContent = key; return cap;
    }));
    if (!isOpen()) box.showPopover();
    const at = owner.getBoundingClientRect(), { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(MARGIN, Math.min(at.left + (at.width - width) / 2, innerWidth - width - MARGIN))}px`;
    box.style.top = `${at.bottom + GAP + height > innerHeight - MARGIN ? at.top - GAP - height : at.bottom + GAP}px`;
  }
  /** Wait a moment before the first one; the next control along answers at once. */
  function aim(target, wait = DELAY) {
    if (target === owner) return;
    const follows = isOpen() || performance.now() - closedAt < NEAR;
    hide();
    if (!target) return;
    owner = target; timer = setTimeout(show, follows ? 0 : wait);
  }
  root.addEventListener('pointerover', event => { if (event.pointerType !== 'touch') aim(event.buttons ? null : event.target.closest('[data-tip]')); });
  root.addEventListener('focusin', event => aim(event.target.matches(':focus-visible') ? event.target.closest('[data-tip]') : null));
  root.addEventListener('focusout', hide);
  document.documentElement.addEventListener('pointerleave', hide);
  // Using the control, or anything else, answers the question.
  for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, event => { if (type !== 'keydown' || event.key !== 'Tab') hide(); }, { capture: true, passive: true });
  return hide;
}
