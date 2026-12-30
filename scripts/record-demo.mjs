// 시연 영상(1280×720, 45~55초)을 녹화한다. Chrome과 ffmpeg가 필요하다.
//   npm run demo                                macOS say(Yuna) 음성
//   CUTAWAY_TTS=<.mjs 모듈 경로> npm run demo     synthPlan(MeloTTS KR) 일괄 합성, 실패하면 say로 대신한다
// 타건음은 녹화 중 실제로 친 시각에 맞춰 직접 합성한 WAV를 내레이션과 섞는다.
// 결과: .cache/demo/desk-glance-demo.mp4
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { CROWD_GAIN, HUSH, VOICE, crowdTaps, seatGain, strikeGain } from '../lib/acoustics.mjs';
import { start } from '../server.mjs';
import { launch, sleep } from './cdp.mjs';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.cache/demo');

// 장면 순서. seconds는 화면이 머무는 최소 시간이고 음성이 더 길면 그만큼 늘어난다.
export const SCENES = [
  { id: 'open', seconds: 5, text: 'AI가 권한 키보드, 사무실에서 쳐도 될까요? 결제 전에 쳐 봅니다.' },
  { id: 'play', seconds: 6, text: '독거미 F87 프로. 기본 회목축은 옆자리 동료에게 들립니다.', act: (p) => p.click('#play') },
  { id: 'peach', seconds: 7.5, text: '저소음 피치축과 로지텍 MK295는 모두 모니터만 봅니다.', act: async (p) => { await p.click('[data-sw="peach"]'); await sleep(3600); await p.click('#to-mk295'); } },
  // 0명 → 2명 → 0명 연출(4초)이 끝나면 11-15 두 원문으로 내려간다.
  { id: 'k660', seconds: 8, text: '다들 타자를 멈추자 나만 들켰습니다. 같은 K660도 무소음 적축이면 다시 조용합니다.', act: async (p) => { await p.click('#to-k660'); await sleep(HUSH.reduce((s, x) => s + x.ms, 0) + 700); await scroll(p, '#k660-notes'); } },
  { id: 'verdict', seconds: 7, text: '판정표에는 자리별 소리 크기와 AI 원문 근거가 남습니다.', act: (p) => scroll(p, '#verdict') },
  { id: 'memo', seconds: 5.5, text: '주문 전 확인할 옵션은 쪽지로 복사하거나 인쇄합니다.', act: (p) => scroll(p, '#memo') },
  { id: 'facts', seconds: 7, text: '답변 288편 중 데시벨을 적은 건 7편, AI 한 곳뿐입니다.', act: (p) => scroll(p, '#facts') },
];
export const MAX_SECONDS = 55;

const scroll = (p, sel) => p.evaluate((s) => { document.querySelector(s).scrollIntoView({ behavior: 'smooth', block: 'start' }); return true; }, sel);
const duration = async (file) => Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).stdout);

/* ---------- 타건음 ---------- */
const RATE = 44100;

