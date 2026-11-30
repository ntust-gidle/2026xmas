import { $, api, cardUrl, copyText, download, fmtShort, h, setBusy, testRibbon, toast } from './common.js';

let data = null;
let timer = null;
const TOKEN_KEY = 'xmas.adminToken';
const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
const setToken = (t) => { try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* 略過 */ } };

const PHASE = { open: '報名中', closed: '已截止・可修改願望', draw: '拆信中', ended: '活動已結束' };
const DRAW = { locked: '尚未開放', insufficient: '人數不足 2 人', ready: '已產生配對' };
const MAIL = { pending: ['待寄', 'warn'], sent: ['已寄出', 'ok'], failed: ['失敗', 'fail'] };

function showLogin() {
  setToken('');
  $('#loading').hidden = true;
  $('#dash').hidden = true;
  $('#logout').hidden = true;
  $('#login').hidden = false;
  clearInterval(timer);
  $('#password').focus();
}

async function load({ quiet = false } = {}) {
  try {
    if (!getToken()) return showLogin();
    data = await api('adminOverview', { adminToken: getToken() });
    $('#loading').hidden = true;
    $('#login').hidden = true;
    $('#dash').hidden = false;
    $('#logout').hidden = false;
    render();
    clearInterval(timer);
    timer = setInterval(() => load({ quiet: true }), 15_000);
  } catch (err) {
    if (err.status === 401) return showLogin();
    if (quiet) { $('#updated').textContent = `自動更新失敗：${err.message}`; return; }
    $('#loading').textContent = `${err.message}，請稍後重新整理。`;
    $('#loading').classList.remove('loading');
  }
}

function mailCell(r) {
  const td = h('td', { 'data-label': '信件', class: 'mail-cell' });
  const line = (label, m, kind) => {
    const row = h('div', { class: 'mail-line' }, h('span', { class: 'small' }, label));
    if (m) {
      const [txt, cls] = MAIL[m.status] || [m.status, ''];
      row.append(h('span', { class: `badge ${cls}`, text: m.attempts > 1 && m.status !== 'sent' ? `${txt}（試 ${m.attempts} 次）` : txt }));
    } else {
      row.append(h('span', { class: 'badge', text: '未寄' }));
    }
    const canResend = data.mailEnabled && (kind === 'confirm' || data.draw.state === 'ready');
    if (canResend) {
      row.append(h('button', {
        type: 'button', class: 'link-btn small', 'aria-label': `重寄 ${r.nickname} 的${label}`,
        onclick: (e) => resend(r.id, kind, e.currentTarget),
      }, '重寄'));
    }
    td.append(row);
    if (m?.status === 'failed' && m.error) td.append(h('span', { class: 'mail-err', text: m.error }));
  };
  line('報名信', r.mail.confirm, 'confirm');
  line('結果信', r.mail.result, 'result');
  return td;
}

