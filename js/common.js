// 共用工具：API、台北時間、伺服器時鐘、本機保存、提示訊息
import { API_URL } from './config.js';
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.message || '發生錯誤，請稍後再試');
    this.status = status;
    this.code = data?.error || 'ERROR';
    this.data = data || {};
  }
  get network() { return this.status === 0; }
}

/**
 * 呼叫 Apps Script 後端。一律以 POST 送出 text/plain 的 JSON（避免跨網域預檢），
 * 後端無法設定 HTTP 狀態碼，所以成功與否看回應內容的 ok 與 status。
 */
export async function api(action, payload = {}, { timeout = 25000 } = {}) {
  if (!API_URL) throw new ApiError(0, { error: 'NO_BACKEND', message: '網站尚未設定後端網址，請通知主辦人' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action }),
      signal: ctrl.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'follow',
    });
    let data = null;
    let broken = false;
    try { data = await res.json(); } catch { data = null; broken = true; }
    if (!res.ok) throw new ApiError(res.status, data || { message: `伺服器回應 ${res.status}` });
    // 回應送到一半就斷線：結果不確定，當作連線中斷處理
    if (broken || data === null) throw new ApiError(0, { error: 'NETWORK', message: '連線在回應途中中斷，無法確認是否送達' });
    if (data.ok === false) throw new ApiError(data.status || 500, data);
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, {
      error: 'NETWORK',
      message: err?.name === 'AbortError' ? '連線逾時，伺服器沒有及時回應' : '網路連線中斷，無法連到伺服器',
    });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 時間（一律以台北時間顯示） ----------
const TZ = 'Asia/Taipei';
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
function parts(ms) {
  const d = new Date(ms + 8 * 3600_000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), w: WEEK[d.getUTCDay()], h: d.getUTCHours(), mi: d.getUTCMinutes() };
}
const p2 = (n) => String(n).padStart(2, '0');
/** 12/11（五）12:00 */
export function fmtShort(ms) { const p = parts(ms); return `${p.mo}/${p.d}（${p.w}）${p2(p.h)}:${p2(p.mi)}`; }
/** 12/11（五） */
export function fmtDay(ms) { const p = parts(ms); return `${p.mo}/${p.d}（${p.w}）`; }
/** 16:00 */
export function fmtTime(ms) { const p = parts(ms); return `${p2(p.h)}:${p2(p.mi)}`; }
/** 2026/12/11 12:00 */
export function fmtFull(ms) { const p = parts(ms); return `${p.y}/${p.mo}/${p.d} ${p2(p.h)}:${p2(p.mi)}`; }
export { TZ };

/** 以伺服器時間為準的時鐘（避免使用者電腦時間不準） */
export class ServerClock {
  constructor(serverNow) { this.sync(serverNow); }
  sync(serverNow) { this.offset = Number(serverNow) - Date.now(); }
  now() { return Date.now() + this.offset; }
}

export function countdownParts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

export function phaseOf(now, t) {
  if (now <= t.deadline) return 'open';
  if (now < t.drawOpen) return 'closed';
  if (now < t.exchangeEnd) return 'draw';
  return 'ended';
}

// ---------- 本機保存（失敗時安靜略過） ----------
export const store = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
  del(key) { try { localStorage.removeItem(key); } catch { /* 略過 */ } },
};

export const savedCards = {
  list() { const v = store.get('xmas.cards', []); return Array.isArray(v) ? v.filter((c) => c && c.token) : []; },
  add(card) {
    const list = savedCards.list().filter((c) => c.token !== card.token);
    list.unshift({ token: card.token, nickname: card.nickname, savedAt: Date.now() });
    return store.set('xmas.cards', list.slice(0, 10));
  },
  remove(token) { store.set('xmas.cards', savedCards.list().filter((c) => c.token !== token)); },
};

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- DOM 小工具 ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
export function toast(msg) {
  let el = $('#toast');
  if (!el) {
    el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { readonly: true, class: 'sr-only' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

export function download(filename, content, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 產生行事曆檔（拆信時間＋現場交換） */
export function makeIcs({ times, cardUrl, location }) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const escIcs = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const ev = (uid, start, end, title, desc) => [
    'BEGIN:VEVENT', `UID:${uid}@ntust-xmas`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${escIcs(title)}`, `DESCRIPTION:${escIcs(desc)}`, location ? `LOCATION:${escIcs(location)}` : null,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${escIcs(title)}`, 'END:VALARM', 'END:VEVENT',
  ].filter(Boolean);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NTUST//Xmas Exchange 2026//ZH', 'CALSCALE:GREGORIAN',
    ...ev('draw-open', times.drawOpen, times.drawOpen + 30 * 60_000, 'NTUST｜聖誕交換大賞：拆信抽題', `打開你的願望卡拆信：${cardUrl}`),
    ...ev('exchange', times.exchangeStart, times.exchangeEnd, 'NTUST｜聖誕交換大賞：現場交換', `帶著 NT$300～500 的禮物到現場交換。願望卡：${cardUrl}`),
    'END:VCALENDAR',
  ].join('\r\n');
}

/** 測試模式的右下角標籤 */
export function testRibbon(status) {
  if (!status?.testMode || $('.test-ribbon')) return;
  const phaseName = { open: '報名中', closed: '已截止', draw: '拆信中', ended: '已結束' }[status.phase] || status.phase;
  document.body.append(h('a', { class: 'test-ribbon', href: 'test.html', title: '前往測試控制台' }, h('span', { class: 'tr-label', text: '測試模式 ·' }), h('b', { text: `${fmtShort(status.now)} ${phaseName}` })));
}

/** 下雪：在指定容器產生雪花（減少動態時改成靜止散佈） */
export function snow(container, count = 70) {
  if (!container) return;
  const still = reducedMotion();
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    const size = Math.random() * 4 + 1.5;
    s.className = size > 4.5 ? 'flake blur' : 'flake';
    s.style.setProperty('--s', `${size.toFixed(1)}px`);
    s.style.setProperty('--l', `${(Math.random() * 100).toFixed(2)}%`);
    s.style.setProperty('--o', (0.5 + Math.random() * 0.5).toFixed(2));
    s.style.setProperty('--d', `${(8 + Math.random() * 10).toFixed(1)}s`);
    s.style.setProperty('--delay', `${(-Math.random() * 18).toFixed(1)}s`);
    s.style.setProperty('--x', `${(Math.random() * 80 - 40).toFixed(0)}px`);
    if (still) s.style.setProperty('--t', `${(Math.random() * 92).toFixed(1)}%`);
    frag.append(s);
  }
  container.append(frag);
}

export function setBusy(btn, busy, busyLabel) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.dataset.label || btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), document.createTextNode(busyLabel));
  } else {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

/** 願望卡的完整網址（網站可能放在子資料夾，所以以目前頁面為基準） */
export function cardUrl(token) {
  return new URL(`card.html#${token}`, location.href).href;
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
