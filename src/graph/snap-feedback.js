import { objectModelsOf } from '../models/objects.js';
import { toScreen } from './viewport.js';
import { pointCoordinatesLabel } from './point.js';
import { axisSegments } from './axes.js';
import { SVG_RENDERER } from './svg-renderer.js';

export const SNAP_MARKER = Object.freeze({ ring:11, core:5, gap:16, offset:28, padding:8 });
const node=(...args)=>SVG_RENDERER.element(...args);

/** Adapters pass geometry results here; no tool creates its own marker or wording. */
export function snapFeedbackModel(candidate,{coordinates=false,quadrantMode,sheet}={}) {
  if (!candidate?.point) return null;
  const kind=candidate.kind??'tangent';
  const ids=[...new Set([...(candidate.ids??[]),...(candidate.sourceId?[candidate.sourceId]:[])])];
  const label=candidate.label??(kind==='free'?'':kind==='tangent'?'접점 맞춤':kind==='kink'?'꺾임 맞춤':kind==='minimum'?'최저점 맞춤':kind==='endpoint'?'끝점 맞춤':kind==='point'?'점 맞춤':kind==='intersection'?'교점 맞춤'
    :kind==='intercept'?(candidate.axis==='origin'?'원점':['x','y'].includes(candidate.axis)?`${candidate.axis}절편`:'절편 맞춤'):ids.some(id=>id.startsWith('axis-'))?'축 맞춤':'선 맞춤');
  return {point:candidate.point,kind,ids,label,text:[label,coordinates?pointCoordinatesLabel(candidate.point,quadrantMode,sheet):''].filter(Boolean).join(' ')};
}

/** Same visible target geometry for every source of feedback, including flipped axes. */
export function snapFeedbackTargets(ids,state,viewport) {
  const selected=new Set(ids),targets=[],{bounds}=viewport;
  const path=(id,pieces,quadratic=false)=>{
    if (!pieces.length) return;
    const d=SVG_RENDERER.pathData(pieces,viewport,{quadratic,connect:false});
    targets.push({id,tag:'path',attributes:{d}});
  };
  for (const model of objectModelsOf(state)) if (selected.has(model.data.id)) {
    const object=model.data,geometry=model.highlightGeometry(bounds,state);
    if (geometry?.kind==='path') path(object.id,geometry.pieces,geometry.quadratic);
    else if (geometry?.kind==='point') {
      const screen=toScreen(geometry.point,viewport);
      targets.push({id:object.id,tag:'circle',attributes:{cx:screen.x,cy:screen.y,r:9}});
    }
  }
  for (const axis of axisSegments(state,bounds)) if (selected.has(axis.id)) path(axis.id,[axis.points]);
  return targets;
}

/** A single non-interactive overlay: source highlight, one marker, one bounded label. */
export function renderSnapFeedback(layer,candidate,{state,viewport,clipId,coordinates=false}={}) {
  layer.replaceChildren();
  const model=snapFeedbackModel(candidate,{coordinates,quadrantMode:state?.quadrantMode,sheet:state});
  if (!model) return;
  // Like the handles, the marker and its words keep their size on screen when the paper is enlarged.
  const {x,y}=toScreen(model.point,viewport),{width,height}=viewport,hand=1/(viewport.paperZoom??1);
  const {ring,core,gap,offset,padding}=Object.fromEntries(Object.entries(SNAP_MARKER).map(([key,value])=>[key,value*hand]));
  const root=node('g',{class:'snap-feedback','data-snap-kind':model.kind,'pointer-events':'none','aria-hidden':'true'});
  if (model.kind!=='free') {
    const targets=node('g',{class:'snap-feedback-target','clip-path':`url(#${clipId})`});
    for (const target of snapFeedbackTargets(model.ids,state,viewport)) targets.append(node(target.tag,{...target.attributes,'data-snap-source':target.id}));
    root.append(targets);
  }
  // A free pointer is the system crosshair itself: only its coordinates are drawn. The ring appears
  // only on a match, so a ring always means "this will land on something".
  if (model.kind!=='free') {
    const marker=node('g',{class:'snap-feedback-marker'});
    marker.append(node('circle',{cx:x,cy:y,r:ring,class:'snap-feedback-ring'}),node('circle',{cx:x,cy:y,r:core,class:'snap-feedback-core'}));
    root.append(marker);
  }
  const text=node('text',{x:x+gap,y:y+offset,class:'snap-feedback-label'},model.text);
  root.append(text);layer.append(root);
  const available=Math.max(1,width-2*padding),length=text.getComputedTextLength();
  if (length>available) {text.setAttribute('textLength',available);text.setAttribute('lengthAdjust','spacingAndGlyphs');}
  text.setAttribute('x',Math.max(padding,Math.min(width-Math.min(length,available)-padding,x+gap)));
  text.setAttribute('y',Math.max(16*hand,Math.min(height-padding,y+offset>height-padding?y-18*hand:y+offset)));
}
