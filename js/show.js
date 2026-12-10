// 現場投影頁：每按一次隨機抽出一串注音，畫面只顯示注音，不顯示人名。
// 主持人按住 H 才會在角落看到送禮者。進度存在這台電腦的瀏覽器，重新整理後可以接著進行。
import { $, api, h, reducedMotion, setBusy, store } from './common.js';
import * as audio from './show-audio.js';

const gsap = window.gsap;
const TOKEN_KEY = 'xmas.adminToken';
const SVG_NS = 'http://www.w3.org/2000/svg';
const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
const setToken = (t) => { try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* 略過 */ } };

let chain = [];
let saveKey = '';
let st = { done: [], absent: [], cur: null, fwd: [] };
let tl = null;
let ready = false;
let intro = null; // 開場頁 0～2；null 表示在抽籤畫面
let titleLoop = null; // 主題頁注音／國字輪播

/** 跳過目前的動畫，直接到最後畫面 */
function skip() { tl?.progress(1); }

const INTRO = ['intro-0', 'intro-1', 'intro-2'];
const ENDING = ['聖', '誕', '快', '樂'];
const TITLE = [['ㄕ', '聖'], ['ㄉ', '誕'], ['ㄐ', '交'], ['ㄏ', '換'], ['ㄉ', '大'], ['ㄕ', '賞']];

const still = () => !gsap || reducedMotion();
const byPos = (p) => chain.find((c) => c.position === p);
const save = () => store.set(saveKey, st);
const pool = () => chain.filter((c) => !st.done.includes(c.position) && !st.absent.includes(c.position) && !st.fwd.includes(c.position) && c.position !== st.cur);
const upcoming = () => st.fwd.length + pool().length;
const current = () => (st.cur ? byPos(st.cur) : null);

// ---------- 畫面 ----------
function only(id) {
  for (const s of ['loading', 'login', 'not-ready', ...INTRO, 'board', 'done', 'ending']) $(`#${s}`).hidden = s !== id;
  document.body.classList.toggle('theme-red', id === 'ending');
  document.body.classList.toggle('theme-green', INTRO.includes(id)); // 開場三頁墨綠、抽籤米白、結尾酒紅
  document.body.classList.toggle('on-title', id === 'intro-0');
  document.body.classList.toggle('dense', id === 'intro-1'); // 規則卡片較寬，收掉兩側裝飾
  // 開場和結束放 We Wish You a Merry Christmas，抽籤過程放 Wintery loop
  if (INTRO.includes(id)) audio.scene('intro');
  else if (id === 'board') audio.scene('main');
  else if (id === 'done' || id === 'ending') audio.scene('done');
}

/** 目前畫面上看得到的那一區 */
const visibleSection = () => [...INTRO, 'board', 'done', 'ending'].map((id) => $(`#${id}`)).find((el) => !el.hidden);

function updateUi() {
  const no = $('#no');
  const finished = !st.cur && !upcoming();
  const inIntro = intro !== null;
  no.hidden = !ready || finished || inIntro;
  no.textContent = `No.${st.done.length + 1}`;
  $('#putback').disabled = !st.cur || inIntro;
  $('#absent').disabled = !st.cur || inIntro;
  $('#absent-n').textContent = st.absent.length;
  const onDone = !$('#done').hidden;
  const onEnd = !$('#ending').hidden;
  let label;
  if (inIntro) label = intro < 2 ? '下一頁' : '開始抽籤';
  else if (onEnd) label = '活動結束';
  else if (onDone) label = '結尾頁';
  else label = st.cur ? (upcoming() ? '下一組' : '完成最後一組') : (upcoming() ? '抽出注音' : '已全部抽完');
  $('#next').firstChild.textContent = `${label} `;
  $('#next').disabled = onEnd || (!inIntro && finished && !onDone);
  $('#prev').firstChild.textContent = inIntro || (!st.cur && !st.done.length) ? '上一頁 ' : '上一步 ';
  $('#prev').disabled = intro === 0;
}

