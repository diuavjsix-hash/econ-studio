import { objectModelsOf } from '../models/objects.js';
import { toScreen } from './viewport.js';
import { pointCoordinatesLabel } from './point.js';
import { axisSegments } from './axes.js';
import { SVG_RENDERER } from './svg-renderer.js';
import { placeNames, markSpots, sideOf } from './labels.js';

export const SNAP_MARKER = Object.freeze({ ring:11, core:5, gap:16, offset:28, padding:8, chip:24, clear:18, base:5 });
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

/**
 * A single non-interactive overlay: source highlight, one marker, one bounded label. The words of a match
 * stand on a dark chip on the clearest side of the marker: `obstacles` are the strokes and boxes to keep
 * off, as for the names (graph/labels.js), and `memory` keeps the side between moves, so the chip does not jump about.
 */
export function renderSnapFeedback(layer,candidate,{state,viewport,clipId,coordinates=false,obstacles,memory={}}={}) {
  layer.replaceChildren();
  const model=snapFeedbackModel(candidate,{coordinates,quadrantMode:state?.quadrantMode,sheet:state});
  if (!model) return;
  // Like the handles, the marker and its words keep their size on screen when the paper is enlarged.
  const {x,y}=toScreen(model.point,viewport),{width,height}=viewport,hand=1/(viewport.paperZoom??1);
  const {ring,core,gap,offset,padding,chip,clear,base}=Object.fromEntries(Object.entries(SNAP_MARKER).map(([key,value])=>[key,value*hand]));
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
  layer.append(root);
  if (!model.text) return;
  const text=node('text',{x:x+gap,y:y+offset,class:'snap-feedback-label'},model.text);
  root.append(text);
  const free=model.kind==='free',edge=free?padding:2*padding,available=Math.max(1,width-2*edge),length=text.getComputedTextLength(),shown=Math.min(length,available);
  if (length>available) {text.setAttribute('textLength',available);text.setAttribute('lengthAdjust','spacingAndGlyphs');}
  if (free) {
    text.setAttribute('x',Math.max(padding,Math.min(width-shown-padding,x+gap)));
    text.setAttribute('y',Math.max(16*hand,Math.min(height-padding,y+offset>height-padding?y-18*hand:y+offset)));
    return;
  }
  const size={width:shown+2*padding,height:chip},[spot]=placeNames([{size,spots:markSpots({x,y},size,clear,memory.side)}],viewport,obstacles?.());
  memory.side=sideOf({x,y},spot);
  text.setAttribute('x',spot.x-shown/2);text.setAttribute('y',spot.y+base);
  text.before(node('rect',{x:spot.x-size.width/2,y:spot.y-size.height/2,width:size.width,height:size.height,class:'snap-feedback-chip'}));
}
