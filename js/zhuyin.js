// 注音工具：清理、檢查、方塊預覽、注音鍵盤
import { h } from './common.js';

export const ZHUYIN = [...'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙㄧㄨㄩㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ'];
export const MIN = 2;
export const MAX = 12;
const SET = new Set(ZHUYIN);

/** 去掉空白與聲調（ˉˊˇˋ˙） */
export const clean = (s) => String(s ?? '').normalize('NFC').replace(/[\sˉˊˇˋ˙]/gu, '');
export const chars = (s) => [...clean(s)];
export const invalid = (s) => [...new Set(chars(s).filter((c) => !SET.has(c)))];

export function check(s) {
  const c = chars(s);
  if (!c.length) return '請輸入 2～12 個注音';
  const bad = invalid(s);
  if (bad.length) return `只能輸入注音符號（ㄅ～ㄩ），請移除「${bad.slice(0, 3).join('、')}」`;
  if (c.length < MIN) return `注音至少要 ${MIN} 個（禮物名稱通常有 2 個字以上）`;
  if (c.length > MAX) return `注音最多 ${MAX} 個，目前有 ${c.length} 個`;
  return '';
}

/** 把注音畫成一格一格的方塊 */
export function renderTiles(list, wish, { highlightLast = false } = {}) {
  const c = chars(wish);
  list.replaceChildren();
  if (!c.length) {
    list.removeAttribute('aria-label');
    return;
  }
  c.forEach((ch, i) => {
    const bad = !SET.has(ch);
    list.append(h('li', { class: `tile${highlightLast && i === c.length - 1 ? ' new' : ''}${bad ? ' bad' : ''}`, text: ch }));
  });
  list.setAttribute('aria-label', `共 ${c.length} 個注音：${c.join(' ')}`);
}

/** 建立注音鍵盤（真正的按鈕，可用鍵盤操作） */
export function buildPad(container, { onKey, onBackspace, onClear, onExample }) {
  container.replaceChildren();
  for (const z of ZHUYIN) {
    container.append(h('button', { type: 'button', 'aria-label': `輸入 ${z}`, onclick: () => onKey(z) }, z));
  }
  container.append(
    h('button', { type: 'button', class: 'k', onclick: onExample }, '範例'),
    h('button', { type: 'button', class: 'k', 'aria-label': '刪除最後一個注音', onclick: onBackspace }, '⌫ 刪除'),
    h('button', { type: 'button', class: 'k', onclick: onClear }, '清除'),
  );
}

/** 把注音插入輸入框游標位置 */
export function insertAtCursor(input, text) {
  const v = input.value;
  const start = input.selectionStart ?? v.length;
  const end = input.selectionEnd ?? v.length;
  input.value = v.slice(0, start) + text + v.slice(end);
  const pos = start + text.length;
  try { input.setSelectionRange(pos, pos); } catch { /* 部分瀏覽器不支援 */ }
}

export function backspaceAtCursor(input) {
  const v = input.value;
  const start = input.selectionStart ?? v.length;
  const end = input.selectionEnd ?? v.length;
  if (start !== end) {
    input.value = v.slice(0, start) + v.slice(end);
    try { input.setSelectionRange(start, start); } catch { /* 略過 */ }
    return;
  }
  if (start === 0) return;
  const before = [...v.slice(0, start)];
  before.pop();
  const head = before.join('');
  input.value = head + v.slice(start);
  try { input.setSelectionRange(head.length, head.length); } catch { /* 略過 */ }
}