/** 依字數決定方塊大小：6 個以內一排，7 個以上分兩排 */
function layout(count, list = $('#tiles'), { max = 14.5, maxVh = 40 } = {}) {
  const vw = window.innerWidth / 100;
  const vh = window.innerHeight / 100;
  const rows = count <= 6 ? 1 : 2;
  const per = Math.ceil(count / rows);
  const gap = (rows === 1 ? 2.6 : 1.8) * vw;
  const tile = Math.min(max * vw, (84 * vw - gap * (per - 1)) / per, (rows === 1 ? maxVh : 27) * vh);
  list.style.setProperty('--tile', `${tile}px`);
  list.style.setProperty('--gap', `${gap}px`);
  list.style.setProperty('--rowmax', `${per * tile + (per - 1) * gap + 1}px`);
  if (list.id === 'tiles') document.body.classList.toggle('dense', rows > 1);
}

/** 結尾頁：4 格「聖誕快樂」 */
function buildEnding() {
  const list = $('#end-tiles');
  list.replaceChildren(...ENDING.map((hz) => h('li', { class: 'tile' }, h('span', { class: 'g', text: hz }))));
  layout(ENDING.length, list, { max: 13, maxVh: 30 });
  $('#end-sub').textContent = still() ? '感謝大家今天的參與，祝福大家聖誕快樂' : '感謝大家今天的參與';
}

/** 主題頁：每格同時放注音和國字，翻牌時切換 */
function buildTitle(showHanzi) {
  const list = $('#title-tiles');
  list.replaceChildren(...TITLE.map(([zy, hz]) => h('li', { class: 'tile' }, h('span', { class: 'g', text: zy }), h('span', { class: 'hz', text: hz }))));
  layout(TITLE.length, list, { max: 11.5, maxVh: 28 });
  gsap?.set(list.querySelectorAll(showHanzi ? '.g' : '.hz'), { autoAlpha: 0 });
  if (!gsap) list.querySelectorAll(showHanzi ? '.g' : '.hz').forEach((el) => { el.hidden = true; });
}

function flakeIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-flake');
  svg.append(use);
  return svg;
}

function buildBoard() {
  const c = current();
  const list = $('#tiles');
  if (c) {
    const chars = [...c.receiver.wish];
    $('#q').textContent = '這串注音，是誰的願望？';
    $('#q').classList.remove('ghost');
    list.setAttribute('aria-label', `注音：${chars.join(' ')}`);
    list.replaceChildren(...chars.map((ch) => h('li', { class: 'tile' }, h('span', { class: 'g', text: ch }))));
    layout(chars.length);
    const same = chain.filter((x) => x.receiver.wish === c.receiver.wish).length;
    $('#dup').hidden = same < 2;
    $('#dup').textContent = `有 ${same} 組注音一模一樣，抽到的人可能不只一位`;
  } else {
    $('#q').textContent = '這串注音，是誰的願望？';
    $('#q').classList.add('ghost'); // 空白頁不顯示文字，但保留位置讓方塊不會跳動
    list.setAttribute('aria-label', '等待抽出注音');
    list.replaceChildren(...Array.from({ length: 4 }, () => h('li', { class: 'tile blank' }, flakeIcon())));
    layout(4);
    $('#dup').hidden = true;
  }
}

function showDone() {
  only('done');
  document.body.classList.remove('dense');
  $('#done-sub').textContent = st.absent.length
    ? `還有 ${st.absent.length} 組缺席，可以在「缺席」裡放回再抽。`
    : '謝謝大家，聖誕快樂！';
  updateUi();
  if (!still()) gsap.from('#done > *', { y: 30, autoAlpha: 0, stagger: 0.15, duration: 0.7, ease: 'back.out(1.6)' });
}

function showStatic() {
  tl?.kill();
  stopTitleLoop();
  if (intro !== null) {
    only(INTRO[intro]);
    if (gsap) gsap.set(`#${INTRO[intro]}, #${INTRO[intro]} *`, { clearProps: 'all' });
    if (intro === 0) buildTitle(true);
    updateUi();
    return;
  }
  if (!st.cur && !upcoming()) return showDone();
  only('board');
  buildBoard();
  if (gsap) gsap.set(['#board', '#q', '#tiles .tile'], { clearProps: 'all' });
  updateUi();
}

