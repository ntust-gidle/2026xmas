// 投影頁的背景音樂（Web Audio）。
// 瀏覽器規定要等使用者先按鍵或點擊才能出聲，所以 unlock() 會在第一次按鍵時被呼叫。
// 音樂來源與授權見 public/audio/CREDITS.txt（Wintery loop 為 CC0；開場曲為 CC BY，作者標註在結尾頁）。

const FILES = {
  intro: 'audio/bgm-intro.mp3', // We Wish You a Merry Christmas（Kevin MacLeod，CC BY）：開場與結束
  main: 'audio/bgm-main.mp3', // Wintery loop：抽籤過程
};
const BGM_LEVEL = { intro: 0.32, main: 0.3 };
const FADE = 1.5;
const MUTE_KEY = 'xmas.show.muted';

let ctx = null;
let master = null;
let loading = null;
const buffers = {};
const tracks = {}; // intro / main：{ src, gain }
let want = null; // 目前應該播放的背景音樂
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })();

const now = () => ctx.currentTime;

async function loadAll() {
  await Promise.all(Object.entries(FILES).map(async ([name, url]) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    buffers[name] = await ctx.decodeAudioData(await res.arrayBuffer());
  }));
}

/** 第一次按鍵或點擊時呼叫：建立音訊環境並載入檔案 */
export function unlock() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return Promise.resolve();
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    loading = loadAll().then(() => { if (want) scene(want, true); }).catch((err) => console.warn('音效載入失敗', err));
  }
  if (ctx.state === 'suspended') ctx.resume();
  return loading;
}

function startTrack(name) {
  const buf = buffers[name];
  if (!buf) return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  // mp3 前後會有一點點靜音，跳過它讓循環接得比較順
  src.loopStart = 0.05;
  src.loopEnd = buf.duration - 0.05;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(gain).connect(master);
  src.start(0, 0.05);
  return { src, gain };
}

function level(name) { return BGM_LEVEL[name]; }

/** 切換背景音樂：intro（We Wish You a Merry Christmas）、main（Wintery loop）；done 與結尾頁也用 intro */
export function scene(name, force = false) {
  const track = name === 'done' ? 'intro' : name;
  if (!force && want === track) return;
  want = track;
  if (!ctx || !buffers[track]) return;
  for (const [key, t] of Object.entries(tracks)) {
    if (key === track) continue;
    t.gain.gain.cancelScheduledValues(now());
    t.gain.gain.setTargetAtTime(0, now(), FADE / 4);
    t.src.stop(now() + FADE * 1.5);
    delete tracks[key];
  }
  if (!tracks[track]) tracks[track] = startTrack(track);
  const g = tracks[track].gain.gain;
  g.cancelScheduledValues(now());
  g.setTargetAtTime(level(track), now(), FADE / 4);
}



export function isMuted() { return muted; }

export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* 略過 */ }
  if (master) master.gain.setTargetAtTime(muted ? 0 : 1, now(), 0.1);
  return muted;
}

/** 除錯用：目前的音訊狀態 */
export function state() {
  return { ctx: ctx?.state ?? 'none', loaded: Object.keys(buffers), want, playing: Object.keys(tracks), muted };
}