// 스위치 구조 하나의 타건음(0.16초). 브라우저의 합성 방식(바닥음 + 대역 잡음 + 클릭)과 같은 값을 쓴다.
export function strikeSamples(structure) {
  const v = VOICE[structure];
  const level = strikeGain(structure);
  const out = new Float32Array(Math.round(RATE * 0.16));
  const fade = (from, t, dur) => from * (0.0001 / from) ** (t / dur);
  let phase = 0;
  for (let i = 0; i < v.thudT * RATE; i += 1) {
    const t = i / RATE;
    phase += (2 * Math.PI * v.thud * 1.6 ** Math.max(0, 1 - t / 0.012)) / RATE;
    out[i] += Math.sin(phase) * fade(level * 0.7, t, v.thudT);
  }
  let seed = 7;
  const noise = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
  const burst = (at, freq, dur, gain, q) => {
    const w = (2 * Math.PI * freq) / RATE;
    const alpha = Math.sin(w) / (2 * q);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < dur * RATE; i += 1) {
      const x = noise();
      const y = (alpha * (x - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / (1 + alpha);
      [x2, x1, y2, y1] = [x1, x, y1, y];
      out[Math.round(at * RATE) + i] += y * fade(gain, i / RATE, dur);
    }
  };
  burst(0, v.noise, v.noiseT, level * 0.8, 0.8);
  if (v.click) burst(0, v.click, 0.008, level, 4);
  burst(0.065, v.noise * 1.2, v.noiseT * 0.7, level * v.up * 0.6, 1);
  return out;
}

// 16비트 모노 PCM WAV
export function wav(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((x, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  return b;
}

// 「다들 멈추자 나만 들켰다」 구간의 타건을 브라우저와 같은 옆자리 시점 연출 음량으로 바꾸고,
// 첫 단계가 시작된 때부터 동료들의 다중 타건음을 깐다. 동료 소리는 정적이 시작되기 전에 끊긴다.
export function hushTaps(taps) {
  const start = taps.find((t) => t.scene === 'crowd');
  return [
    ...taps.map((t) => (t.scene ? { ...t, gain: seatGain(t.structure) } : t)),
    ...(start ? crowdTaps().map((c) => ({ at: start.at + c.at / 1000, structure: c.structure, gain: CROWD_GAIN })) : []),
  ];
}

// taps: [{ at: 영상 시작부터의 초, structure, gain }]를 영상 길이의 소리 한 줄로 놓는다. gain이 없으면 평소 타건 음량이다.
export function tapTrack(taps, seconds) {
  const track = new Float32Array(Math.ceil(seconds * RATE));
  const sound = new Map();
  for (const { at, structure, gain } of taps) {
    if (!sound.has(structure)) sound.set(structure, strikeSamples(structure));
    const from = Math.round(at * RATE);
    const scale = gain === undefined ? 1 : gain / strikeGain(structure);
    if (from >= 0) sound.get(structure).forEach((x, i) => { if (from + i < track.length) track[from + i] += x * scale; });
  }
  return track;
}

// 입력 0은 화면, 1~n은 장면별 내레이션, n+1은 타건음이다.
export function audioFilter(lengths) {
  let offset = 0;
  const voice = lengths.map((l, i) => {
    const line = `[${i + 1}:a]aresample=${RATE},aformat=channel_layouts=mono,adelay=${Math.round(offset * 1000)}:all=1[a${i}]`;
    offset += l;
    return line;
  });
  const n = lengths.length;
  return `${voice.join(';')};[${n + 1}:a]volume=0.6[keys];${lengths.map((_, i) => `[a${i}]`).join('')}[keys]amix=inputs=${n + 1}:normalize=0,alimiter=limit=0.95,apad[a]`;
}

/* ---------- 내레이션 ---------- */
// synthPlan이 돌려준 값(파일 경로나 { file | path | out }의 목록)이나 출력 폴더의 <id>.wav에서 장면 음성을 찾는다.
function spoken(result, id, i, dir) {
  const list = Array.isArray(result) ? result : result?.clips ?? result?.items ?? result?.files;
  const hit = Array.isArray(list) ? list.find((r) => r?.id === id) ?? list[i] : list?.[id] ?? result?.[id];
  const named = typeof hit === 'string' ? hit : hit?.file ?? hit?.path ?? hit?.out;
  return [named, path.join(dir, `${id}.wav`), path.join(dir, `${id}.mp3`)].filter((f) => typeof f === 'string').map((f) => path.resolve(dir, f)).find((f) => existsSync(f));
}

async function voices() {
  const dir = path.join(OUT, 'tts');
  await mkdir(dir, { recursive: true });
  const items = SCENES.map(({ id, text }) => ({ id, text, parts: [{ lang: 'ko', text }] }));
  const mod = process.env.CUTAWAY_TTS;
  if (mod?.endsWith('.mjs')) {
    try {
      const module = await import(pathToFileURL(path.resolve(mod)).href);
      const result = await module.synthPlan(items, { lang: 'ko', voices: { ko: { provider: 'melo', voice: 'KR' } } }, dir);
      const files = items.map((s, i) => spoken(result, s.id, i, dir));
      if (files.every(Boolean)) {
        console.log('음성: MeloTTS KR (synthPlan)');
        return files;
      }
      console.warn('synthPlan이 음성을 모두 만들지 못해 say로 대신합니다');
    } catch (error) {
      console.warn(`synthPlan 실패(${error.message}), say로 대신합니다`);
    }
  } else if (mod) console.warn('CUTAWAY_TTS가 .mjs 모듈이 아니어서 say로 대신합니다');
  const files = [];
  for (const { id, text } of items) {
    const out = path.join(dir, `say-${id}.wav`);
    await run('say', ['-v', 'Yuna', '--file-format=WAVE', '--data-format=LEI16@44100', '-o', out, text]);
    files.push(out);
  }
  return files;
}

async function captionCss() {
  const data = (await readFile(path.join(ROOT, 'public/fonts/Pretendard-Bold.subset.woff2'))).toString('base64');
  return `@font-face{font-family:DemoCaption;font-weight:700;src:url(data:font/woff2;base64,${data}) format("woff2")}
#demo-caption{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:1080px;padding:12px 22px;background:#17201b;color:#fff;font:700 24px/1.45 DemoCaption;border-radius:6px;z-index:99;text-align:center;word-break:keep-all}`;
}

async function main() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const speech = await voices();
  const lengths = [];
  for (const [i, file] of speech.entries()) lengths.push(Math.max(SCENES[i].seconds, (await duration(file)) + 0.5));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (total < 45 || total > MAX_SECONDS) throw new Error(`길이가 ${total.toFixed(1)}초입니다. 45~55초가 되도록 SCENES를 고치세요.`);

  const web = await start();
  const browser = await launch();
  const frames = [];
  const jobs = [];
  let taps = [];
  try {
    const page = await browser.page({ width: 1280, height: 720, mobile: false });
    await page.goto(web.url);
    await page.waitFor(() => document.documentElement.dataset.load === 'ready');
    await page.evaluate(async (css) => {
      const style = document.createElement('style');
      style.textContent = css;
      const caption = document.createElement('div');
      caption.id = 'demo-caption';
      document.head.append(style);
      document.body.append(caption);
      return (await document.fonts.load('700 24px DemoCaption', '눈치')).length;
    }, await captionCss());
    // 한 글자가 찍힐 때마다 시각, 그때 고른 축의 구조, 연출 단계를 적어 둔다.
    await page.evaluate(() => {
      const { items } = JSON.parse(document.getElementById('catalog').textContent);
      window.demoTaps = [];
      new MutationObserver(() => {
        const item = items.find((i) => i.name === document.getElementById('model-name').textContent);
        const sw = document.querySelector('#switches [aria-pressed="true"]').dataset.sw;
        window.demoTaps.push({ at: Date.now() / 1000, structure: item.switches.find((s) => s.id === sw).structure, scene: document.getElementById('stage').dataset.scene });
      }).observe(document.getElementById('typed'), { childList: true });
      return true;
    });
    page.on('Page.screencastFrame', (f) => {
      const file = path.join(OUT, `f${String(frames.length).padStart(5, '0')}.jpg`);
      frames.push({ file, at: f.metadata.timestamp });
      jobs.push(writeFile(file, Buffer.from(f.data, 'base64')), page.cmd('Page.screencastFrameAck', { sessionId: f.sessionId }));
    });
    await page.cmd('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1280, maxHeight: 720 });
    for (const [i, scene] of SCENES.entries()) {
      const until = Date.now() + lengths[i] * 1000;
      await page.evaluate((t) => { document.getElementById('demo-caption').textContent = t; return true; }, scene.text);
      await scene.act?.(page);
      await sleep(Math.max(0, until - Date.now()));
    }
    taps = await page.evaluate(() => window.demoTaps);
    await page.cmd('Page.stopScreencast');
    await Promise.all(jobs);
  } finally {
    await browser.close();
    await web.close();
  }

  // 화면이 바뀔 때만 프레임이 오므로 프레임 사이 간격을 그대로 길이로 쓴다.
  const end = frames[0].at + total;
  const list = frames.map((f, i) => `file '${path.basename(f.file)}'\nduration ${Math.max(0.01, (frames[i + 1]?.at ?? end) - f.at).toFixed(4)}`);
  await writeFile(path.join(OUT, 'frames.txt'), `${list.join('\n')}\nfile '${path.basename(frames.at(-1).file)}'\n`);
  if (!taps.length) throw new Error('녹화 중 타건 기록이 없습니다');
  for (const s of new Set(taps.map((t) => t.structure))) await writeFile(path.join(OUT, `key-${s}.wav`), wav(strikeSamples(s)));
  await writeFile(path.join(OUT, 'keys.wav'), wav(tapTrack(hushTaps(taps.map((t) => ({ ...t, at: t.at - frames[0].at }))), total)));
  const target = path.join(OUT, 'desk-glance-demo.mp4');
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', 'frames.txt', ...speech.flatMap((f) => ['-i', f]), '-i', 'keys.wav', '-filter_complex', audioFilter(lengths),
    '-map', '0:v', '-map', '[a]', '-vf', 'fps=30,scale=1280:720', '-t', total.toFixed(2), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'aac', '-movflags', '+faststart', target], { cwd: OUT, maxBuffer: 1 << 26 });
  const stamp = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
  let cur = 0;
  const srt = SCENES.map((sc, i) => {
    const line = `${i + 1}\n${stamp(cur)} --> ${stamp(cur + lengths[i])}\n${sc.text}\n`;
    cur += lengths[i];
    return line;
  }).join('\n');
  await writeFile(path.join(OUT, 'desk-glance-demo.srt'), srt);
  console.log(`${path.relative(ROOT, target)} · ${total.toFixed(1)}초 · 타건 ${taps.length}회`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
