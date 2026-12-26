import { onLineExtent } from './line-extent.js';
import { projectOnLine, distance } from './sketch.js';
import { isLinePointVisible } from './display.js';
import { chooseSnapCandidate } from './snap-policy.js';
import { directionOf } from './math.js';
import { contactDirection } from './curve-contacts.js';

/** Third-click tangency keeps the existing line binding; only capture feedback is shared. */
export function snapSketchTangent(point, state, bounds, unit, { previous=null, altKey=false, enabled=true, directId=null }={}) {
  if (altKey) return null;
  const candidates = state.lines.filter(line => enabled || line.id === directId).map(line => {
    const projected = projectOnLine(point,line);
    return { ...projected, line, direction:directionOf(line.slope), kind:'tangent', key:`sketch-tangent:${line.id}`, ids:[line.id],
      distance:distance(projected.point,point)*unit };
  }).filter(candidate => isLinePointVisible(candidate.point,bounds,state) && onLineExtent(candidate.line,candidate.point,1e-7));
  return chooseSnapCandidate(candidates,previous);
}

/**
 * A click that landed on an existing contact joins it: the curve passes that very point in the
 * direction the others share there. A placed point on it is only passed, as any point is: a curve
 * through the marked optima of several graphs touches none of them.
 */
export function snapSketchContact(snap, state) {
  const direction=contactDirection(snap,state);
  return direction && { point:{...snap.point}, direction, kind:'tangent', ids:snap.ids, key:`contact:${snap.ids.join(',')}` };
}
