// How the sheet is shown: its grid, and the size of the paper. As in other page editors the paper itself
// grows: Ctrl + wheel or a pinch zooms at the pointer, a plain wheel scrolls paper larger than the window,
// and 100% fits it in. None of it is part of the drawing.
import { PAPER_ZOOM_MAX, PAPER_ZOOM_MIN, paperZoomStep, wheelPaperZoom } from './graph/page.js';
import { openingView } from './graph/opening-view.js';
import { closureOf, selectedIdsOf } from './objects.js';

const HINT_MS = 1800;

export function mountViewControls(root, store) {
  const grid = root.querySelector('#grid-toggle'), level = root.querySelector('#zoom-level');
  const [out, reset, into] = ['zoom-out', 'zoom-reset', 'zoom-in'].map(id => root.querySelector(`#${id}`));
  const desk = root.querySelector('.canvas-scroll'), paper = desk.querySelector('.canvas-card');
  let zoom = 1, selection = '';

  // Letters being typed stand over the paper and would stay behind.
  const finishTyping = () => { if (document.activeElement?.matches('.inline-text')) document.activeElement.blur(); };
  /** Show the paper at `next` with the spot under the screen point `at` kept there. */
  function zoomTo(next, at) {
    if (next === zoom) return;
    finishTyping();
    const before = paper.getBoundingClientRect(), x = (at.x - before.left) / before.width, y = (at.y - before.top) / before.height;
    store.setView({ paperZoom: next }); // The subscriber below sizes the paper.
    const after = paper.getBoundingClientRect();
    desk.scrollLeft += after.left + x * after.width - at.x;
    desk.scrollTop += after.top + y * after.height - at.y;
  }
  const middle = () => { const { left, top, width, height } = desk.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; };
  const commands = {
    zoomIn: () => zoomTo(paperZoomStep(zoom, 1), middle()),
    zoomOut: () => zoomTo(paperZoomStep(zoom, -1), middle()),
    zoomFit: () => { finishTyping(); store.setView({ ...openingView(store.getState()), paperZoom: 1 }); },
  };
  into.addEventListener('click', commands.zoomIn);
  out.addEventListener('click', commands.zoomOut);
  reset.addEventListener('click', commands.zoomFit);
  const onCommand = event => commands[event.detail]?.();
  document.addEventListener('view-command', onCommand);

  // A plain wheel over paper that fits has nothing to scroll: the bar below then names the key that zooms.
  let timer = null;
  const tellKey = () => {
    clearTimeout(timer);
    desk.dispatchEvent(new CustomEvent('canvas-hint', { bubbles: true, detail: { wheel: true } }));
    timer = setTimeout(() => desk.dispatchEvent(new CustomEvent('canvas-hint', { bubbles: true, detail: { wheel: false } })), HINT_MS);
  };
  root.querySelector('.workspace').addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey) { if (zoom <= 1) tellKey(); return; }
    event.preventDefault(); // Else the browser enlarges the whole app.
    if (!event.deltaY || desk.querySelector('.is-panning')) return;
    zoomTo(wheelPaperZoom(zoom, event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1)), { x: event.clientX, y: event.clientY });
  }, { passive: false });
  desk.addEventListener('scroll', finishTyping);
  grid.addEventListener('change', () => store.update({ showGrid: grid.checked }));

  /** Shapes chosen or made elsewhere (the list, a menu, a copy) come into sight on enlarged paper. */
  function reveal(state) {
    const ids = closureOf(state, selectedIdsOf(state)), view = desk.getBoundingClientRect();
    const boxes = [...desk.querySelectorAll('.line-hit, .point-hit, .text-hit, .plotted-fill')].filter(node => ids.has(node.dataset.id)).map(node => node.getBoundingClientRect());
    if (!boxes.length || boxes.some(box => box.right > view.left && box.left < view.right && box.bottom > view.top && box.top < view.bottom)) return;
    const [box] = boxes, center = middle();
    desk.scrollLeft += box.left + box.width / 2 - center.x;
    desk.scrollTop += box.top + box.height / 2 - center.y;
  }

  // Mounted after the canvas, so the shapes are drawn when this runs.
  const unsubscribe = store.subscribe(state => {
    const percent = `${Math.round(state.paperZoom * 100)}%`, chosen = selectedIdsOf(state).join();
    if (state.paperZoom !== zoom) {
      zoom = state.paperZoom;
      paper.style.setProperty('--paper-zoom', zoom);
      desk.classList.toggle('is-enlarged', zoom > 1);
      if (zoom <= 1) desk.scrollTo(0, 0);
    }
    if (chosen !== selection) { selection = chosen; if (chosen && zoom > 1) reveal(state); }
    grid.checked = state.showGrid;
    level.textContent = percent;
    // Usually the plain range; for a drawing far out, the one it opens with.
    const home = state.zoom === 1 && !state.pan.x && !state.pan.y || JSON.stringify(openingView(state)) === JSON.stringify({ zoom: state.zoom, pan: state.pan });
    reset.disabled = zoom === 1 && home;
    reset.setAttribute('aria-label', `배율 ${percent}, 화면에 맞추기`);
    out.disabled = zoom <= PAPER_ZOOM_MIN; into.disabled = zoom >= PAPER_ZOOM_MAX;
  });
  return () => { unsubscribe(); clearTimeout(timer); document.removeEventListener('view-command', onCommand); };
}
