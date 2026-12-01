import { $, api, cardUrl, copyText, download, fmtShort, makeIcs, reducedMotion, savedCards, setBusy, snow, store, testRibbon, toast, uuid } from './common.js';
import { backspaceAtCursor, buildPad, chars, check, clean, insertAtCursor, MAX, renderTiles } from './zhuyin.js';

const DRAFT_KEY = 'xmas.joinDraft';
const EXAMPLE = 'ㄖㄇㄨㄡ';

snow($('#flakes'), 36);

const form = $('#form');
const f = { nickname: $('#nickname'), email: $('#email'), wish: $('#wish') };
const submitBtn = $('#submit');
const formError = $('#form-error');
const touched = new Set();
let status = null;
let submitting = false;
let draft = store.get(DRAFT_KEY, null);

// ---------- 驗證 ----------
function checkNickname(v) {
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return '請填寫暱稱';
  if ([...s].length > 20) return `暱稱最多 20 個字，目前 ${[...s].length} 個`;
  return '';
}
function checkEmail(v) {
  const s = v.trim();
  if (!s) return '請填寫 Email';
  if (!s.includes('@')) return 'Email 格式不太對，少了 @';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(s)) return 'Email 格式不太對，請再檢查一次';
  return '';
}
const checks = { nickname: checkNickname, email: checkEmail, wish: check };

function setError(name, message) {
  const input = f[name];
  const err = $(`#${name}-err`);
  if (message) {
    err.replaceChildren();
    err.append(document.createTextNode(message));
    if (name === 'email' && /已經報名過/.test(message)) {
      err.append(' ');
      const a = document.createElement('a');
      a.href = 'cards.html';
      a.textContent = '前往願望卡入口';
      err.append(a);
    }
    err.hidden = false;
    input.setAttribute('aria-invalid', 'true');
  } else {
    err.hidden = true;
    err.textContent = '';
    input.removeAttribute('aria-invalid');
  }
}

function validateField(name) {
  const msg = checks[name](f[name].value);
  setError(name, msg);
  return msg;
}

// ---------- 草稿（送出失敗或關掉頁面都不會遺失） ----------
function saveDraft() {
  if (!draft) draft = { requestId: uuid() };
  draft.nickname = f.nickname.value;
  draft.email = f.email.value;
  draft.wish = f.wish.value;
  draft.savedAt = Date.now();
  store.set(DRAFT_KEY, draft);
}

function restoreDraft() {
  if (!draft || !draft.requestId) { draft = null; return; }
  f.nickname.value = draft.nickname || '';
  f.email.value = draft.email || '';
  f.wish.value = draft.wish || '';
  if (draft.nickname || draft.email || draft.wish) $('#draft-note').hidden = false;
}

$('#draft-clear').addEventListener('click', () => {
  store.del(DRAFT_KEY);
  draft = null;
  form.reset();
  touched.clear();
  Object.keys(f).forEach((k) => setError(k, ''));
  $('#draft-note').hidden = true;
  formError.hidden = true;
  submitBtn.dataset.label = '';
  submitBtn.textContent = '投遞願望 ✉';
  updatePreview();
  f.nickname.focus();
});

// ---------- 即時預覽 ----------
let lastLen = 0;
function updatePreview() {
  const n = chars(f.wish.value).length;
  const counter = $('#counter');
  counter.textContent = `${n} / ${MAX}`;
  counter.classList.toggle('over', n > MAX);
  renderTiles($('#preview'), f.wish.value, { highlightLast: n > lastLen && !reducedMotion() });
  $('#preview-count').textContent = n ? `${n} 個注音` : '';
  lastLen = n;
}

for (const [name, input] of Object.entries(f)) {
  input.addEventListener('input', () => {
    saveDraft();
    if (name === 'wish') {
      updatePreview();
      // 注音欄即時提示不合法字元
      const c = chars(input.value);
      if (touched.has('wish') || check(input.value).startsWith('只能') || c.length > MAX) validateField('wish');
    } else if (touched.has(name)) {
      validateField(name);
    }
  });
  input.addEventListener('blur', () => {
    if (input.value.trim()) touched.add(name);
    if (touched.has(name)) validateField(name);
  });
}

// ---------- 注音鍵盤 ----------
function padInsert(z) {
  if (chars(f.wish.value).length >= MAX) { toast(`注音最多 ${MAX} 個`); return; }
  if (document.activeElement === f.wish) insertAtCursor(f.wish, z);
  else f.wish.value = clean(f.wish.value) + z;
  f.wish.dispatchEvent(new Event('input'));
}
buildPad($('#pad'), {
  onKey: padInsert,
  onBackspace: () => {
    if (document.activeElement === f.wish) backspaceAtCursor(f.wish);
    else f.wish.value = chars(f.wish.value).slice(0, -1).join('');
    f.wish.dispatchEvent(new Event('input'));
  },
  onClear: () => { f.wish.value = ''; f.wish.dispatchEvent(new Event('input')); },
  onExample: () => {
    if (clean(f.wish.value)) { toast('範例：絨毛玩偶 → ㄖㄇㄨㄡ（先清除才會填入）'); return; }
    f.wish.value = EXAMPLE;
    f.wish.dispatchEvent(new Event('input'));
    toast('已填入範例：絨毛玩偶 → ㄖㄇㄨㄡ');
  },
});

