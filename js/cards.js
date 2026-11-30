import { $, api, cardUrl, fmtShort, h, savedCards, setBusy, snow, testRibbon } from './common.js';

snow($('#flakes'), 30);

function renderSaved() {
  const list = savedCards.list();
  const ul = $('#saved');
  ul.replaceChildren();
  $('#saved-empty').hidden = list.length > 0;
  for (const c of list) {
    ul.append(h('li', {},
      h('img', { src: 'img/icon-2-draw.png', alt: '', width: 44, height: 44 }),
      h('a', { href: cardUrl(c.token) }, `${c.nickname || '我的願望卡'} 的願望卡`, h('small', { text: `保存於 ${fmtShort(c.savedAt)}` })),
      h('button', {
        type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': `從這台裝置移除 ${c.nickname || ''} 的願望卡`,
        onclick: () => {
          if (!confirm('只會從這台裝置的清單移除，願望卡本身不會刪除。確定移除？')) return;
          savedCards.remove(c.token);
          renderSaved();
        },
      }, '移除'),
    ));
  }
}
renderSaved();

$('#paste-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#paste').value.trim();
  const m = v.match(/card(?:\.html)?[#/](?:t=)?([A-Za-z0-9_-]{16,64})/) || v.match(/^([A-Za-z0-9_-]{16,64})$/);
  const err = $('#paste-err');
  if (!m) {
    err.textContent = '看起來不是願望卡連結，連結裡應該有「card.html#」';
    err.hidden = false;
    $('#paste').setAttribute('aria-invalid', 'true');
    $('#paste').focus();
    return;
  }
  location.href = cardUrl(m[1]);
});

$('#recover-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#r-email');
  const err = $('#r-email-err');
  const v = input.value.trim();
  $('#recover-ok').hidden = true;
  $('#recover-error').hidden = true;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v)) {
    err.textContent = v ? 'Email 格式不太對' : '請輸入 Email';
    err.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return;
  }
  err.hidden = true;
  input.removeAttribute('aria-invalid');
  const btn = $('#recover-btn');
  setBusy(btn, true, '寄送中…');
  try {
    const res = await api('recover', { email: v });
    $('#recover-ok').textContent = res.message;
    $('#recover-ok').hidden = false;
  } catch (ex) {
    $('#recover-error').textContent = ex.message;
    $('#recover-error').hidden = false;
  } finally {
    setBusy(btn, false);
  }
});

api('status').then((s) => {
  testRibbon(s);
  $(s.mailEnabled ? '#recover-on' : '#recover-off').hidden = false;
}).catch(() => {
  $('#recover-off').hidden = false;
  $('#recover-off').firstElementChild.textContent = '暫時無法連到伺服器，請稍後再試。';
});
