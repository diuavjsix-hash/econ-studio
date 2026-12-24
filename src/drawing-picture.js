// A stamp-sized picture of a saved drawing, for the list of drawings. The canvas itself draws it, off
// screen and from the stored document, so nothing extra is saved and older drawings have one too.
import { createStore } from './state.js';
import { mountGraph } from './graph/canvas.js';
import { openingView } from './graph/opening-view.js';
import { PAGE } from './graph/page.js';
import { SVG_RENDERER } from './graph/svg-renderer.js';

const POINT_RADIUS = 24; // Page units: a placed point would be a third of a pixel at this size.
const GEOMETRY = ['x1', 'y1', 'x2', 'y2', 'd', 'cx', 'cy'];

/** An SVG element with the axes, strokes, points and regions of a stored document, without letters. */
export function drawingPicture(document) {
  const store = createStore();
  store.loadDocument(document);
  store.setView(openingView(store.getState()));
  const box = globalThis.document.createElement('div'), picture = SVG_RENDERER.element('svg', { viewBox: `0 0 ${PAGE.width} ${PAGE.height}`, 'aria-hidden': 'true' });
  // In the page and as large as the sheet while it is drawn: the canvas measures its letters and draws nothing without a size.
  box.className = 'picture-easel'; box.style.width = `${PAGE.width}px`; box.style.height = `${PAGE.height}px`; globalThis.document.body.append(box);
  let dispose = null;
  try {
    dispose = mountGraph(box, store, { page: true });
    const add = (node, name, color, extra = {}) => {
      const copy = SVG_RENDERER.element(node.localName, { ...Object.fromEntries(GEOMETRY.filter(key => node.hasAttribute(key)).map(key => [key, node.getAttribute(key)])), class: name, ...extra });
      if (color) copy.style.setProperty('--line-color', color);
      picture.append(copy);
    };
    const own = (node, name) => node.closest(`[style*="${name}"]`)?.style.getPropertyValue(name);
    for (const node of box.querySelectorAll('.plotted-fill')) add(node, 'picture-fill', node.getAttribute('fill'), { 'fill-opacity': node.getAttribute('fill-opacity') ?? 1, 'fill-rule': 'evenodd' });
    for (const node of box.querySelectorAll('.graph-axes line')) add(node, 'picture-axis');
    for (const node of box.querySelectorAll('.plotted-line')) add(node, `picture-stroke${node.parentNode.classList.contains('is-dashed') ? ' is-dashed' : ''}`, own(node, '--line-color'));
    for (const node of box.querySelectorAll('.plotted-point')) add(node, 'picture-point', own(node, '--point-color'), { r: POINT_RADIUS });
    return picture;
  } finally { dispose?.(); box.remove(); }
}
