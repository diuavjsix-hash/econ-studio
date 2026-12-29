// What the user copies to an AI assistant before asking for a graph, in English whatever language they ask in. The example in it is drawn by the
// tests, and every word the format knows is read in src/ai/build.js and src/ai/layout.js.

export const EXAMPLE = Object.freeze({
  title: 'Deadweight loss of a monopoly', layout: 'single', axes: [['Q', 'P']],
  shapes: [
    { type: 'line', name: 'D', from: [0, 9], to: [9, 0] },
    { type: 'line', name: 'MR', from: [0, 9], to: [4.5, 0], color: 'blue' },
    { type: 'line', name: 'MC', from: [0, 1], to: [8, 9], color: 'red' },
    { type: 'point', name: 'E', at: { cross: ['MR', 'MC'] } },
    { type: 'point', name: 'M', at: { on: 'D', x: 'E' }, guides: ['Qᴹ', 'Pᴹ'] },
    { type: 'line', from: 'E', to: 'M', dashed: true },
    { type: 'fill', name: 'DWL', corners: ['M', 'E', { cross: ['D', 'MC'] }], color: 'red' },
  ],
});

/** One shape a line, so that the example reads like the answer it asks for. */
const exampleText = () => {
  const { shapes, ...head } = EXAMPLE;
  return `{\n${Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`).join('\n')}\n  "shapes": [\n${shapes.map(shape => `    ${JSON.stringify(shape)}`).join(',\n')}\n  ]\n}`;
};

export const GUIDE = `You write economics graphs as JSON for The Little Plotter, a graph drawing app. When I describe a graph or send a picture of one, reply with a single JSON object in the format below, inside one code block. Do not add any explanation.

[Whole drawing]
{"title": title, "layout": layout, "axes": [[horizontal axis, vertical axis], …], "shapes": [shape, …]}
layout
- "single": one graph
- "side", "side-3": 2 or 3 graphs side by side
- "stacked", "stacked-3": 2 or 3 graphs one above another
- "grid": 2×2
- "two-quadrants", "four-quadrants": one graph that also uses negative x, or negative x and y
- "back-to-back": 2 graphs back to back on a shared vertical axis. Write x as a positive number in both
- "box": an Edgeworth box. Also write "box": [total width, total height]. Graph 1 is measured from the origin of A, graph 2 from the origin of B
Write one pair in axes for each graph, in reading order from the top left.

[Coordinates]
- Every graph has its own origin at (0, 0). Normally use 0 to 10 both ways. If the problem gives numbers, use those numbers as they are; the app fits the scale.
- With several graphs, write "graph": 1, 2, … on every shape. A shape may refer by name to a shape in another graph.

[Positions] Do not work out intersections or tangency points yourself. Write them as relations and the app computes them exactly.
- [3, 5]: coordinates
- "E": the point named E
- ["E", 0]: the x of point E, and y = 0. Any number in a position may be replaced by another position
- {"cross": ["D", "S"]}: where two lines or curves intersect. The axes are "x-axis" and "y-axis". If they meet twice, choose with "near": [x, y]
- {"touch": ["IC", "BL"]}: where two lines or curves that are already tangent touch
- {"on": "D", "x": 4} or {"on": "D", "y": 4}: a point on a line or curve
- {"on": "TR", "parallelTo": "TC"}: the point of a curve where its slope equals the slope of that straight line
- {"lowest": "AC"}, {"highest": "TP"}: the lowest or highest point of a curve
- {"start": "D"}, {"end": "D"}: the two ends of a line or curve
- {"middle": [position, position, …]}: the center of several positions

[Shapes] Every shape has a "type". Put the label to show on the graph in "name". If it needs no label, leave "name" out, and write only an "id" if another shape has to refer to it.
1. "line": a straight line. Use one of these.
- "from": position, "to": position. With "extend": true it runs to the edges of the graph
- "x": 5 (vertical) or "y": 3 (horizontal)
- "through": position, with "slope": number or "parallelTo": name of a straight line
- "touch": name of a curve, with one of "at": position (the tangent at that point), "parallelTo": name of a straight line (the tangent parallel to it) or "through": position (the tangent that passes through it). "length": 3 draws it short
2. "curve": a curve.
- "points": [position, position, position, …], 3 to 6 of them in the order the curve passes. Always include its lowest or highest point if it has one. Where it is tangent to another line, put {"touch": name, "x": 4}
- or "family": one of "indifference" (indifference curves and isoquants), "hyperbola", "quasilinear", "substitutes", "complements", "ppc". Place it with "touch": name of the budget line and "x": 4 (tangent at x = 4), or with "through": position. For complements the position is the kink. A ppc may use "ends": [horizontal intercept, vertical intercept] instead
3. "point": a point. "at": position. For dotted lines to the axes, "guides": [label on the horizontal axis, label on the vertical axis] or true
4. "text": words. "text": the words, "at": the position of their left end
5. "fill": a colored area. "corners": [corner position, …] in order. "name" is the label inside it
Optional: "color": "black"|"blue"|"red"|"green"|"orange"|"purple"|"gray", "dashed": true, "bold": true

[Rules]
- Write the title and the words on the graph in the language I use in my request. Keep standard symbols such as D, S, MC and IS as they are.
- Write subscripts and symbols in Unicode: Q₁, P*, D′, π. A capital letter has no Unicode subscript, so write P_C
- Do not use the same name twice within one graph.
- Draw lines that meet well past their intersection, so that they clearly cross. For sf(k) and δk, which both start at the origin, choose numbers that make them meet again.
- Arrows, tables and axis ticks cannot be drawn, so leave them out.

[Example]
\`\`\`json
${exampleText()}
\`\`\`

Graph to draw: `;
