// The drawings kept in this browser. Storage only: what is on screen and when it is written is
// decided by src/documents.js. The storage object is passed in, so tests use a plain one.

// The app's first name: changing these keys would hide every drawing already kept in a browser.
const INDEX = 'econ-studio/drawings', CURRENT = 'econ-studio/current', PREFIX = 'econ-studio/drawing/';
export const drawingKey = id => `${PREFIX}${id}`;
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Reads never throw; a write that fails (storage off or full) throws, so the caller can say so. */
export function createLibrary(storage, now = () => Date.now()) {
  const read = key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
  const entries = () => { const index = read(INDEX); return Array.isArray(index) ? index.filter(entry => typeof entry?.id === 'string') : []; };
  const writeIndex = list => storage.setItem(INDEX, JSON.stringify(list));
  return {
    newId,
    /** { id, name, updatedAt }, the latest first. */
    list: () => entries().sort((a, b) => b.updatedAt - a.updatedAt),
    /** The stored document, or null when it is missing or unreadable. */
    open(id) { const document = read(drawingKey(id)); return Array.isArray(document?.diagrams) ? document : null; },
    save(id, document, name = '') {
      storage.setItem(drawingKey(id), JSON.stringify(document));
      writeIndex([...entries().filter(entry => entry.id !== id), { id, name, updatedAt: now() }]);
    },
    remove(id) { writeIndex(entries().filter(entry => entry.id !== id)); storage.removeItem(drawingKey(id)); },
    get current() { const id = read(CURRENT); return typeof id === 'string' ? id : null; },
    set current(id) { storage.setItem(CURRENT, JSON.stringify(id)); },
  };
}