// ---------- 送出 ----------
function showFormError(message) {
  $('#form-error-msg').textContent = message;
  formError.hidden = false;
  formError.focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitting) return;
  formError.hidden = true;
  Object.keys(f).forEach((k) => touched.add(k));
  const bad = Object.keys(f).filter((k) => validateField(k));
  if (bad.length) { f[bad[0]].focus(); return; }

  saveDraft(); // 確保有單號
  submitting = true;
  form.setAttribute('aria-busy', 'true');
  setBusy(submitBtn, true, '投遞中…');
  try {
    const res = await api('register', { requestId: draft.requestId, nickname: f.nickname.value, email: f.email.value.trim(), wish: clean(f.wish.value) });
    onSuccess(res);
  } catch (err) {
    setBusy(submitBtn, false);
    if (err.status === 422 || err.status === 409) {
      const errors = err.data.errors || {};
      Object.entries(errors).forEach(([k, v]) => f[k] && setError(k, v));
      const first = Object.keys(f).find((k) => errors[k]);
      if (first) f[first].focus();
      else showFormError(err.message);
    } else if (err.code === 'REGISTRATION_CLOSED') {
      showClosed();
    } else if (err.code === 'BAD_REQUEST_ID') {
      draft.requestId = uuid();
      store.set(DRAFT_KEY, draft);
      showFormError('表單單號失效，已重新產生，請再按一次投遞。');
    } else if (err.status === 429) {
      showFormError(err.message);
    } else {
      showFormError(`${err.message}。願望信可能還沒送達，但你填的內容都還在。按「重新投遞」會用同一張單號重送，不會重複報名。`);
      submitBtn.dataset.label = '';
      submitBtn.textContent = '重新投遞 ✉';
    }
  } finally {
    submitting = false;
    form.removeAttribute('aria-busy');
  }
});

// ---------- 成功收據 ----------
function onSuccess(res) {
  const link = cardUrl(res.token);
  savedCards.add({ token: res.token, nickname: res.nickname });
  store.del(DRAFT_KEY);
  draft = null;

  $('#r-no').textContent = res.receiptNo;
  $('#r-name').textContent = res.nickname;
  renderTiles($('#r-tiles'), res.wish);
  $('#r-link').value = link;
  $('#r-open').href = link;
  if (res.mailEnabled) {
    const note = $('#r-mail');
    note.hidden = false;
    note.lastElementChild.textContent = `確認信會寄到 ${res.emailMasked}；換裝置時也可以用 Email 找回這張卡。沒看到信的話，請檢查垃圾郵件匣，並按「不是垃圾郵件」，之後的拆信通知才不會漏掉。`;
  } else {
    $('#r-keep').hidden = false;
  }
  $('#r-copy').onclick = async () => toast((await copyText(link)) ? '已複製願望卡連結' : '無法自動複製，請長按連結手動複製');
  $('#r-link').onfocus = (e) => e.target.select();
  $('#r-ics').onclick = () => download('NTUST聖誕交換大賞.ics', makeIcs({ times: status.times, cardUrl: link, location: status.location }), 'text/calendar;charset=utf-8');
  $('#r-backup').onclick = () => download('我的願望卡連結.txt',
    `NTUST｜聖誕交換大賞\n\n暱稱：${res.nickname}\n願望注音：${res.wish}\n投遞收據：No.${res.receiptNo}\n\n我的願望卡（請勿分享給別人）：\n${link}\n\n${fmtShort(status.times.drawOpen)} 起用這個連結拆信抽題。\n`);

  $('#band-kicker').textContent = 'STEP 2 · 等待拆信';
  $('#band-title').textContent = '願望信投遞成功';
  $('#band-sub').textContent = `${fmtShort(status.times.drawOpen)} 起用同一個連結拆信抽題`;
  form.hidden = true;
  $('#already').hidden = true;
  const success = $('#success');
  const sending = $('#sending');
  const receipt = $('#receipt');
  success.hidden = false;
  window.scrollTo({ top: 0 });

  if (reducedMotion()) {
    // 減少動態：直接顯示完成狀態
    sending.hidden = true;
    receipt.hidden = false;
    receipt.focus();
    return;
  }
  sending.classList.add('play');
  setTimeout(() => {
    sending.hidden = true;
    receipt.hidden = false;
    receipt.classList.add('play');
    receipt.focus({ preventScroll: true });
  }, 1900);
}

// ---------- 初始化 ----------
function showClosed() {
  form.hidden = true;
  $('#closed').hidden = false;
  if (status) {
    $('#closed-msg').textContent = status.phase === 'closed'
      ? `報名在 ${fmtShort(status.times.deadline)} 截止，願望已封存。已報名的人在 ${fmtShort(status.times.drawOpen)} 起可以到願望卡入口拆信。`
      : '報名已經截止，已報名的人可以到願望卡入口打開願望卡。';
  }
  $('#band-sub').textContent = '報名已截止';
}

async function init() {
  try {
    status = await api('status');
  } catch (err) {
    $('#loading').textContent = `${err.message}，請稍後重新整理。`;
    $('#loading').classList.remove('loading');
    $('#loading').classList.add('alert', 'alert-error');
    return;
  }
  testRibbon(status);
  $('#loading').hidden = true;
  if (!status.mailEnabled) $('#email-hint').textContent = '用來辨識報名（目前不寄信）';
  if (status.phase !== 'open') { showClosed(); return; }

  const saved = savedCards.list()[0];
  if (saved) {
    $('#already').hidden = false;
    $('#already-name').textContent = saved.nickname || '我的願望卡';
    $('#already-link').href = cardUrl(saved.token);
  }
  form.hidden = false;
  restoreDraft();
  updatePreview();
}

init();