// ---------- 動畫 ----------
/** 舊方塊收起 → 換內容 → 新方塊一個個浮現 */
function swapBoard() {
  if (!st.cur && !upcoming()) {
    if (still()) return showDone();
    tl = gsap.timeline().to('#tiles .tile', { y: -20, autoAlpha: 0, scale: 0.9, stagger: 0.03, duration: 0.25, ease: 'power2.in' }).add(showDone);
    return;
  }
  if (still()) { only('board'); buildBoard(); updateUi(); return; }
  const drawing = !!st.cur;
  tl = gsap.timeline()
    .to('#q', { autoAlpha: 0, duration: 0.2 })
    .to('#tiles .tile', { y: -20, autoAlpha: 0, scale: 0.9, stagger: 0.03, duration: 0.25, ease: 'power2.in' }, '<')
    .add(() => {
      only('board');
      buildBoard();
      updateUi();
      // 新方塊要等它們產生後才能指定動畫，所以在這裡接上進場的時間軸
      tl = enterBoard(drawing);
    });
}

function enterBoard(drawing) {
  const tiles = $('#tiles').querySelectorAll('.tile');
  const t = gsap.timeline()
    .fromTo('#q', { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.4 })
    .fromTo(tiles, { y: drawing ? 70 : 30, scale: drawing ? 0.35 : 0.8, autoAlpha: 0 }, {
      y: 0, scale: 1, autoAlpha: 1, duration: drawing ? 0.6 : 0.4, ease: drawing ? 'back.out(2.2)' : 'back.out(1.6)',
      stagger: drawing ? 0.16 : 0.05,
    }, '<0.05');
  if (drawing) {
    // 注音本身再彈一次，讓「出現」更明顯
    t.fromTo($('#tiles').querySelectorAll('.g'), { scale: 0, rotation: -25, autoAlpha: 0 }, {
      scale: 1, rotation: 0, autoAlpha: 1, duration: 0.8, stagger: 0.16, ease: 'elastic.out(1, 0.5)',
    }, '<0.2')
      .to('.deco .spin', { rotation: '+=60', duration: 1.2, ease: 'power2.out' }, 0);
  }
  else if (st.done.length) {
    t.fromTo('#no', { scale: 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' }, 0); // 空白頁換到新編號
  }
  return t;
}

/** 開場頁的進場動畫 */
function enterIntro(n) {
  const page = $(`#${INTRO[n]}`);
  const t = gsap.timeline();
  if (n === 0) {
    // 注音方塊彈出，之後交給 startTitleLoop() 在注音和國字之間輪流翻牌
    const tiles = [...page.querySelectorAll('.tile')];
    gsap.set(tiles, { transformPerspective: 900 });
    t.fromTo('.intro-kicker', { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5 })
      .fromTo(tiles, { y: 70, scale: 0.35, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.7, stagger: 0.15, ease: 'back.out(2.2)' }, '<0.1')
      .fromTo(page.querySelectorAll('.g'), { scale: 0, rotation: -25 }, { scale: 1, rotation: 0, duration: 0.9, stagger: 0.15, ease: 'elastic.out(1, 0.5)' }, '<0.2')
      .fromTo('.intro-sub', { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6 }, '>-0.3')
      .add(startTitleLoop);
  } else if (n === 1) {
    t.fromTo(page.querySelector('.intro-h'), { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.45 })
      .fromTo(page.querySelectorAll('.rule'), { y: 50, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.18, ease: 'back.out(1.6)' }, '<0.1')
      .fromTo(page.querySelectorAll('.rule-n'), { scale: 0 }, { scale: 1, duration: 0.6, stagger: 0.18, ease: 'elastic.out(1, 0.55)' }, '<0.25');
  } else {
    t.fromTo(page.querySelector('.intro-h'), { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.45 })
      .fromTo(page.querySelector('.note-card'), { y: 30, scale: 0.94, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.6, ease: 'back.out(1.5)' }, '<0.1')
      .fromTo(page.querySelector('.note-i'), { scale: 0, rotation: -20 }, { scale: 1, rotation: 0, duration: 0.8, ease: 'elastic.out(1, 0.5)' }, '<0.2')
      .fromTo(page.querySelectorAll('.note-line'), { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5, stagger: 0.35 }, '<0.2');
  }
  return t;
}

/** 一格一格翻面；toHanzi 為 true 時翻成國字，否則翻回注音 */
function flipTitle(t, tiles, toHanzi, at) {
  tiles.forEach((tile, i) => {
    const s0 = at + i * 0.28;
    const g = tile.querySelector('.g');
    const hz = tile.querySelector('.hz');
    t.to(tile, { rotationY: 90, duration: 0.4, ease: 'power2.in' }, s0)
      .set(g, { autoAlpha: toHanzi ? 0 : 1 }, s0 + 0.4)
      .set(hz, { autoAlpha: toHanzi ? 1 : 0 }, s0 + 0.4)
      .to(tile, { rotationY: 0, duration: 0.7, ease: 'back.out(1.8)' }, s0 + 0.4);
  });
  return at + (tiles.length - 1) * 0.28 + 1.1; // 最後一格翻完的時間
}

/** 主題頁輪播：注音停 2 秒 → 翻成國字停 3.5 秒 → 翻回注音，一直重複到按空白鍵 */
function startTitleLoop() {
  titleLoop?.kill();
  const tiles = [...$('#title-tiles').querySelectorAll('.tile')];
  const t = gsap.timeline({ repeat: -1 });
  const shownHanzi = flipTitle(t, tiles, true, 2);
  t.to('.deco .spin', { rotation: '+=60', duration: 1.6, ease: 'power2.out' }, 2);
  flipTitle(t, tiles, false, shownHanzi + 3.5);
  titleLoop = t;
}

/** 結尾頁：方塊固定「聖誕快樂」，下方小字在中英文之間輪播 */
function enterEnding() {
  const tiles = [...$('#end-tiles').querySelectorAll('.tile')];
  return gsap.timeline()
    .fromTo('#ending .intro-kicker', { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5 })
    .fromTo(tiles, { y: 70, scale: 0.35, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.7, stagger: 0.15, ease: 'back.out(2.2)' }, '<0.1')
    .fromTo('#end-sub', { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6 }, '>-0.3')
    .add(startEndingLoop);
}

function startEndingLoop() {
  titleLoop?.kill();
  const sub = $('#end-sub');
  const t = gsap.timeline({ repeat: -1 });
  const say = (text, at) => t.to(sub, { autoAlpha: 0, duration: 0.4 }, at)
    .call(() => { sub.textContent = text; }, null, at + 0.4)
    .to(sub, { autoAlpha: 1, duration: 0.6 }, at + 0.4);
  say('Merry Christmas', 4);
  say('感謝大家今天的參與', 8);
  t.to({}, { duration: 4 }, 9); // 每句停約 4 秒
  titleLoop = t;
}

function goEnding() {
  skip();
  leaveThen(() => {
    only('ending');
    buildEnding();
    updateUi();
    if (!still()) tl = enterEnding();
  });
}

function stopTitleLoop() {
  titleLoop?.kill();
  titleLoop = null;
}

/** 收起目前畫面，再執行 show() 換到下一個畫面 */
function leaveThen(show) {
  const from = visibleSection();
  if (still() || !from) { show(); return; }
  tl = gsap.timeline()
    .to(from, { y: -20, autoAlpha: 0, duration: 0.3, ease: 'power2.in' })
    .add(() => { gsap.set(from, { clearProps: 'all' }); show(); });
}

function goIntro(n) {
  skip();
  stopTitleLoop();
  intro = n;
  leaveThen(() => {
    only(INTRO[n]);
    if (n === 0) buildTitle(still());
    updateUi();
    if (!still()) tl = enterIntro(n);
  });
}

function leaveIntro() {
  skip();
  stopTitleLoop();
  intro = null;
  leaveThen(() => {
    if (!st.cur && !upcoming()) { showDone(); return; }
    only('board');
    buildBoard();
    updateUi();
    if (!still()) tl = enterBoard(!!st.cur);
  });
}

/** 裝飾輕輕上下飄動 */
function floatDeco() {
  if (still()) return;
  document.querySelectorAll('.deco .d').forEach((el) => {
    gsap.to(el, { y: gsap.utils.random(-14, -6), duration: gsap.utils.random(2.6, 4.2), ease: 'sine.inOut', yoyo: true, repeat: -1, delay: gsap.utils.random(0, 2) });
  });
}

function snow() {
  const box = $('#flakes');
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 55; i++) {
    const e = document.createElement('i');
    const size = Math.random() * 6 + 4;
    e.className = Math.random() < 0.6 ? 'flake warm' : 'flake';
    e.style.setProperty('--s', `${size.toFixed(1)}px`);
    e.style.setProperty('--l', `${(Math.random() * 100).toFixed(2)}%`);
    e.style.setProperty('--o', (0.6 + Math.random() * 0.35).toFixed(2));
    e.style.setProperty('--d', `${(10 + Math.random() * 10).toFixed(1)}s`);
    e.style.setProperty('--delay', `${(-Math.random() * 20).toFixed(1)}s`);
    e.style.setProperty('--x', `${(Math.random() * 80 - 40).toFixed(0)}px`);
    e.style.setProperty('--t', `${(Math.random() * 92).toFixed(1)}%`);
    frag.append(e);
  }
  box.append(frag);
}

// ---------- 操作 ----------
function next() {
  if (!ready) return;
  if (tl?.isActive()) { skip(); return; } // 動畫進行中再按一次：直接跳到結果
  if (intro !== null) { if (intro < 2) goIntro(intro + 1); else leaveIntro(); return; }
  if (!$('#ending').hidden) return; // 結尾頁是最後一頁
  if (!$('#done').hidden) { goEnding(); return; }
  if (st.cur) {
    // 揭曉完這組 → 先回到雪花空白頁，下一次按才抽新的一組（最後一組揭曉完會直接進結束畫面）
    st.done.push(st.cur);
    st.cur = null;
    save();
    swapBoard();
    return;
  }
  if (st.fwd.length) {
    st.cur = st.fwd.pop(); // 回上一組之後再往前：回到原本那一組，不重新抽
  } else {
    const list = pool();
    if (list.length) st.cur = list[Math.floor(Math.random() * list.length)].position;
  }
  save();
  swapBoard();
}

/** 往回一步：注音頁 → 它前面的空白頁；空白頁 → 上一組的注音（之後按下一步會依原順序回來） */
function prev() {
  if (!ready) return;
  if (intro !== null) { if (intro > 0) goIntro(intro - 1); return; }
  skip();
  if (!$('#ending').hidden) { stopTitleLoop(); leaveThen(showDone); return; } // 結尾頁 → 回到「所有願望都送達了」
  if (st.cur) {
    st.fwd.push(st.cur);
    st.cur = null;
  } else {
    if (!st.done.length) { goIntro(2); return; } // 第一組前的空白頁：回到小提醒頁
    st.cur = st.done.pop();
  }
  save();
  swapBoard();
}

function dropCurrent(markAbsent) {
  if (!st.cur) return;
  skip();
  if (markAbsent) st.absent.push(st.cur);
  st.cur = null;
  save();
  swapBoard();
}

function renderAbsent() {
  const ul = $('#absent-ul');
  ul.replaceChildren();
  if (!st.absent.length) { ul.append(h('li', {}, h('span', { class: 'muted', text: '目前沒有缺席的組別' }))); return; }
  for (const p of st.absent) {
    const c = byPos(p);
    ul.append(h('li', {},
      h('span', { text: `送禮者：${c ? c.giver.nickname : `第 ${p} 組`}` }),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => {
        st.absent = st.absent.filter((x) => x !== p);
        save(); renderAbsent();
        if (!$('#done').hidden) showStatic(); else updateUi();
      } }, '放回')));
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function showHint(on) {
  const el = $('#hint');
  if (!on) { el.hidden = true; return; }
  const c = current();
  el.textContent = c ? `送禮者：${c.giver.nickname}` : '還沒有抽出注音';
  el.hidden = false;
}

// ---------- 載入與登入 ----------
function showLogin() {
  setToken('');
  ready = false;
  only('login');
  $('#ctrl').hidden = true;
  updateUi();
  $('#password').focus();
}

async function load() {
  if (!getToken()) return showLogin();
  try {
    const d = await api('adminOverview', { adminToken: getToken() });
    if (d.draw.state !== 'ready') {
      only('not-ready');
      $('#not-ready').textContent = d.draw.state === 'insufficient'
        ? '報名人數不足 2 人，沒有產生配對。'
        : '還沒有產生配對。12/11 13:00 抽籤開放後，這一頁才會有內容。';
      return;
    }
    chain = d.chain;
    saveKey = `xmas.show2.${d.draw.createdAt}`;
    const saved = store.get(saveKey, null);
    const valid = (p) => !!byPos(p);
    st = {
      done: (saved?.done || []).filter(valid),
      absent: (saved?.absent || []).filter(valid),
      cur: saved?.cur && valid(saved.cur) ? saved.cur : null,
      fwd: (saved?.fwd || []).filter(valid),
    };
    ready = true;
    $('#ctrl').hidden = false;
    // 還沒開始抽的話，先播開場；已經抽到一半（例如重新整理）就直接回到抽籤畫面
    const fresh = !st.done.length && !st.cur && !st.absent.length;
    if (fresh) {
      intro = 0;
      only('intro-0');
      buildTitle(still());
      updateUi();
      if (!still()) tl = enterIntro(0);
    } else {
      intro = null;
      showStatic();
    }
  } catch (err) {
    if (err.status === 401) return showLogin();
    only('loading');
    $('#loading').textContent = `${err.message}，請稍後重新整理。`;
  }
}

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#login-btn');
  const errBox = $('#login-error');
  errBox.hidden = true;
  setBusy(btn, true, '登入中…');
  try {
    const res = await api('adminLogin', { password: $('#password').value });
    setToken(res.adminToken);
    $('#password').value = '';
    await load();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
  } finally {
    setBusy(btn, false);
  }
});

