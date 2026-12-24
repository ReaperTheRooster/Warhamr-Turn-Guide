'use strict';
// Minimal headless Edge/Chrome driver over the DevTools protocol (no dependencies).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BROWSERS = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const executable = BROWSERS.find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-test-'));
  const proc = spawn(executable, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,900', '--no-first-run', 'about:blank']);
  const portFile = path.join(profile, 'DevToolsActivePort');
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(100);
    try {
      const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    } catch {
      // The browser is still starting.
    }
  }
  if (!target) {
    proc.kill();
    throw new Error('Browser did not start');
  }

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  let id = 0;
  const pending = new Map();
  const errors = [];
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      pending.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id) return pending.get(message.id)(message.result);
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      errors.push(details.exception?.description || details.text);
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(JSON.stringify(message.params.args));
    if (message.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('DOM.enable');

  const page = {
    errors,
    send,
    async load(to = url) {
      await send('Page.navigate', { url: to });
      for (let i = 0; i < 100; i++) {
        await sleep(100);
        if (await page.js('!!document.querySelector("#app nav")')) return;
      }
      throw new Error('App did not render');
    },
    async js(expression) {
      const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
      return reply.result.value;
    },
    // A real mouse click on the first element matching the selector (and containing the text).
    async click(selector, text = '') {
      const point = await page.js(`(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)}));
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (!point) throw new Error(`Nothing to click: ${selector} ${text}`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
      await sleep(15);
    },
    async set(selector, value, event = 'change') {
      const found = await page.js(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event('${event}', { bubbles: true }));
        return true;
      })()`);
      if (!found) throw new Error(`No field: ${selector}`);
    },
    text: () => page.js('document.querySelector("#app").innerText'),
    async upload(selector, file) {
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
      await send('DOM.setFileInputFiles', { nodeId, files: [file] });
      await sleep(200);
    },
    async screenshot(file) {
      fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
    },
    close() {
      socket.close();
      proc.kill();
    },
  };
  await page.load();
  return page;
}

module.exports = { executable, open };
