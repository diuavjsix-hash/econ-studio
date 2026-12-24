import { mountGraph } from './graph/canvas.js';
import { selectedIdsOf } from './objects.js';
import { toolModeFlags, toolModeOf } from './tool-modes.js';

export function diagramState(state, id) {
  const diagram = state.diagrams.find(d => d.id === id);
  const active = state.activeDiagramId === id;
  // Inactive diagrams show no tool mode, selection or editing handles. viewToolMode is the app's
  // tool even there, so hovering a shape in another graph shows what a click would do.
  return { ...state, ...diagram, ...toolModeFlags(active ? toolModeOf(state) : null), viewToolMode: toolModeOf(state),
    selectedIds: active ? selectedIdsOf(state) : [], selectedId: active ? state.selectedId : null };
}

export function mountWorkspace(root, store) {
  const grid = root.querySelector('#graph');
  const cards = new Map();
  const directionX = root.querySelector('#diagram-x-direction');
  const directionY = root.querySelector('#diagram-y-direction');
  directionX.addEventListener('change', () => store.updateDiagram({ flipX: directionX.value === 'left' }));
  directionY.addEventListener('change', () => store.updateDiagram({ flipY: directionY.value === 'down' }));

  const unsubscribe = store.subscribe(state => {
    for (const [index, diagram] of state.diagrams.entries()) {
      let card = cards.get(diagram.id);
      if (!card) {
        const element = document.createElement('section');
        element.className = 'diagram-card';
        element.dataset.diagramId = diagram.id;
        const graph = document.createElement('div'); graph.className = 'graph-container';
        element.append(graph); grid.append(element);
        const activate = () => store.selectDiagram(diagram.id);
        element.addEventListener('pointerdown', activate, true);
        element.addEventListener('keydown', activate, true);
        const scoped = {
          getState: () => diagramState(store.getState(), diagram.id),
          subscribe: listener => store.subscribe(snapshot => listener(diagramState(snapshot, diagram.id))),
          ...Object.fromEntries(['beginHistory', 'endHistory', 'addLine', 'addPoint', 'addSketch', 'addText', 'setToolMode', 'addFill', 'selectObject', 'selectObjects', 'updateSelected', 'recordSnaps', 'insertSketchPoint', 'removeSketchPoint', 'focusSketchPoint', 'pickOperand'].map(method => [method, (...args) => store[method](...args)])),
        };
        card = { element, dispose: mountGraph(graph, scoped, { page: true }) };
        cards.set(diagram.id, card);
      }
      const active = diagram.id === state.activeDiagramId;
      card.element.classList.toggle('is-active', active);
      card.element.setAttribute('aria-label', diagram.name || `그래프 ${index + 1}`);
    }
    const active = state.diagrams.find(d => d.id === state.activeDiagramId);
    directionX.value = active.flipX ? 'left' : 'right';
    directionY.value = active.flipY ? 'down' : 'up';
  });
  return () => { unsubscribe(); for (const card of cards.values()) card.dispose(); };
}
