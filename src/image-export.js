// The drawing as a picture: the canvas SVG without its editing parts, with every style written on
// the elements so it looks the same outside the app.

const EDITING = '.line-hit, .point-hit, .text-hit, .text-selection, .selection-halo, .point-selection, .handle, .snap-feedback-layer, .selection-marquee, .operation-preview, .sketch-guide, [data-creation-layer], title';
const PAINT = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'paint-order'];
const TYPE = ['font-family', 'font-size', 'font-style', 'font-weight', 'font-synthesis', 'text-anchor', 'dominant-baseline'];
const PIXEL_RATIO = 2;
const NS = 'http://www.w3.org/2000/svg';

/** A stand-alone copy of the canvas SVG on white. Call it with nothing selected. */
function figure(svg) {
  const copy = svg.cloneNode(true), sources = [...svg.querySelectorAll('*')], copies = [...copy.querySelectorAll('*')];
  // The size of the page itself, so a picture is the same whatever window it was drawn in.
  const { width, height } = svg.viewBox.baseVal;
  copies.forEach((node, index) => {
    const computed = getComputedStyle(sources[index]);
    node.removeAttribute('style');
    for (const name of node.localName === 'text' ? [...PAINT, ...TYPE] : PAINT) node.style.setProperty(name, computed.getPropertyValue(name));
    for (const { name } of [...node.attributes]) if (/^(?:class|role|tabindex|aria-.*)$/.test(name)) node.removeAttribute(name);
  });
  copies.forEach((node, index) => { if (sources[index].matches(EDITING)) node.remove(); });
  for (const node of copies) for (const { name } of [...node.attributes]) if (name.startsWith('data-')) node.removeAttribute(name);
  for (const { name } of [...copy.attributes]) if (name !== 'viewBox') copy.removeAttribute(name);
  copy.setAttribute('xmlns', NS); copy.setAttribute('width', width); copy.setAttribute('height', height);
  const paper = document.createElementNS(NS, 'rect');
  for (const [name, value] of Object.entries({ width: '100%', height: '100%', fill: 'white' })) paper.setAttribute(name, value);
  copy.prepend(paper);
  return { copy, width, height };
}

const inRange = (code, ranges) => ranges.split(',').some(range => {
  const [from, to = from] = range.trim().replace(/^U\+/i, '').split('-').map(value => parseInt(value, 16));
  return code >= from && code <= to;
});
const dataUrl = async response => {
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:font/woff2;base64,${btoa(binary)}`;
};
/** The page's web fonts, only the pieces the labels use: a picture cannot load them by itself. */
async function fontFaces(copy) {
  const links = [...document.querySelectorAll('link[rel="stylesheet"][crossorigin], link[rel="stylesheet"][href*="fonts.googleapis.com"]')], labels = [...copy.querySelectorAll('text')];
  if (!links.length || !labels.length) return '';
  const used = new Set(labels.flatMap(label => [...label.textContent].map(letter => letter.codePointAt(0)))), families = labels.map(label => label.style.fontFamily).join();
  try {
    const signal = AbortSignal.timeout(4000);
    // Addresses inside a stylesheet are relative to it.
    const sheets = await Promise.all(links.map(async ({ href }) => (await (await fetch(href, { signal })).text()).replace(/url\(\s*['"]?([^)'"]+)['"]?\s*\)/g, (_, url) => `url(${new URL(url, href)})`)));
    const faces = (sheets.join('\n').match(/@font-face\s*{[^}]*}/g) ?? []).filter(face => {
      const family = /font-family:\s*['"]?([^;'"]+)/.exec(face)?.[1], ranges = /unicode-range:\s*([^;}]+)/.exec(face)?.[1];
      return family && families.includes(family) && (!ranges || [...used].some(code => inRange(code, ranges)));
    });
    return (await Promise.all(faces.map(async face => {
      const url = /url\(([^)]+)\)/.exec(face)?.[1].replace(/['"]/g, '');
      return url ? face.replace(/url\([^)]+\)/, `url(${await dataUrl(await fetch(url, { signal }))})`) : '';
    }))).join('\n');
  } catch { return ''; } // Offline: the picture uses the same fallback fonts as the screen.
}

async function render(svg) {
  const { copy, width, height } = figure(svg), faces = await fontFaces(copy);
  if (faces) { const style = document.createElementNS(NS, 'style'); style.textContent = faces; copy.prepend(style); }
  return { source: new XMLSerializer().serializeToString(copy), width, height };
}

/** The drawing as an SVG file. */
export async function svgImage(svg) { return new Blob([(await render(svg)).source], { type: 'image/svg+xml' }); }

/** The drawing as a PNG file at twice the size of the page. */
export async function pngImage(svg) {
  const { source, width, height } = await render(svg), url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * PIXEL_RATIO); canvas.height = Math.round(height * PIXEL_RATIO);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('PNG encoding failed')), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
