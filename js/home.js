import { $, $$, api, countdownParts, fmtShort, h, phaseOf, reducedMotion, ServerClock, snow, testRibbon } from './common.js';

snow($('#flakes'), 70);

// 注音範例：滑到這一區時依序浮現一次，之後就停在畫面上
const pairs = $('.pairs');
if (pairs && !reducedMotion() && 'IntersectionObserver' in window) {
  pairs.classList.add('reveal-ready');
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      pairs.classList.add('in');
      io.disconnect();
    }
  }, { threshold: 0.4 });
  io.observe(pairs);
}
if (reducedMotion()) {
  // 減少動態：首頁完全靜止（SVG 動畫也暫停）
  $$('svg').forEach((s) => s.pauseAnimations?.());
}

const pill = $('#phase-pill');
const countEl = $('#countdown');
const msg = $('#ticket-msg');
const join = $('#cta-join');
const card = $('#cta-card');

let status = null;
let clock = null;
let lastPhase = null;

const PILL = {
  open: ['報名中', 'is-open'],
  closed: ['報名已截止', 'is-closed'],
  draw: ['拆信中', 'is-draw'],
  ended: ['活動已結束', ''],
};

function renderCountdown(label, target) {
  const c = countdownParts(target - clock.now());
  countEl.replaceChildren(label, ' ', h('b', { text: c.d }), '天 ', h('b', { text: c.h }), '時 ', h('b', { text: String(c.m).padStart(2, '0') }), '分');
  if (c.d === 0) countEl.append(' ', h('b', { text: String(c.s).padStart(2, '0') }), '秒');
}

function render() {
  const now = clock.now();
  const t = status.times;
  const phase = phaseOf(now, t);
  if (phase !== lastPhase && lastPhase !== null) {
    // 跨過時間點時重新向伺服器確認
    load();
    return;
  }
  lastPhase = phase;
  const [label, cls] = PILL[phase];
  pill.textContent = label;
  pill.className = `pill ${cls}`;
  msg.hidden = true;

  if (phase === 'open') {
    renderCountdown('距離報名截止', t.deadline);
    join.hidden = false;
    join.className = 'btn btn-red';
    card.textContent = '願望卡入口';
    card.className = 'btn btn-ghost';
    if (status.count > 0) { msg.hidden = false; msg.textContent = `已經有 ${status.count} 封願望信投進郵筒了。`; }
  } else if (phase === 'closed') {
    renderCountdown('距離拆信', t.drawOpen);
    join.hidden = true;
    card.textContent = '願望卡入口 · 修改願望';
    card.className = 'btn btn-red';
    msg.hidden = false;
    msg.textContent = `報名已在 ${fmtShort(t.deadline)} 截止。已報名的人在 ${fmtShort(t.drawOpen)} 前仍可修改願望。`;
  } else if (phase === 'draw') {
    renderCountdown('距離現場交換', t.exchangeStart);
    if (now >= t.exchangeStart) countEl.textContent = '現場交換進行中（18:00 結束）';
    join.hidden = true;
    card.textContent = '✉ 打開願望卡拆信';
    card.className = 'btn btn-red';
    msg.hidden = false;
    msg.textContent = status.draw === 'insufficient'
      ? '報名人數不足 2 人，這次無法進行抽籤，請留意主辦人公告。'
      : '抽籤已開放！打開你的願望卡，點封蠟看看你抽到的注音線索。';
  } else {
    countEl.textContent = '';
    join.hidden = true;
    card.textContent = '查看我的願望卡';
    card.className = 'btn btn-ghost';
    msg.hidden = false;
    msg.textContent = '謝謝大家參與 2026 NTUST｜聖誕交換大賞，明年見！';
  }

  // 三站路線標示目前位置
  const current = phase === 'open' ? 'open' : phase === 'closed' ? 'draw' : now < t.exchangeStart ? 'draw' : 'exchange';
  const order = ['open', 'draw', 'exchange'];
  $$('.stop').forEach((el) => {
    const i = order.indexOf(el.dataset.stop);
    const ci = order.indexOf(current);
    const chip = $('[data-chip]', el);
    el.classList.toggle('now', i === ci && !(phase === 'closed' && el.dataset.stop === 'draw'));
    el.classList.toggle('done', i < ci || phase === 'ended' || (phase !== 'open' && el.dataset.stop === 'open'));
    if (el.dataset.stop === 'open') chip.textContent = phase === 'open' ? '進行中' : '已截止';
    if (el.dataset.stop === 'draw') {
      if (phase === 'open' || phase === 'closed') {
        const d = countdownParts(t.drawOpen - now);
        chip.textContent = d.d > 0 ? `${d.d} 天後開始` : '今天開始';
      } else chip.textContent = phase === 'ended' ? '已結束' : '拆信中';
    }
    if (el.dataset.stop === 'exchange') {
      chip.textContent = phase === 'ended' ? '已結束' : now >= t.exchangeStart ? '進行中' : status.location;
    }
  });
}

async function load() {
  try {
    status = await api('status');
    clock = new ServerClock(status.now);
    lastPhase = null;
    $('#fact-location').textContent = status.location;
    testRibbon(status);
    render();
  } catch (err) {
    pill.textContent = '無法連線';
    pill.className = 'pill';
    msg.hidden = false;
    msg.textContent = `${err.message}。活動資訊仍可閱讀，請稍後重新整理。`;
  }
}

load();
setInterval(() => { if (status) render(); }, 1000);
// 每 5 分鐘與伺服器重新對時
setInterval(() => { if (status) load(); }, 5 * 60_000);