$('#next').addEventListener('click', next);
$('#prev').addEventListener('click', prev);
$('#putback').addEventListener('click', () => dropCurrent(false));
$('#absent').addEventListener('click', () => dropCurrent(true));
$('#absent-list').addEventListener('click', () => { renderAbsent(); $('#absent-dialog').showModal(); });
$('#fullscreen').addEventListener('click', toggleFullscreen);
$('#intro-btn').addEventListener('click', () => goIntro(0));
$('#mute').addEventListener('click', toggleMute);

function toggleMute() {
  audio.toggleMute();
  muteLabel();
}
function muteLabel() { $('#mute').firstChild.textContent = audio.isMuted() ? '開聲音 ' : '靜音 '; }
muteLabel();
$('#reset').addEventListener('click', () => {
  if (!confirm('確定要重新開始嗎？已抽過和缺席的紀錄都會清除，編號從 No.1 重新開始。')) return;
  st = { done: [], absent: [], cur: null, fwd: [] };
  intro = null;
  save(); showStatic();
});

// 空白鍵、方向鍵右／下、Enter、PageDown（簡報筆）是下一步；方向鍵左／上、PageUp 回上一組；按住 H 看送禮者
// 瀏覽器要等使用者互動後才能出聲：第一次按鍵或點擊時啟動音訊
document.addEventListener('pointerdown', () => audio.unlock());
document.addEventListener('keydown', (e) => {
  audio.unlock();
  if (!ready || $('#absent-dialog').open || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'h' || e.key === 'H') { showHint(true); return; }
  if (e.repeat) return;
  if ((tag === 'BUTTON' || tag === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
  if ([' ', 'ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].includes(e.key)) { e.preventDefault(); next(); }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 'm' || e.key === 'M') toggleMute();
});
document.addEventListener('keyup', (e) => { if (e.key === 'h' || e.key === 'H') showHint(false); });
window.addEventListener('blur', () => showHint(false));

window.addEventListener('resize', () => {
  if (!$('#board').hidden) layout($('#tiles').childElementCount || 4);
  if (!$('#intro-0').hidden) layout(TITLE.length, $('#title-tiles'), { max: 11.5, maxVh: 28 });
  if (!$('#ending').hidden) layout(ENDING.length, $('#end-tiles'), { max: 13, maxVh: 30 });
});

// 滑鼠不動 3 秒後，控制列變淡
let idleTimer;
const wake = () => { $('#ctrl').classList.remove('dim'); clearTimeout(idleTimer); idleTimer = setTimeout(() => $('#ctrl').classList.add('dim'), 3000); };
document.addEventListener('mousemove', wake);
wake();

snow();
floatDeco();
load();
