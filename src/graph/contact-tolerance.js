/**
 * When two strokes count as touching. A saved file keeps 6 decimals, so a contact read back from it
 * is a hair apart or a hair overlapped; both are still the one contact the magnet made.
 * Both distances are mathematical and scale with the area looked at, far below a visible width.
 */
const size = bounds => Math.max(1, bounds.xMax - bounds.xMin, bounds.yMax - bounds.yMin);
/** Strokes with one direction this close to each other touch. */
export const contactGap = bounds => 1e-6 * size(bounds);
/** The two crossings of such an overlap, or a second reading of the contact, lie within this of it. */
export const contactReach = bounds => 5e-3 * size(bounds);
/** ...and cut at an angle below this (sine). A steeper crossing beside a contact is a crossing of its own. */
export const CONTACT_SINE = 0.02;
