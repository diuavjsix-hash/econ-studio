import { objectsOf } from '../objects.js';
import { distance, sketchKnotPatch, sketchShapeOf } from '../graph/sketch.js';
import { sketchFocusOf } from '../graph/sketch-view.js';

export function mountSketchTool(root, store) {
  const button=root.querySelector('#sketch-tool'), options=root.querySelector('#sketch-options'), settings=root.querySelector('#sketch-settings');
  const mode=root.querySelector('#sketch-mode');
  button.addEventListener('click',()=>store.toggleToolMode('sketch'));
  mode.addEventListener('change',()=>store.update({sketchMode:mode.value}));
  // The bend a single drag draws (graph/drag-curve.js).
  const shapes=root.querySelectorAll('[data-curve-shape]');
  for (const choice of shapes) choice.addEventListener('click',()=>store.update({curveShape:choice.dataset.curveShape}));
  const reachControls={};
  // The reach sliders edit the inner point whose handles show (the anchor, or a focused through point).
  const selectedSketch=()=>{const state=store.getState();return state.sketches.find(curve=>curve.id===state.selectedId);};
  for (const [id,key] of [['sketch-left','leftReach'],['sketch-right','rightReach']]) reachControls[key]=new RangeControl(root,id).bind(value=>{
    const curve=selectedSketch(),patch=curve&&sketchKnotPatch(curve,sketchFocusOf(curve,store.getState()),{[key]:value/100});
    if (patch) store.updateSelected(patch);
  });
  root.querySelector('#sketch-minimum').addEventListener('change',event=>store.updateSelected({showMinimum:event.target.checked}));
  root.querySelector('#point-through-line').addEventListener('click',()=>{
    const state=store.getState(),point=state.points.find(point=>point.id===state.selectedId);
    // On a curve-curve contact the new line starts along the shared tangent.
    const contact=point&&contactTangentSlope(state,pageViewport(state).bounds,point.anchor);
    store.lineThroughSelectedPoint({follow:root.querySelector('#point-line-follow').checked,...(contact?{slope:contact.slope}:{})});
  });
  root.querySelector('#detach-binding').addEventListener('click',()=>store.detachSelected());
  for (const button of root.querySelectorAll('[data-sketch-shape]')) button.addEventListener('click',()=>{
    const state=store.getState(), curve=state.sketches.find(curve=>curve.id===state.selectedId);
    if (!curve || curve.binding || curve.through?.length) return;
    const shape=button.dataset.sketchShape, a=curve.anchor;
    const width=Math.max(0.5,(distance(curve.start,a)+distance(curve.end,a))/2), height=width*0.6;
    const vertical=['left','right'].includes(shape), sign=['cup','left'].includes(shape)?1:-1;
    store.updateSelected(vertical ? {start:{x:a.x+sign*height,y:a.y-width},end:{x:a.x+sign*height,y:a.y+width},tangent:{x:0,y:1}}
      : {start:{x:a.x-width,y:a.y+sign*height},end:{x:a.x+width,y:a.y+sign*height},tangent:{x:1,y:0}});
  });
  return store.subscribe(state=>{
    options.hidden=!state.sketchSelected;
    button.setAttribute('aria-pressed',String(state.sketchSelected)); button.setAttribute('aria-expanded',String(state.sketchSelected)); mode.value=state.sketchMode;
    for (const choice of shapes) choice.setAttribute('aria-pressed',String(choice.dataset.curveShape===state.curveShape));
    const object=objectsOf(state).find(object=>object.id===state.selectedId), curve=object?.type==='sketch'?object:null;
    settings.hidden=!curve;
    root.querySelector('#binding-settings').hidden=!object?.binding;
    if (object?.binding) {
      const source=objectsOf(state).find(source=>source.id===object.binding.sourceId);
      const label={tangent:'접점 유지','through-point':'점 따라가기'}[object.binding.kind];
      root.querySelector('#binding-description').textContent=`${label} · ${source?.name ?? ''}`;
    }
    if (!curve) return;
    root.querySelector('#sketch-minimum').checked=Boolean(curve.showMinimum);
    const focus=sketchFocusOf(curve,state),knot=focus==='anchor'?curve:curve.through.find(point=>`through:${point.id}`===focus);
    reachControls.leftReach.setValue(Math.round(knot.leftReach*100)); reachControls.rightReach.setValue(Math.round(knot.rightReach*100));
    // A preset reshapes start, anchor and end only; with through points it is off.
    // The button of the shape the curve has now is pressed, however the curve was drawn.
    const shape=sketchShapeOf(curve);
    for (const button of root.querySelectorAll('[data-sketch-shape]')) {
      button.disabled=Boolean(curve.binding||curve.through?.length);
      button.setAttribute('aria-pressed',String(button.dataset.sketchShape===shape));
    }
  });
}
import { RangeControl } from '../ui/controls.js';
import { pageViewport } from '../graph/page.js';
import { contactTangentSlope } from '../graph/curve-contacts.js';
