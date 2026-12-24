import { objectModel } from './models/objects.js';
import { DUPLICATABLE_TYPES } from './models/object-types.js';
import { MovableObject } from './models/graph-object.js';

export const DUPLICATABLE = DUPLICATABLE_TYPES;

/**
 * How far to shift a copied set so it does not lie on a shape of the same geometry: the first
 * free multiple of the reference shape's nearby offset. `firstStep: 0` lets a paste keep the
 * original place when nothing is there (after a cut, or in another graph).
 */
export function nearbyDelta(copies,objects,sourceId,{firstStep=1}={}) {
  const reference=copies.find(copy=>copy.id===sourceId && copy.anchor) ?? copies.find(copy=>copy.anchor);
  if (!reference) return {x:0,y:0};
  const offset=objectModel(reference).nearbyOffset();
  for (let step=firstStep;step<=objects.length+1;step++) {
    const delta={x:offset.x*step,y:offset.y*step},candidate=step?objectModel(reference).translate(delta):reference;
    if (!candidate) return null;
    if (!objects.some(object=>objectModel(candidate).sameGeometry(object))) return delta;
  }
  return null;
}

/** The copies moved by delta, or null when one of them cannot move that far. */
export function translateCopies(copies,delta) {
  const placed=copies.map(copy=>{
    const model=objectModel(copy);
    return model instanceof MovableObject && (delta.x||delta.y) ? model.translate(delta) : structuredClone(copy);
  });
  return placed.every(Boolean)?placed:null;
}

/** Keep a copied hierarchy together and leave room for repeated copies of one source. */
export function placeCopiesNearby(copies,objects,sourceId,options) {
  const delta=nearbyDelta(copies,objects,sourceId,options);
  return delta && translateCopies(copies,delta);
}

/**
 * The shapes a copy of `ids` takes along, in document order: each requested shape that can be
 * copied and, with includeChildren, every copyable shape nested under one (a set's members).
 */
export function copyClosure(objects,ids,{includeChildren=true}={}) {
  const selected=new Set(ids.filter(id=>objects.some(object=>object.id===id && DUPLICATABLE.includes(object.type))));
  for (let changed=includeChildren;changed;) {
    changed=false;
    for (const object of objects) if (!selected.has(object.id) && selected.has(object.parentId) && DUPLICATABLE.includes(object.type)) { selected.add(object.id); changed=true; }
  }
  return objects.filter(object=>selected.has(object.id));
}

/**
 * The copies of `sources` as they will be placed, without IDs or names fixed: the primary shape
 * takes the slope factor, then the whole set shifts beside the originals. { copies, delta } or null.
 * The preview under the pointer and the store's insert both use it, so the preview is the result.
 */
export function planCopies(sources,objects,{primaryId,slopeFactor=1,firstStep=1,keepNames=false}={}) {
  const prepared=sources.map(object=>prepareDuplicate(object,object.id===primaryId?{slopeFactor}:{}));
  if (!sources.length || prepared.some(result=>result.error || !result.object)) return null;
  const unplaced=prepared.map((result,index)=>keepNames?{...result.object,name:sources[index].name}:result.object);
  const delta=nearbyDelta(unplaced,objects,primaryId,{firstStep}), copies=delta && translateCopies(unplaced,delta);
  return copies ? {copies,delta} : null;
}

/** Why the slope of this shape cannot be doubled or halved; null when it can. */
export const slopeCopyError = object => object?.type !== 'line' ? '직선만 기울기를 바꿔 복제할 수 있습니다.' : object.slope ? null : '수평선과 수직선은 두 배로 할 기울기가 없습니다.';

/** What a copy of one shape would add now: { copies, primary } or null. */
export function duplicatePreview(objects,selectedId,{slopeFactor=1,includeChildren=true}={}) {
  const source=objects.find(object=>object.id===selectedId);
  if (prepareDuplicate(source,{slopeFactor}).error) return null;
  const sources=copyClosure(objects,[source.id],{includeChildren}), plan=planCopies(sources,objects,{primaryId:source.id,slopeFactor});
  return plan && {copies:plan.copies,primary:plan.copies[sources.indexOf(source)]};
}

/** Prepare a copy without changing the source or allocating IDs. */
export function prepareDuplicate(source, { slopeFactor = 1 } = {}) {
  if (!source || !DUPLICATABLE.includes(source.type)) return { error: '복제할 도형을 선택해 주세요.' };
  return objectModel(source).duplicate({ slopeFactor });
}
