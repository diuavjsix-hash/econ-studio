// Which drawing is open, when it is saved, and the file and export menus. Every change is kept in
// this browser by itself; files are for moving a drawing elsewhere.
import { createLibrary, drawingKey } from './library.js';
import { DEFAULT_DIAGRAM_NAME } from './state.js';
import { exportJson } from './export.js';
import { parseDocument, ImportError } from './import.js';
import { svgImage, pngImage } from './image-export.js';
import { mountToast } from './ui/toast.js';
import { iconButton } from './ui/controls.js';
import { icon } from './ui/icons.js';
import { selectedIdsOf } from './objects.js';
import { openingView } from './graph/opening-view.js';
import { drawingPicture } from './drawing-picture.js';
import { withJosa } from './josa.js';
import { mountAiDialog } from './ai/dialog.js';

const SAVE_DELAY = 300;
export const UNTITLED = '제목 없는 그림';
const givenName = name => !name || name === DEFAULT_DIAGRAM_NAME ? '' : name;
/** A drawing's name as a file name: without the characters Windows refuses. */
export const fileName = (name, extension) => `${givenName(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '') || UNTITLED}.${extension}`;
/** When a drawing was last changed, as short as it can be said. */
export function savedAt(time, now = Date.now()) {
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}시간 전`;
  const date = new Date(time), sameYear = date.getFullYear() === new Date(now).getFullYear();
  return `${sameYear ? '' : `${date.getFullYear()}. `}${date.getMonth() + 1}. ${date.getDate()}.`;
}

/** Storage can be blocked altogether; the app then still draws, and says that nothing is kept. */
function browserStorage() { try { return window.localStorage; } catch { return { getItem: () => null, setItem() { throw Error('Storage is blocked'); }, removeItem() {} }; } }

export function mountDocuments(root, store) {
  const find = id => root.querySelector(`#${id}`), library = createLibrary(browserStorage()), toast = mountToast(root);
  const name = find('diagram-name'), fileMenu = find('file-menu'), exportMenu = find('export-menu'), drawings = find('drawing-list'), picker = find('open-file');
  let id, saved = '', timer = null, failed = false;

  const content = () => JSON.stringify(store.getDocument());
  const isBlank = () => { const state = store.getState(); return !state.objectOrder.length && !givenName(state.diagrams[0].name); };
  /** Write the open drawing now if it changed. A blank one that was never saved is not worth a place in the list. */
  function save() {
    clearTimeout(timer); timer = null;
    const next = content();
    if (next === saved) return !failed;
    if (isBlank() && !library.list().some(entry => entry.id === id)) { saved = next; return true; }
    try {
      library.save(id, store.getDocument(), givenName(store.getState().diagrams[0].name));
      library.current = id; saved = next; failed = false;
    } catch {
      if (!failed) toast('이 브라우저에 저장하지 못했습니다. 파일로 저장해 주세요.', { tone: 'warn' });
      failed = true;
    }
    return !failed;
  }
  /** Show a drawing; without a document, a blank one. */
  function show(nextId, document = null) {
    clearTimeout(timer); timer = null;
    store.loadDocument(document);
    store.setView(openingView(store.getState()));
    id = nextId; saved = content();
    try { library.current = id; } catch { /* save() reports it */ }
  }
  function open(nextId) {
    const document = library.open(nextId);
    if (!document) { toast('이 그림을 읽을 수 없습니다.', { tone: 'warn' }); return false; }
    try { show(nextId, document); return true; }
    catch { show(library.newId()); toast('이 그림을 읽을 수 없습니다.', { tone: 'warn' }); return false; }
  }
  const create = () => { save(); show(library.newId()); };
  /** A drawing from outside becomes one of this browser's own at once. */
  const receive = document => { save(); show(library.newId(), document); saved = ''; save(); };

  async function openFile(file) {
    if (!file) return;
    try {
      const { document, skipped } = parseDocument(await file.text());
      // A file without its own name is known by its file name.
      const [diagram] = document.diagrams;
      if (!givenName(diagram.name)) diagram.name = file.name.replace(/\.json$/i, '').slice(0, 80);
      receive(document);
      if (skipped) toast(`읽을 수 없는 도형 ${skipped}개를 빼고 열었습니다.`, { tone: 'warn' });
    } catch (error) {
      toast(error instanceof ImportError ? error.message : '파일을 열지 못했습니다.', { tone: 'warn' });
    }
  }
  function download(blob, extension) {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = fileName(store.getState().diagrams[0].name, extension);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  /** Runs `make` on the canvas as it looks with nothing selected, then selects the shapes again. */
  function picture(make) {
    const selected = selectedIdsOf(store.getState());
    store.selectObjects([]);
    // The copy of the canvas is taken before `make` first waits.
    const made = make(root.querySelector('.diagram-card.is-active .graph-svg'));
    if (selected.length) store.selectObjects(selected);
    return made;
  }
  async function copyImage() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture(pngImage) })]);
      toast('이미지를 복사했습니다.');
    } catch { toast('이미지를 복사하지 못했습니다. PNG로 저장해 주세요.', { tone: 'warn' }); }
  }
  const exportImage = (make, extension) => picture(make).then(blob => download(blob, extension), () => toast('이미지를 만들지 못했습니다.', { tone: 'warn' }));

  const COMMANDS = {
    new: create,
    open: () => picker.click(),
    ai: mountAiDialog(root, { draw: receive, toast }),
    save: () => { if (save()) toast('이 브라우저에 저장되어 있습니다.'); },
    download: () => download(new Blob([exportJson(store.getState())], { type: 'application/json' }), 'json'),
    png: () => exportImage(pngImage, 'png'),
    svg: () => exportImage(svgImage, 'svg'),
    copyImage,
  };
  for (const menu of [fileMenu, exportMenu]) menu.addEventListener('click', event => {
    const command = event.target.closest('[data-command]')?.dataset.command;
    if (!command) return;
    if (menu.matches(':popover-open')) menu.hidePopover();
    COMMANDS[command]?.(); // JSON has its own dialog in src/export.js.
  });
  const onCommand = event => COMMANDS[event.detail]?.();
  document.addEventListener('file-command', onCommand);
  picker.addEventListener('change', () => { openFile(picker.files[0]); picker.value = ''; });

  // Pictures of the listed drawings, made once for each saved state and one at a time, so the menu opens at once.
  const pictures = new Map();
  let listing = 0;
  async function drawPictures(places) {
    const turn = ++listing;
    for (const [key, place, target] of places) {
      if (!pictures.has(key)) {
        await new Promise(resolve => setTimeout(resolve));
        if (turn !== listing) return;
        let picture = null;
        try { const document = library.open(target); picture = document && drawingPicture(document); } catch { /* An unreadable drawing keeps an empty frame. */ }
        pictures.set(key, picture);
      }
      place.replaceChildren(...[pictures.get(key)].filter(Boolean));
    }
    const kept = new Set(places.map(([key]) => key));
    for (const key of pictures.keys()) if (!kept.has(key)) pictures.delete(key);
  }
  function listDrawings() {
    const entries = library.list(), places = [];
    drawings.replaceChildren(...entries.map(entry => {
      const row = document.createElement('div'), choose = document.createElement('button'), label = document.createElement('span'), time = document.createElement('span'), place = document.createElement('span');
      place.className = 'drawing-picture'; places.push([`${entry.id} ${entry.updatedAt}`, place, entry.id]);
      row.className = `drawing-row${entry.id === id ? ' is-current' : ''}`;
      choose.type = 'button'; choose.className = 'menu-item'; choose.dataset.openDrawing = entry.id;
      if (entry.id === id) choose.setAttribute('aria-current', 'true');
      label.className = 'menu-label'; label.textContent = entry.name || UNTITLED;
      time.className = 'menu-keys'; time.textContent = savedAt(entry.updatedAt);
      choose.append(place, label, time);
      row.append(choose);
      row.insertAdjacentHTML('beforeend', iconButton({ icon: icon('trash'), label: '그림 지우기', className: 'drawing-remove' }));
      return row;
    }));
    if (!entries.length) drawings.innerHTML = '<p class="empty-state menu-empty">아직 없습니다.</p>';
    drawPictures(places);
  }
  function remove(target) {
    save();
    const entry = library.list().find(item => item.id === target), document = library.open(target);
    if (!entry) return;
    library.remove(target);
    if (target === id) { const [next] = library.list(); if (!next || !open(next.id)) show(library.newId()); }
    listDrawings();
    toast(`${withJosa(`‘${entry.name || UNTITLED}’`, '을', '를')} 지웠습니다.`, document ? { label: '되돌리기', run: () => {
      try { library.save(target, document, entry.name); save(); open(target); } catch { toast('되돌리지 못했습니다.', { tone: 'warn' }); }
    } } : {});
  }
  fileMenu.addEventListener('beforetoggle', event => { if (event.newState === 'open') { save(); listDrawings(); } });
  drawings.addEventListener('click', event => {
    const row = event.target.closest('.drawing-row'), target = row?.querySelector('[data-open-drawing]').dataset.openDrawing;
    if (!target) return;
    if (event.target.closest('.drawing-remove')) { remove(target); return; }
    fileMenu.hidePopover();
    if (target !== id) { save(); open(target); }
  });

  // A drawing file dropped anywhere opens; the shape list's own drags carry no files.
  const hasFile = event => event.dataTransfer?.types.includes('Files');
  const allowDrop = event => { if (hasFile(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } };
  const drop = event => { if (hasFile(event)) { event.preventDefault(); openFile(event.dataTransfer.files[0]); } };
  window.addEventListener('dragover', allowDrop);
  window.addEventListener('drop', drop);

  name.addEventListener('input', () => store.updateDiagram({ name: name.value.trim() ? name.value : DEFAULT_DIAGRAM_NAME }));
  name.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.stopPropagation(); name.blur();
  });

  // The same drawing open in another tab follows it, unless this tab has changes of its own to write.
  const follow = event => {
    if (event.key !== drawingKey(id) || !event.newValue || timer !== null || content() !== saved) return;
    open(id);
  };
  window.addEventListener('storage', follow);
  const flush = () => save();
  window.addEventListener('pagehide', flush);
  const hidden = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', hidden);

  const last = library.current ?? library.list()[0]?.id;
  if (!last || !library.open(last) || !open(last)) show(library.newId());

  const unsubscribe = store.subscribe(state => {
    const shown = givenName(state.diagrams[0].name);
    if (name.value.trim() !== shown.trim()) name.value = shown;
    document.title = shown ? `${shown} · Econ Studio` : 'Econ Studio';
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY);
  });
  return () => {
    unsubscribe(); clearTimeout(timer);
    document.removeEventListener('file-command', onCommand); document.removeEventListener('visibilitychange', hidden);
    for (const [type, listener] of [['dragover', allowDrop], ['drop', drop], ['storage', follow], ['pagehide', flush]]) window.removeEventListener(type, listener);
  };
}
