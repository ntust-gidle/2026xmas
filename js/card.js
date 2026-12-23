import { $, $$, api, cardUrl, copyText, countdownParts, download, fmtShort, fmtTime, h, makeIcs, reducedMotion, savedCards, ServerClock, setBusy, snow, testRibbon, toast } from './common.js';
import { backspaceAtCursor, buildPad, chars, check, clean, insertAtCursor, MAX, renderTiles } from './zhuyin.js';

snow($('#flakes'), 36);

// 願望卡網址：card.html#權杖（放在 # 後面，不會出現在伺服器紀錄或轉介資訊裡）
const token = decodeURIComponent(location.hash.replace(/^#/, '').replace(/^t=/, ''));
const link = cardUrl(token);
window.addEventListener('hashchange', () => location.reload());
let card = null;
let clock = null;
let revealing = false;

// ---------- 載入 ----------
async function load({ quiet = false } = {}) {
  if (!quiet) { $('#loading').hidden = false; $('#error').hidden = true; }
  try {
    card = await api('card', { token });
    clock = new ServerClock(card.now);
    $('#loading').hidden = true;
    $('#card').hidden = false;
    savedCards.add({ token, nickname: card.nickname });
    testRibbon(card);
    render();
  } catch (err) {
    if (quiet) return;
    $('#loading').hidden = true;
    $('#card').hidden = true;
    $('#error').hidden = false;
    if (err.status === 404) {
      $('#error-title').textContent = '找不到這張願望卡';
      $('#error-msg').textContent = '連結可能沒有複製完整。請確認連結，或到願望卡入口用 Email 找回。';
      $('#error-retry').hidden = true;
      savedCards.remove(token);
    } else {
      $('#error-title').textContent = '暫時打不開願望卡';
      $('#error-msg').textContent = `${err.message}。你的願望卡和結果都安全保存在伺服器上，請稍後再試。`;
    }
  }
}
$('#error-retry').addEventListener('click', () => load());

// ---------- 畫面 ----------
function render() {
  const t = card.times;
  document.title = `${card.nickname} 的願望卡 · NTUST｜聖誕交換大賞`;
  $('#kicker').textContent = `我的願望卡 · No.${card.receiptNo}`;
  $('#title').textContent = `${card.nickname} 的願望卡`;
  $('#link').value = link;
  $('#i-budget').textContent = card.budget;
  $('#i-date').textContent = `${fmtShort(t.exchangeStart)}–${fmtTime(t.exchangeEnd)}`;
  $('#i-location').textContent = card.location;
  if (card.mailEnabled) {
    $('#mail-note').hidden = false;
    $('#mail-note').lastElementChild.textContent = `換裝置時，也可以到願望卡入口輸入 ${card.emailMasked} 找回這張卡。`;
  }

  const drawState = card.draw.state;
  const step = card.phase === 'open' || card.phase === 'closed' ? 2 : card.phase === 'ended' || clock.now() >= t.exchangeStart ? 3 : 2;
  $$('#track li').forEach((li) => {
    const s = Number(li.dataset.step);
    const revealedOrPast = s === 2 && (drawState === 'revealed' || card.phase === 'ended');
    li.className = s < step || revealedOrPast ? 'done' : s === step ? 'cur' : '';
    $('i', li).textContent = li.className === 'done' ? '✓' : String(s);
  });

  $('#vote').hidden = card.vote !== 'open';
  $('#vote-link').href = `vote.html#${token}`;

  renderMine();
  renderDraw();
}

function renderMine() {
  const t = card.times;
  renderTiles($('#my-tiles'), card.wish);
  const edited = card.updatedAt !== card.createdAt ? `，最後修改 ${fmtShort(card.updatedAt)}` : '';
  $('#mine-meta').textContent = `投遞於 ${fmtShort(card.createdAt)}${edited}`;
  const badge = $('#mine-badge');
  if (card.editable) {
    badge.className = 'badge ok';
    badge.textContent = `${fmtShort(t.deadline)} 前可修改`;
    $('#edit-actions').hidden = false;
  } else {
    badge.className = 'badge';
    badge.textContent = '已封存';
    $('#edit-actions').hidden = true;
    $('#edit').hidden = true;
    $('#view').hidden = false;
  }
}

function setStage(state, { instant = false } = {}) {
  const stage = $('#stage');
  stage.classList.toggle('instant', instant);
  stage.dataset.state = state;
  if (instant) requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove('instant')));
}

