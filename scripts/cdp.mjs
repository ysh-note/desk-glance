// 외부 패키지 없이 Chrome DevTools Protocol로 브라우저를 다룬다.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
export const chromePath = () => CANDIDATES.find((p) => existsSync(p));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ args = [] } = {}) {
  const bin = chromePath();
  if (!bin) throw new Error('Chrome을 찾지 못했습니다. CHROME_PATH를 지정하세요.');
  const profile = await mkdtemp(path.join(tmpdir(), 'desk-glance-'));
  const child = spawn(bin, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    ...(process.env.CI ? ['--no-sandbox'] : []), '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Chrome이 15초 안에 뜨지 않았습니다')), 15000);
    child.stderr.on('data', (d) => {
      log += d;
      const m = log.match(/ws:\/\/\S+/);
      if (m) { clearTimeout(timer); resolve(m[0]); }
    });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Chrome 종료 (${code})`)); });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let seq = 0;
  const waiting = new Map();
  const listeners = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w?.reject(new Error(`${w.method}: ${m.error.message}`)); else w?.resolve(m.result);
    } else for (const l of listeners) l(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = (seq += 1);
    waiting.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  async function page({ width = 390, height = 844, mobile = width < 768, scale = 1 } = {}) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cmd = (method, params) => send(method, params, sessionId);
    const errors = [];
    const on = (method, fn) => { const l = (m) => m.sessionId === sessionId && m.method === method && fn(m.params); listeners.add(l); return () => listeners.delete(l); };
    on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
    on('Runtime.consoleAPICalled', (p) => p.type === 'error' && errors.push(p.args.map((a) => a.value ?? a.description).join(' ')));
    await Promise.all([cmd('Page.enable'), cmd('Runtime.enable')]);
    await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    const evaluate = async (fn, ...args) => {
      const expression = typeof fn === 'string' ? fn : `(${fn})(...${JSON.stringify(args)})`;
      const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    const waitFor = async (fn, ...args) => {
      for (const end = Date.now() + 15000; Date.now() < end; await sleep(50)) {
        if (await evaluate(fn, ...args).catch(() => false)) return;
      }
      throw new Error(`기다린 조건이 15초 안에 참이 되지 않았습니다: ${fn}`);
    };
    return {
      cmd, on, errors, evaluate, waitFor,
      async goto(url) {
        const loaded = new Promise((r) => { const off = on('Page.loadEventFired', () => { off(); r(); }); });
        await cmd('Page.navigate', { url });
        await loaded;
        await evaluate(() => document.fonts.ready.then(() => true));
      },
      async click(selector) {
        const p = await evaluate((s) => {
          const el = document.querySelector(s);
          if (!el) return null;
          const seen = () => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, ok: r.top >= 0 && r.bottom <= innerHeight }; };
          if (!seen().ok) el.scrollIntoView({ block: 'center', behavior: 'instant' });
          return seen();
        }, selector);
        if (!p) throw new Error(`${selector} 없음`);
        for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
      },
      async key(key) {
        await cmd('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key.length === 1 ? key : undefined });
        await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key });
      },
      async screenshot(params = {}) {
        return Buffer.from((await cmd('Page.captureScreenshot', { format: 'png', ...params })).data, 'base64');
      },
      close: () => send('Target.disposeBrowserContext', { browserContextId }),
    };
  }

  return {
    page,
    async close() {
      const gone = new Promise((r) => child.once('exit', r));
      await send('Browser.close').catch(() => {});
      await Promise.race([gone, sleep(3000).then(() => child.kill('SIGKILL'))]);
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    },
  };
}
