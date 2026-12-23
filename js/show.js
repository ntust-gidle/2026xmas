// 現場投影頁：每按一次隨機抽出一串注音，畫面只顯示注音，不顯示人名。
// 主持人按住 H 才會在角落看到送禮者。進度存在這台電腦的瀏覽器，重新整理後可以接著進行。
// show.html?demo 是示範版：用假的注音和得獎者，不登入、不連後端、沒有「按住 H 看送禮者」，給別人試玩用。
import { $, api, h, reducedMotion, setBusy, store, toast } from './common.js';
import * as audio from './show-audio.js';

const gsap = window.gsap;
const TOKEN_KEY = 'xmas.adminToken';
const SVG_NS = 'http://www.w3.org/2000/svg';
const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
const setToken = (t) => { try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* 略過 */ } };

let chain = [];
let saveKey = '';
let st = { done: [], absent: [], cur: null, fwd: [], first: [] }; // first：要提早離開的人（報名編號），他送禮的那組會先抽
let tl = null;
let ready = false;
let intro = null; // 開場頁 0～2；null 表示在抽籤畫面
let titleLoop = null; // 主題頁注音／國字輪播
let award = null; // 頒獎頁：{ i: 第幾個獎, shown: 是否已揭曉 }；null 表示不在頒獎頁
let winners = []; // 每個獎的得獎者 { name }：揭曉時從試算表「頒獎」工作表讀取，手動選擇是備用
let vote = null; // 投票頁：{ state, count, busy, error }；null 表示不在投票頁
let voteArmed = 0; // 截止投票要按兩次，避免誤觸
let revealing = false; // 正在向試算表讀得獎者

/** 跳過目前的動畫，直接到最後畫面 */
function skip() { tl?.progress(1); }

const INTRO = ['intro-0', 'intro-1', 'intro-2'];
const ENDING = ['聖', '誕', '快', '樂'];
const AWARDS = [
  { name: '最佳穿搭', desc: '今天最有聖誕氣氛的你', icon: 'i-sweater' },
  { name: '最用心包裝', desc: '還沒拆開，就讓人心動', icon: 'i-gift' },
  { name: '最懂你的聖誕老人', desc: '注音再難，也猜進你心裡', icon: 'i-santa-hat' },
];
const DEMO = new URLSearchParams(location.search).has('demo');
const DEMO_WISHES = ['ㄇㄚㄎㄜㄅㄟ', 'ㄕㄡㄊㄠ', 'ㄨㄟㄐㄧㄣ', 'ㄒㄧㄤㄒㄩㄣㄌㄚㄓㄨ', 'ㄑㄧㄠㄎㄜㄌㄧ', 'ㄌㄜㄍㄠ', 'ㄕㄨ', 'ㄨㄟㄐㄧㄣ'];
const DEMO_WINNERS = ['小麋鹿', '薑餅人', '胡桃鉗'];
const TITLE = [['ㄕ', '聖'], ['ㄉ', '誕'], ['ㄐ', '交'], ['ㄏ', '換'], ['ㄉ', '大'], ['ㄕ', '賞']];

const still = () => !gsap || reducedMotion();
const byPos = (p) => chain.find((c) => c.position === p);
const save = () => store.set(saveKey, st);
// 只保存手動選的得獎者；試算表讀到的每次揭曉都重新讀，預演後清空試算表就不會留下舊名字
const saveWinners = () => store.set(`${saveKey}.awards`, winners.map((w) => (w?.manual ? w : null)));
const pool = () => chain.filter((c) => !st.done.includes(c.position) && !st.absent.includes(c.position) && !st.fwd.includes(c.position) && c.position !== st.cur);
const isFirst = (c) => st.first.includes(c.giver.id); // 只看送禮者，收禮的那組照樣隨機
const upcoming = () => st.fwd.length + pool().length;
const current = () => (st.cur ? byPos(st.cur) : null);

