// 現場匿名投票：不用登入。這台裝置的隨機選票代碼只用來避免重複計票，和報名資料沒有關聯
import { $, $$, api, h, setBusy, snow, store, testRibbon, toast, uuid } from './common.js';

snow($('#flakes'), 30);

const DESC = { 最佳穿搭: '今天最有聖誕氣氛的人', 最用心包裝: '還沒拆開，就讓人心動', 最懂你的聖誕老人: '注音再難也猜得到' };
const ballot = store.get('xmas.ballot') || uuid();
store.set('xmas.ballot', ballot);
let info = null;
let editing = false;

function show(id) {
  for (const s of ['loading', 'message', 'done', 'ballot']) $(`#${s}`).hidden = s !== id;
}
function message(title, text) {
  $('#msg-title').textContent = title;
  $('#msg-text').textContent = text;
  show('message');
}

/** 大家同時投票時後端可能忙不過來：連線問題就隔一下自動重試。重送是安全的，以最後一次為準 */
async function request(action, payload) {
  for (let i = 0; ; i++) {
    try { return await api(action, payload); } catch (err) {
      if (i >= 3 || !(err.network || err.status >= 500 || err.status === 429)) throw err;
      await new Promise((r) => setTimeout(r, 800 * (i + 1) + Math.random() * 1500));
    }
  }
}

async function load() {
  try {
    info = await request('voteInfo', { ballot });
  } catch (err) {
    message('暫時打不開選票', `${err.message}，請重新整理再試一次。`);
    return;
  }
  testRibbon(info);
  render();
}

function render() {
  if (info.state === 'idle') { message('投票還沒開放', '等主持人宣布開始，這一頁會自動更新。'); return; }
  if (info.state === 'closed') { message('投票已經截止', info.mine ? '你的票已經算進去了，請看大螢幕揭曉得獎者！' : '請看大螢幕揭曉得獎者！'); return; }
  if (info.mine && !editing) { renderDone(); return; }
  renderBallot();
}

const nameOf = (id) => info.candidates.find((c) => c.id === id)?.name || '';

function renderDone() {
  $('#done-list').replaceChildren(...info.awards.map((a, i) => h('div', {}, h('dt', { text: a }), h('dd', { text: nameOf(info.mine[i]) }))));
  show('done');
}

function renderBallot() {
  $('#ballot-h').textContent = '你想投給誰？';
  $('#ballot-error').hidden = true;
  const people = info.candidates.slice().sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  $('#fields').replaceChildren(...info.awards.map((a, i) => {
    const sel = h('select', { class: 'input', id: `pick-${i}`, onchange: refreshOptions },
      h('option', { value: '', text: '請選擇' }), people.map((c) => h('option', { value: c.id, text: c.name })));
    sel.value = info.mine ? String(info.mine[i]) : '';
    return h('div', { class: 'field' }, h('label', { for: `pick-${i}` }, a, h('span', { class: 'hint', text: DESC[a] || '' })), sel);
  }));
  refreshOptions();
  show('ballot');
}

/** 已經選給其他獎項的人不能再選 */
function refreshOptions() {
  const sels = $$('#fields select');
  for (const sel of sels) {
    for (const o of sel.options) {
      if (!o.value) continue;
      const k = sels.findIndex((s) => s !== sel && s.value === o.value);
      o.disabled = k >= 0;
      o.textContent = nameOf(Number(o.value)) + (k >= 0 ? `（已選：${info.awards[k]}）` : '');
    }
    if (sel.value) sel.removeAttribute('aria-invalid');
  }
}

function ballotError(text) {
  $('#ballot-error').textContent = text;
  $('#ballot-error').hidden = false;
}

$('#ballot').addEventListener('submit', async (e) => {
  e.preventDefault();
  const sels = $$('#fields select');
  const empty = sels.filter((s) => !s.value);
  empty.forEach((s) => s.setAttribute('aria-invalid', 'true'));
  if (empty.length) { ballotError('三個獎項都要選一個人。'); empty[0].focus(); return; }
  $('#ballot-error').hidden = true;
  const picks = sels.map((s) => Number(s.value));
  sels.forEach((s) => { s.disabled = true; });
  setBusy($('#send'), true, '送出中…');
  try {
    info.mine = (await request('castVote', { ballot, picks })).mine;
    editing = false;
    renderDone();
    $('#done').focus();
  } catch (err) {
    if (err.code === 'VOTE_CLOSED') { message(err.message, '這次的選擇沒有算進去。請看大螢幕揭曉得獎者！'); return; }
    ballotError(`${err.message}。你的選擇還在，請再按一次送出。`);
    $('#ballot-error').focus();
  } finally {
    sels.forEach((s) => { s.disabled = false; });
    setBusy($('#send'), false);
  }
});

$('#change').addEventListener('click', () => { editing = true; renderBallot(); });
$('#reload').addEventListener('click', () => location.reload());

load();
// 還沒開放時每 15 秒看一次，開放後自動出現選票
setInterval(async () => {
  if (info?.state !== 'idle' || document.hidden) return;
  try { info = await api('voteInfo', { ballot }); if (info.state !== 'idle') { render(); toast(info.state === 'open' ? '投票開始了！' : '投票已經截止'); } } catch { /* 下次再試 */ }
}, 15000);