async function resend(id, kind, btn) {
  btn.disabled = true;
  try {
    const res = await api('adminResend', { adminToken: getToken(), registrationId: id, kind });
    toast(res.message);
    setTimeout(() => load({ quiet: true }), 800);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

function render() {
  const d = data;
  testRibbon(d);
  $('#updated').textContent = `資料時間：${fmtShort(d.now)}（每 15 秒自動更新）`;
  $('#phase-badge').textContent = PHASE[d.phase];
  $('#s-total').textContent = d.stats.total;
  $('#s-revealed').textContent = `${d.stats.revealed} / ${d.draw.state === 'ready' ? d.draw.size : d.stats.total}`;
  const pct = d.stats.total ? Math.round((d.stats.revealed / d.stats.total) * 100) : 0;
  $('#s-bar').style.setProperty('--w', `${pct}%`);
  $('#s-draw').textContent = DRAW[d.draw.state] || d.draw.state;
  $('#s-mail').textContent = d.mailEnabled ? `開啟（${d.mailProvider}）` : '關閉';
  const sheet = $('#sheet-link');
  sheet.hidden = !d.sheetUrl;
  if (d.sheetUrl) sheet.href = d.sheetUrl;

  const showMail = d.mailEnabled || d.registrations.some((r) => r.mail.confirm || r.mail.result);
  $('#mail-th').hidden = !showMail;

  const q = $('#filter').value.trim().toLowerCase();
  const rows = d.registrations.filter((r) => !q || `${r.nickname} ${r.email} ${r.wish} ${r.receiptNo}`.toLowerCase().includes(q));
  $('#list-empty').hidden = d.registrations.length > 0;
  $('#table').hidden = d.registrations.length === 0;
  const tbody = $('#rows');
  tbody.replaceChildren();
  for (const r of rows) {
    const edited = r.updatedAt !== r.createdAt;
    const tr = h('tr', {},
      h('td', { 'data-label': 'No.', text: r.receiptNo }),
      h('td', { 'data-label': '暱稱', text: r.nickname }),
      h('td', { 'data-label': 'Email' }, h('span', { text: r.email })),
      h('td', { 'data-label': '最新願望', class: 'wish-cell' }, r.wish, h('div', { class: 'small muted', text: `${[...r.wish].length} 個注音` })),
      h('td', { 'data-label': '報名／修改' }, fmtShort(r.createdAt), edited ? h('div', { class: 'small muted', text: `改 ${fmtShort(r.updatedAt)}` }) : null),
      h('td', { 'data-label': '拆信' }, r.revealedAt ? h('span', { class: 'badge ok', text: `已拆 ${fmtShort(r.revealedAt)}` }) : h('span', { class: 'badge', text: '未拆' })),
      showMail ? mailCell(r) : null,
      h('td', { 'data-label': '願望卡' }, h('button', {
        type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': `複製 ${r.nickname} 的願望卡連結`,
        onclick: async () => toast((await copyText(cardUrl(r.token))) ? `已複製 ${r.nickname} 的願望卡連結` : '複製失敗'),
      }, '複製連結')),
    );
    tbody.append(tr);
  }

  const chain = $('#chain');
  chain.replaceChildren();
  const hasChain = d.draw.state === 'ready';
  $('#chain-toggle').hidden = !hasChain;
  $('#chain-spoiler').hidden = !hasChain || chainShown;
  applyChainVisibility();
  if (d.draw.state === 'ready') {
    $('#chain-note').textContent = `配對於 ${fmtShort(d.draw.createdAt)} 產生，共 ${d.draw.size} 人，之後不會再變動。現場請依序交換：每一位把禮物交給下一位，最後一位交給第 1 位。`;
    for (const c of d.chain) {
      chain.append(h('li', {},
        h('span', { class: 'pos', text: c.position }),
        h('span', {}, c.giver.nickname, ' ', c.giver.revealed ? h('span', { class: 'badge ok', text: '已拆' }) : h('span', { class: 'badge', text: '未拆' })),
        h('span', { class: 'to', 'aria-hidden': 'true', text: '→' }),
        h('span', { class: 'recv' }, c.receiver.nickname, h('span', { class: 'wish', text: c.receiver.wish })),
      ));
    }
  } else if (d.draw.state === 'insufficient') {
    $('#chain-note').textContent = `報名人數不足 2 人（目前 ${d.stats.total} 人），無法產生配對。`;
  } else {
    $('#chain-note').textContent = `${fmtShort(d.times.drawOpen)} 開放抽籤後，第一位打開願望卡的人會觸發配對（伺服器也會自動產生），之後永久固定。`;
  }
}

// 配對預設遮住（主辦人也可能是參加者），每次重新整理頁面都會再遮住
let chainShown = false;
function applyChainVisibility() {
  const list = $('#chain');
  list.classList.toggle('concealed', !chainShown);
  list.setAttribute('aria-hidden', String(!chainShown));
  const btn = $('#chain-toggle');
  btn.textContent = chainShown ? '隱藏配對' : '顯示配對';
  btn.setAttribute('aria-pressed', String(chainShown));
}
$('#chain-toggle').addEventListener('click', () => { chainShown = !chainShown; applyChainVisibility(); $('#chain-spoiler').hidden = chainShown; });

$('#filter').addEventListener('input', () => data && render());
$('#refresh').addEventListener('click', () => load());
$('#export').addEventListener('click', () => {
  if (!data) return;
  if (data.chain.length && !confirm('匯出的檔案會包含完整配對（誰送給誰）。如果你也有參加，打開檔案就會看到誰抽到你。確定要匯出嗎？')) return;
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const recv = new Map(data.chain.map((c) => [c.giver.id, c]));
  const lines = [['No', '暱稱', 'Email', '願望注音', '報名時間', '最後修改', '拆信時間', '接力順序', '送給'].map(esc).join(',')];
  for (const r of data.registrations) {
    const c = recv.get(r.id);
    lines.push([r.receiptNo, r.nickname, r.email, r.wish, fmtShort(r.createdAt), fmtShort(r.updatedAt), r.revealedAt ? fmtShort(r.revealedAt) : '', c?.position ?? '', c?.receiver.nickname ?? ''].map(esc).join(','));
  }
  download('NTUST聖誕交換大賞名單.csv', `﻿${lines.join('\r\n')}`, 'text/csv;charset=utf-8');
});

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  const errBox = $('#login-error');
  errBox.hidden = true;
  if (!$('#password').value) { errBox.textContent = '請輸入密碼'; errBox.hidden = false; return; }
  setBusy(btn, true, '登入中…');
  try {
    const res = await api('adminLogin', { password: $('#password').value });
    setToken(res.adminToken);
    $('#password').value = '';
    await load();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
    $('#password').select();
  } finally {
    setBusy(btn, false);
  }
});

$('#logout').addEventListener('click', async () => {
  try { await api('adminLogout', { adminToken: getToken() }); } catch { /* 略過 */ }
  showLogin();
});

load();