// ---------- 畫面 ----------
function only(id) {
  for (const s of ['loading', 'login', 'not-ready', ...INTRO, 'board', 'done', 'vote', 'award', 'ending']) $(`#${s}`).hidden = s !== id;
  document.body.classList.toggle('theme-red', id === 'ending' || id === 'award' || id === 'vote'); // 頒獎頁和結尾頁都是酒紅
  document.body.classList.toggle('theme-green', INTRO.includes(id)); // 開場三頁墨綠、抽籤米白、結尾酒紅
  document.body.classList.toggle('on-title', id === 'intro-0');
  document.body.classList.toggle('dense', id === 'intro-1'); // 規則卡片較寬，收掉兩側裝飾
  // 開場和結束放 We Wish You a Merry Christmas，抽籤過程放 Wintery loop
  if (INTRO.includes(id)) audio.scene('intro');
  else if (id === 'board') audio.scene('main');
  else if (id === 'done' || id === 'vote' || id === 'award' || id === 'ending') audio.scene('done');
}

/** 目前畫面上看得到的那一區 */
const visibleSection = () => [...INTRO, 'board', 'done', 'vote', 'award', 'ending'].map((id) => $(`#${id}`)).find((el) => !el.hidden);

function updateUi() {
  const no = $('#no');
  const finished = !st.cur && !upcoming();
  const inIntro = intro !== null;
  no.hidden = !ready || finished || inIntro;
  no.textContent = `No.${st.done.length + 1}`;
  $('#putback').disabled = !st.cur || inIntro;
  $('#absent').disabled = !st.cur || inIntro;
  $('#absent-n').textContent = st.absent.length;
  $('#first-n').textContent = st.first.length;
  $('#first-list').hidden = DEMO || finished;
  const onDone = !$('#done').hidden;
  const onEnd = !$('#ending').hidden;
  const onAward = award !== null;
  $('#award-pick').hidden = !onAward || DEMO;
  const onVote = vote !== null;
  $('#vote-skip').hidden = !onVote || vote.state === 'closed';
  $('#vote-reopen').hidden = !onVote || vote.state !== 'closed' || DEMO;
  let label;
  if (inIntro) label = intro < 2 ? '下一頁' : '開始抽籤';
  else if (onEnd) label = '活動結束';
  else if (onVote) label = vote.busy ? '處理中…' : vote.state === 'open' ? '截止並結算' : vote.state === 'closed' ? '頒獎' : '開放投票';
  else if (onAward) label = !award.shown ? (revealing ? (DEMO ? '揭曉中…' : '讀取試算表…') : '揭曉得獎者') : (award.i < AWARDS.length - 1 ? '下一個獎項' : '結尾頁');
  else if (onDone) label = '投票';
  else label = st.cur ? (upcoming() ? '下一組' : '完成最後一組') : (upcoming() ? '抽出注音' : '已全部抽完');
  $('#next').firstChild.textContent = `${label} `;
  $('#next').disabled = onEnd || (!inIntro && finished && !onDone && !onAward && !onVote);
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

function icon(id, cls) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}
const flakeIcon = () => icon('i-flake');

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
  tl = null; // 不留著，否則下一步的 skip() 會把已中止的轉場補播完，跳到錯的頁面
  stopTitleLoop();
  if (intro !== null) {
    only(INTRO[intro]);
    if (gsap) gsap.set(`#${INTRO[intro]}, #${INTRO[intro]} *`, { clearProps: 'all' });
    if (intro === 0) buildTitle(true);
    updateUi();
    return;
  }
  if (award !== null) {
    only('award');
    buildAward();
    if (gsap) gsap.set('#award, #award *', { clearProps: 'all' });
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

// ---------- 投票 ----------
function buildVote() {
  const open = vote.state === 'open';
  $('#vote-title').textContent = vote.state === 'closed' ? '投票截止' : '選出今天的三位得獎者';
  $('#vote-body').hidden = vote.state === 'closed';
  $('#vote-qr').hidden = DEMO;
  $('#vote-count').textContent = vote.error || (vote.state === 'closed' ? `共 ${vote.count} 人投票，準備揭曉！`
    : open ? `已投票 ${vote.count} 人` : '正在開放投票…');
}

/** start：還沒開放才開放（已截止就維持截止）；open：重新開放；close：截止；status：只更新人數 */
async function syncVote(op) {
  const v = vote;
  if (!v || v.busy) return;
  v.busy = op !== 'status';
  if (v.busy) v.seq += 1;
  const { seq } = v;
  updateUi();
  try {
    const call = (o) => (DEMO
      ? { state: o === 'close' ? 'closed' : 'open', count: Math.min(8, v.count + (o === 'status' ? 1 : 0)) }
      : api('adminVote', { adminToken: getToken(), op: o }));
    let d = await call(op === 'start' ? 'status' : op);
    if (op === 'start' && d.state === 'idle') d = await call('open');
    // 查人數的回應可能比「截止」晚到，不要讓舊狀態蓋掉新的
    if (seq === v.seq) Object.assign(v, { state: d.state, count: d.count, error: '' });
  } catch (err) {
    if (err.status === 401 && vote === v) { vote = null; showLogin(); return; }
    if (op !== 'status') v.error = `連不上投票系統（${err.message}），可以再按一次，或按「跳過投票」`;
  }
  if (op !== 'status') v.busy = false;
  if (vote !== v) return; // 等待期間已經換頁
  buildVote();
  updateUi();
}

function goVote() {
  skip();
  award = null;
  voteArmed = 0;
  const v = { state: '', count: 0, busy: false, error: '', seq: 0 };
  vote = v;
  leaveThen(() => {
    only('vote');
    buildVote();
    updateUi();
    if (!still()) tl = gsap.timeline().fromTo('#vote > *', { y: 24, autoAlpha: 0 }, { y: 0, autoAlpha: 1, stagger: 0.12, duration: 0.5, ease: 'power2.out' });
    syncVote('start'); // 第一次進來就開放投票；已經截止過就維持截止
  });
}

function nextVote() {
  if (vote.busy) return;
  if (vote.state === 'closed') { goAward(0); return; }
  if (vote.state !== 'open') { syncVote('start'); return; }
  if (Date.now() - voteArmed > 4000) { voteArmed = Date.now(); toast('再按一次就截止並結算'); return; }
  voteArmed = 0;
  syncVote('close');
}
setInterval(() => { if (vote?.state === 'open') syncVote('status'); }, 5000);

// ---------- 頒獎 ----------
/** 依目前的獎項和是否揭曉，畫出問號卡或得獎者 */
function buildAward() {
  const a = AWARDS[award.i];
  $('#award-kicker').textContent = `AWARDS · ${award.i + 1} / ${AWARDS.length}`;
  $('#award-name').textContent = a.name;
  $('#award-desc').textContent = a.desc;
  const card = $('#award-card');
  card.replaceChildren();
  if (!award.shown) {
    card.className = 'award-card soft is-mystery';
    card.append(icon(a.icon, 'award-i'), h('span', { class: 'award-q', text: '?', 'aria-hidden': 'true' }));
    return;
  }
  const w = winners[award.i];
  card.className = 'award-card soft is-name';
  card.append(icon(a.icon, 'award-i'), h('p', { class: `award-winner${w ? '' : ' empty'}`, text: w ? w.name : '還沒選擇得獎者' }));
}

function goAward(i, shown = false) {
  skip();
  stopTitleLoop();
  vote = null;
  award = { i, shown };
  leaveThen(() => {
    only('award');
    buildAward();
    updateUi();
    if (!still()) tl = gsap.timeline()
      .fromTo('#award-kicker', { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.4 })
      .fromTo('#award-name', { y: 24, scale: 0.9, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.7, ease: 'back.out(1.8)' }, '<0.1')
      .fromTo('#award-desc', { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5 }, '<0.3')
      .fromTo('#award-card', { y: 50, scale: 0.85, autoAlpha: 0 }, { y: 0, scale: 1, autoAlpha: 1, duration: 0.7, ease: 'back.out(1.6)' }, '<0.1');
  });
}

/** 問號卡一邊抖動、一邊向試算表讀得獎者；讀到後翻面揭曉 */
async function revealAward() {
  const i = award.i;
  const card = $('#award-card');
  revealing = true;
  updateUi();
  const shake = still() ? null : gsap.to(card, { rotation: -4, duration: 0.08, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  const minShake = new Promise((r) => setTimeout(r, still() ? 0 : 700)); // 至少抖一下，製造懸念
  let name = '';
  let failed = null;
  let dup = false;
  try {
    if (DEMO) throw Object.assign(new Error('demo'), { demo: true });
    const d = await api('adminAwards', { adminToken: getToken() });
    const row = d.awards.find((x) => x.award === AWARDS[i].name) || d.awards[i];
    name = row?.winner || '';
    dup = !!name && d.awards.some((x) => x !== row && x.winner === name);
  } catch (err) {
    if (err.demo) name = DEMO_WINNERS[i];
    else if (err.status === 401) { shake?.kill(); revealing = false; showLogin(); return; }
    else failed = err;
  }
  await minShake;
  shake?.kill();
  if (gsap) gsap.set(card, { rotation: 0 });
  revealing = false;
  if (award === null || award.i !== i || award.shown) { updateUi(); return; } // 讀取期間已經換頁
  if (dup) { // 工作人員手動改名單時可能填到同一個人
    updateUi();
    toast(`「${name}」在「頒獎」工作表出現兩次，三個獎項要是不同人，請先修改`);
    return;
  }
  if (name) winners[i] = { name };
  else if (!winners[i]?.manual) winners[i] = null; // 試算表清空了，就不要沿用之前讀到的名字
  if (!winners[i]) {
    updateUi();
    toast(failed ? `讀不到試算表（${failed.message}），可以用「手動選擇得獎者」` : `試算表「頒獎」工作表還沒填「${AWARDS[i].name}」的得獎者`);
    return;
  }
  award.shown = true;
  if (still()) { buildAward(); updateUi(); return; }
  tl = gsap.timeline()
    .set(card, { transformPerspective: 1000 })
    .to(card, { rotationY: 90, rotation: 0, scale: 0.95, duration: 0.35, ease: 'power2.in' })
    .add(() => {
      buildAward();
      updateUi();
      gsap.fromTo(card.querySelector('.award-winner'), { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5, delay: 0.35 });
    })
    .fromTo(card, { rotationY: -90, scale: 0.95 }, { rotationY: 0, scale: 1, duration: 0.8, ease: 'back.out(1.7)' })
    .add(() => {
      confetti();
      gsap.to('.deco .spin', { rotation: '+=90', duration: 1.4, ease: 'power2.out' }); // 不放進時間軸，免得拖長「動畫中」的時間
    }, '<0.1');
}

/** 揭曉時從卡片中央灑出彩帶 */
function confetti() {
  const stage = $('#stage');
  const r = $('#award-card').getBoundingClientRect();
  for (let i = 0; i < 46; i++) {
    const p = h('i', { class: `confetti c${(i % 4) + 1}` });
    stage.append(p);
    const ang = gsap.utils.random(-Math.PI, 0);
    const dist = gsap.utils.random(180, 520);
    gsap.set(p, { left: r.left + r.width / 2, top: r.top + r.height * 0.4, rotation: gsap.utils.random(0, 360) });
    gsap.timeline({ onComplete: () => p.remove() })
      .to(p, { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist * 0.8, rotation: '+=' + gsap.utils.random(180, 540), duration: 0.9, ease: 'power3.out' })
      .to(p, { y: '+=' + gsap.utils.random(260, 480), autoAlpha: 0, duration: gsap.utils.random(1.2, 1.8), ease: 'power1.in' });
  }
}

/** 選擇得獎者的名單：依送禮組別編號排列，還沒抽到的排在最後 */
function openPicker() {
  if (award === null) return;
  skip();
  $('#award-dialog-h').textContent = `選擇得獎者：${AWARDS[award.i].name}`;
  $('#award-filter').value = '';
  renderPicker();
  $('#award-dialog').showModal();
  $('#award-filter').focus();
}

function renderPicker() {
  const q = $('#award-filter').value.trim().toLowerCase();
  const no = (c) => st.done.indexOf(c.position) + 1 || Infinity;
  const people = chain.slice().sort((a, b) => no(a) - no(b) || a.position - b.position)
    .filter((c) => !q || c.giver.nickname.toLowerCase().includes(q));
  const cur = winners[award.i]?.name;
  const taken = (c) => winners.some((w, i) => i !== award.i && w?.name === c.giver.nickname); // 三個獎項要是不同人
  const ul = $('#award-ul');
  ul.replaceChildren(...people.map((c) => h('li', {}, h('button', {
    type: 'button', disabled: taken(c), 'aria-pressed': cur === c.giver.nickname ? 'true' : 'false',
    onclick: () => {
      winners[award.i] = { name: c.giver.nickname, manual: true };
      saveWinners();
      $('#award-dialog').close();
      if (award.shown) buildAward();
      updateUi();
    },
  }, h('span', { text: c.giver.nickname }), h('span', { class: 'no', text: taken(c) ? '已得獎' : no(c) === Infinity ? '未抽' : `No.${no(c)}` })))));
  if (!people.length) ul.append(h('li', {}, h('span', { class: 'muted', text: '找不到符合的暱稱' })));
}

function goEnding() {
  skip();
  award = null;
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
  award = null;
  vote = null;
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
  if (!ready || revealing) return;
  if (tl?.isActive()) { skip(); return; } // 動畫進行中再按一次：直接跳到結果
  if (intro !== null) { if (intro < 2) goIntro(intro + 1); else leaveIntro(); return; }
  if (!$('#ending').hidden) return; // 結尾頁是最後一頁
  if (award !== null) {
    // 頒獎：問號卡 → 讀試算表揭曉；揭曉後 → 下一個獎（最後一個獎之後到結尾頁）
    if (!award.shown) { revealAward(); return; }
    if (award.i < AWARDS.length - 1) goAward(award.i + 1); else goEnding();
    return;
  }
  if (vote !== null) { nextVote(); return; }
  if (!$('#done').hidden) { goVote(); return; }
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
    const all = pool();
    const early = all.filter(isFirst);
    const list = early.length ? early : all; // 優先名單的組別先抽完，才輪到其他人
    if (list.length) st.cur = list[Math.floor(Math.random() * list.length)].position;
  }
  save();
  swapBoard();
}

/** 往回一步：注音頁 → 它前面的空白頁；空白頁 → 上一組的注音（之後按下一步會依原順序回來） */
function prev() {
  if (!ready || revealing) return;
  if (intro !== null) { if (intro > 0) goIntro(intro - 1); return; }
  skip();
  if (!$('#ending').hidden) { goAward(AWARDS.length - 1, true); return; } // 結尾頁 → 回到最後一個獎（已揭曉）
  if (award !== null) {
    if (award.shown) { award.shown = false; showStatic(); return; } // 已揭曉 → 回到問號卡
    if (award.i > 0) goAward(award.i - 1, true);
    else goVote(); // 第一個獎 → 回到投票頁
    return;
  }
  if (vote !== null) { vote = null; leaveThen(showDone); return; } // 投票頁 → 回到「所有願望都送達了」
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

/** 優先名單：勾選要提早離開的人 */
function renderFirst() {
  const q = $('#first-filter').value.trim().toLowerCase();
  const people = chain.map((c) => c.giver).filter((g) => !q || g.nickname.toLowerCase().includes(q))
    .sort((a, b) => a.nickname.localeCompare(b.nickname, 'zh-Hant') || a.id - b.id);
  const same = (g) => chain.filter((c) => c.giver.nickname === g.nickname).length > 1;
  $('#first-ul').replaceChildren(...people.map((g) => h('li', {}, h('button', {
    type: 'button', 'aria-pressed': st.first.includes(g.id) ? 'true' : 'false',
    onclick: (e) => {
      st.first = st.first.includes(g.id) ? st.first.filter((x) => x !== g.id) : [...st.first, g.id];
      save();
      updateUi();
      e.currentTarget.setAttribute('aria-pressed', String(st.first.includes(g.id)));
    },
  }, h('span', { text: g.nickname }), same(g) ? h('span', { class: 'no', text: `編號 ${g.id}` }) : null))));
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
  if (!DEMO && !getToken()) return showLogin();
  try {
    const d = DEMO
      ? { draw: { state: 'ready', createdAt: 'demo' }, chain: DEMO_WISHES.map((wish, i) => ({ position: i + 1, giver: { nickname: '' }, receiver: { wish } })) }
      : await api('adminOverview', { adminToken: getToken() });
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
      first: (saved?.first || []).filter((id) => chain.some((c) => c.giver.id === id)),
    };
    winners = store.get(`${saveKey}.awards`, []) || [];
    if (!DEMO) api('adminAwards', { adminToken: getToken() }).catch(() => {}); // 先讓試算表建立「頒獎」工作表，工作人員才有地方填
    award = null;
    vote = null;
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
$('#first-list').addEventListener('click', () => { $('#first-filter').value = ''; renderFirst(); $('#first-dialog').showModal(); });
$('#first-filter').addEventListener('input', renderFirst);
// 關閉後不要停在按鈕上，否則按空白鍵會再打開名單，而不是下一步
for (const id of ['first-dialog', 'absent-dialog', 'award-dialog']) $(`#${id}`).addEventListener('close', () => document.activeElement?.blur());
$('#fullscreen').addEventListener('click', toggleFullscreen);
$('#intro-btn').addEventListener('click', () => goIntro(0));
$('#mute').addEventListener('click', toggleMute);
$('#award-pick').addEventListener('click', openPicker);
$('#vote-skip').addEventListener('click', () => { if (vote && !vote.busy) goAward(0); });
$('#vote-reopen').addEventListener('click', () => {
  if (confirm('確定要重新開放投票？下次截止會重新計票並覆蓋「頒獎」工作表，同票時得獎者可能會改變。')) syncVote('open');
});
$('#award-filter').addEventListener('input', renderPicker);


function toggleMute() {
  audio.toggleMute();
  muteLabel();
}
function muteLabel() { $('#mute').firstChild.textContent = audio.isMuted() ? '開聲音 ' : '靜音 '; }
muteLabel();
$('#reset').addEventListener('click', () => {
  if (!confirm('確定要重新開始嗎？已抽過、缺席和得獎者的紀錄都會清除，編號從 No.1 重新開始。')) return;
  st = { done: [], absent: [], cur: null, fwd: [], first: st.first }; // 優先名單保留，開場前設好後再按重新開始也不會不見
  intro = null;
  award = null;
  vote = null;
  winners = [];
  save(); saveWinners(); showStatic();
});

// 空白鍵、方向鍵右／下、Enter、PageDown（簡報筆）是下一步；方向鍵左／上、PageUp 回上一組；按住 H 看送禮者
// 瀏覽器要等使用者互動後才能出聲：第一次按鍵或點擊時啟動音訊
document.addEventListener('pointerdown', () => audio.unlock());
document.addEventListener('keydown', (e) => {
  audio.unlock();
  if (!ready || $('#absent-dialog').open || $('#award-dialog').open || $('#first-dialog').open || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (!DEMO && (e.key === 'h' || e.key === 'H')) { showHint(true); return; }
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

if (DEMO) {
  document.querySelector('.ctrl-tip').hidden = true;
  $('.show-title').textContent = '聖誕交換大賞 · 示範';
  document.title = '示範 · NTUST｜聖誕交換大賞';
}
snow();
floatDeco();
load();