function renderDraw() {
  const t = card.times;
  const d = card.draw;
  const badge = $('#draw-badge');
  const intro = $('#draw-intro');
  const alertEl = $('#draw-alert');
  const seal = $('#seal');
  const stage = $('#stage');
  alertEl.hidden = true;
  $('#countdown').hidden = true;
  $('#reveal-status').textContent = '';
  stage.hidden = false;

  if (d.state === 'locked') {
    badge.className = 'badge warn'; badge.textContent = '尚未開放';
    intro.textContent = card.editable
      ? `${fmtShort(t.drawOpen)} 開放拆信。報名截止（${fmtShort(t.deadline)}）以前，你還可以修改自己的願望。`
      : `${fmtShort(t.drawOpen)} 開放拆信。報名已截止，你的願望已經封存。`;
    $('#sub').textContent = `${fmtShort(t.drawOpen)} 起回來這裡拆信`;
    seal.disabled = true;
    $('#seal-label').textContent = '還沒到拆信時間';
    setStage('locked', { instant: true });
    $('#result').hidden = true;
    $('#countdown').hidden = false;
    tickCountdown();
  } else if (d.state === 'ready') {
    badge.className = 'badge red'; badge.textContent = '可以拆信了';
    intro.textContent = '點一下封蠟拆信（也可以用鍵盤 Tab 移到封蠟後按 Enter）。拆開後結果會永久保存在這張卡。';
    $('#sub').textContent = '抽籤已開放，點封蠟拆信！';
    seal.disabled = false;
    $('#seal-label').textContent = '點封蠟拆信';
    setStage('ready', { instant: true });
    $('#result').hidden = true;
  } else if (d.state === 'revealed') {
    badge.className = 'badge'; badge.textContent = '已拆信';
    intro.textContent = '這是你抽到的注音線索，每次打開都會看到同樣的結果。';
    $('#sub').textContent = `現場交換：${fmtShort(t.exchangeStart)}–${fmtTime(t.exchangeEnd)}`;
    seal.disabled = true;
    if (!revealing) setStage('open', { instant: true });
    showResult(d, { animate: false });
  } else {
    stage.hidden = true;
    $('#result').hidden = true;
    badge.className = 'badge fail'; badge.textContent = '無法抽籤';
    intro.textContent = '';
    alertEl.hidden = false;
    alertEl.textContent = d.state === 'insufficient'
      ? `報名人數不足 2 人（目前 ${d.count} 人），這次無法進行配對抽籤。請留意主辦人的公告。`
      : '這張願望卡不在這次的抽籤名單中，請聯絡主辦人協助。';
    $('#sub').textContent = '抽籤無法進行';
  }
}

function showResult(d, { animate }) {
  const n = chars(d.result).length;
  renderTiles($('#result-tiles'), d.result);
  $('#result-count').textContent = `共 ${n} 個注音`;
  $('#i-revealed').textContent = fmtShort(d.revealedAt);
  setLetter(d.result);
  const result = $('#result');
  result.hidden = false;
  result.classList.toggle('play', animate);
}

function setLetter(result) {
  const c = chars(result);
  $('.env-letter').textContent = c.slice(0, 4).join(' ') + (c.length > 4 ? ' …' : '');
}

function tickCountdown() {
  if (!card || card.draw.state !== 'locked') return;
  const left = card.times.drawOpen - clock.now();
  if (left <= 0) { load({ quiet: true }); return; }
  const c = countdownParts(left);
  const box = $('#countdown');
  box.replaceChildren(
    h('div', {}, h('b', { text: c.d }), '天'),
    h('div', {}, h('b', { text: String(c.h).padStart(2, '0') }), '時'),
    h('div', {}, h('b', { text: String(c.m).padStart(2, '0') }), '分'),
    h('div', {}, h('b', { text: String(c.s).padStart(2, '0') }), '秒'),
  );
  box.setAttribute('aria-label', `距離拆信還有 ${c.d} 天 ${c.h} 時 ${c.m} 分`);
}
setInterval(tickCountdown, 1000);

// ---------- 拆信 ----------
$('#seal').addEventListener('click', async () => {
  if (revealing || card?.draw.state !== 'ready') return;
  revealing = true;
  const seal = $('#seal');
  seal.disabled = true;
  $('#reveal-status').textContent = '拆信中…';
  try {
    // 先由伺服器確定並保存結果，成功後才播放拆信動畫
    const next = await api('reveal', { token });
    card = next;
    clock.sync(next.now);
    $('#reveal-status').textContent = '';
    setLetter(next.draw.result);
    if (reducedMotion()) {
      setStage('open', { instant: true });
      render();
      $('#result').focus();
      revealing = false;
      return;
    }
    setStage('breaking');
    setTimeout(() => setStage('open'), 450);
    setTimeout(() => {
      render();
      showResult(card.draw, { animate: true });
      $('#result').focus({ preventScroll: true });
      $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
      revealing = false;
    }, 1400);
  } catch (err) {
    revealing = false;
    seal.disabled = false;
    $('#reveal-status').textContent = '';
    const alertEl = $('#draw-alert');
    alertEl.hidden = false;
    alertEl.textContent = err.status === 0 ? `${err.message}。結果還沒拆開，請再點一次封蠟。` : err.message;
    if (err.status === 409 || err.status === 423) load({ quiet: true });
  }
});

