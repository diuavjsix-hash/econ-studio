// The dialog that hands the format to an AI assistant and takes its answer back. Pasting the answer
// draws it at once; the button is for text typed or edited by hand.
import { GUIDE } from './guide.js';
import { drawingFromText, problemReport } from './build.js';
import { ImportError } from '../import.js';

/** `draw(document)` shows the drawing as a new one. */
export function mountAiDialog(root, { draw, toast }) {
  const dialog = root.querySelector('#ai-dialog'), input = root.querySelector('#ai-answer'), note = root.querySelector('#ai-problem'), copy = root.querySelector('#copy-ai-guide');
  const say = message => { note.textContent = message; };
  async function write(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
  }
  function run() {
    if (input.value.trim().startsWith(GUIDE.slice(0, 40))) { say('설명문이 아니라 AI가 보낸 답을 붙여 넣어 주세요.'); return; }
    let made;
    try { made = drawingFromText(input.value); draw(made.document); }
    catch (error) { say(error instanceof ImportError ? error.message : '그림으로 바꾸지 못했습니다.'); return; }
    dialog.close();
    const { problems } = made;
    if (problems.length) toast(`${problems.length}개를 빼고 그렸습니다. ${problems[0].name}: ${problems[0].reason}`, { tone: 'warn', label: '이유 복사', run: async () => {
      toast(await write(problemReport(problems)) ? '복사했습니다. AI에게 붙여 넣으세요.' : '복사하지 못했습니다.');
    } });
  }
  copy.addEventListener('click', async () => {
    const done = await write(GUIDE);
    copy.querySelector('span').textContent = done ? '복사됨' : '복사하지 못했습니다';
    setTimeout(() => { copy.querySelector('span').textContent = '설명문 복사'; }, 1500);
  });
  input.addEventListener('input', event => { say(''); if (event.inputType === 'insertFromPaste') run(); });
  root.querySelector('#draw-ai-answer').addEventListener('click', run);
  root.querySelector('#close-ai').addEventListener('click', () => dialog.close());
  root.querySelector('#draw-with-ai').addEventListener('click', () => { input.value = ''; say(''); dialog.showModal(); });
}