// ---------- 修改願望 ----------
const ef = { nickname: $('#e-nickname'), wish: $('#e-wish') };
function setErr(name, msg) {
  const el = $(`#e-${name}-err`);
  el.textContent = msg || '';
  el.hidden = !msg;
  if (msg) ef[name].setAttribute('aria-invalid', 'true'); else ef[name].removeAttribute('aria-invalid');
}
function checkNick(v) {
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return '請填寫暱稱';
  if ([...s].length > 20) return '暱稱最多 20 個字';
  return '';
}
function updateEditPreview() {
  const n = chars(ef.wish.value).length;
  $('#e-counter').textContent = `${n} / ${MAX}`;
  $('#e-counter').classList.toggle('over', n > MAX);
  renderTiles($('#e-preview'), ef.wish.value);
}
ef.wish.addEventListener('input', () => {
  updateEditPreview();
  const msg = check(ef.wish.value);
  setErr('wish', msg && clean(ef.wish.value) ? msg : '');
});
ef.nickname.addEventListener('input', () => { if (ef.nickname.getAttribute('aria-invalid')) setErr('nickname', checkNick(ef.nickname.value)); });

buildPad($('#e-pad'), {
  onKey: (z) => {
    if (chars(ef.wish.value).length >= MAX) { toast(`注音最多 ${MAX} 個`); return; }
    if (document.activeElement === ef.wish) insertAtCursor(ef.wish, z); else ef.wish.value = clean(ef.wish.value) + z;
    ef.wish.dispatchEvent(new Event('input'));
  },
  onBackspace: () => {
    if (document.activeElement === ef.wish) backspaceAtCursor(ef.wish); else ef.wish.value = chars(ef.wish.value).slice(0, -1).join('');
    ef.wish.dispatchEvent(new Event('input'));
  },
  onClear: () => { ef.wish.value = ''; ef.wish.dispatchEvent(new Event('input')); },
  onExample: () => toast('範例：絨毛玩偶 → ㄖㄇㄨㄡ'),
});

$('#edit-btn').addEventListener('click', () => {
  ef.nickname.value = card.nickname;
  ef.wish.value = card.wish;
  setErr('nickname', ''); setErr('wish', '');
  $('#edit-error').hidden = true;
  updateEditPreview();
  $('#view').hidden = true;
  $('#edit').hidden = false;
  ef.wish.focus();
});
$('#cancel-btn').addEventListener('click', () => {
  $('#edit').hidden = true;
  $('#view').hidden = false;
  $('#edit-btn').focus();
});

$('#edit').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nm = checkNick(ef.nickname.value);
  const wm = check(ef.wish.value);
  setErr('nickname', nm); setErr('wish', wm);
  if (nm || wm) { (nm ? ef.nickname : ef.wish).focus(); return; }
  const btn = $('#save-btn');
  setBusy(btn, true, '儲存中…');
  $('#edit-error').hidden = true;
  try {
    card = await api('updateCard', { token, nickname: ef.nickname.value, wish: clean(ef.wish.value) });
    clock.sync(card.now);
    $('#edit').hidden = true;
    $('#view').hidden = false;
    render();
    toast('願望已更新');
    $('#edit-btn').focus();
  } catch (err) {
    if (err.status === 422) {
      const errors = err.data.errors || {};
      Object.entries(errors).forEach(([k, v]) => ef[k] && setErr(k, v));
    } else {
      const box = $('#edit-error');
      box.hidden = false;
      box.textContent = err.status === 423 ? `${err.message}。` : `${err.message}。你的修改還在畫面上，可以再按一次儲存。`;
      box.focus();
      if (err.status === 423) load({ quiet: true });
    }
  } finally {
    setBusy(btn, false);
  }
});

// ---------- 保存 ----------
$('#copy').addEventListener('click', async () => toast((await copyText(link)) ? '已複製願望卡連結' : '無法自動複製，請長按連結手動複製'));
$('#link').addEventListener('focus', (e) => e.target.select());
const ics = () => download('NTUST聖誕交換大賞.ics', makeIcs({ times: card.times, cardUrl: link, location: card.location }), 'text/calendar;charset=utf-8');
$('#ics').addEventListener('click', ics);
$('#result-ics').addEventListener('click', ics);

load();
// 每分鐘與伺服器確認一次（例如主辦人更新地點、抽籤開放）
setInterval(() => { if (card && !revealing && $('#edit').hidden) load({ quiet: true }); }, 60_000);
