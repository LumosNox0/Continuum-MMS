#!/usr/bin/env node
/**
 * Launches the packaged desktop app and checks it through the WebView2 DevTools port.
 *
 *   node scripts/smoke-test-desktop.mjs <path-to-exe> [--packs msls,mslc] [--no-samples]
 *     [--screenshot out.png]
 *
 * From an elevated shell, WebView2 ignores the environment variable set below. Set the
 * AdditionalBrowserArguments policy first, as the CI workflow does.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const PORT = 9222;
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    packs: { type: 'string', default: 'msls,mslc' },
    'no-samples': { type: 'boolean', default: false },
    screenshot: { type: 'string' },
  },
});
const expectedPacks = values.packs.split(',').filter(Boolean).sort();
const expectSamples = !values['no-samples'];

async function waitFor(label, probe, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (err) {
      last = err;
    }
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${label}${last ? `: ${last.message}` : ''}`);
}

async function connect(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  let nextId = 0;
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('DevTools connection failed')), { once: true });
  });
  socket.addEventListener('message', (event) => {
    const { id, result, error } = JSON.parse(event.data);
    const waiter = pending.get(id);
    if (!waiter) return;
    pending.delete(id);
    if (error) waiter.reject(new Error(error.message));
    else waiter.resolve(result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (fn) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${fn})()`,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  };
  return { send, evaluate, close: () => socket.close() };
}

async function checkApp({ send, evaluate }) {
  await waitFor('the studio to render', () =>
    evaluate(() => document.readyState === 'complete' && document.querySelectorAll('#root button').length > 5)
  );

  const caps = await evaluate(async () => (await fetch('/__runtime/packs.json')).json());
  const installed = Object.values(caps.packs)
    .filter((pack) => pack.installed)
    .map((pack) => pack.id)
    .sort();
  assert.deepEqual(installed, expectedPacks, 'installed language packs');
  assert.equal(caps.samplesAvailable, expectSamples, 'sample library');

  const modules = await evaluate(async () => {
    const { packs } = await (await fetch('/__runtime/packs.json')).json();
    const loaded = [];
    for (const pack of Object.values(packs)) {
      if (!pack.installed) continue;
      const mod = await import(pack.moduleUrl);
      if (typeof mod.default?.parse === 'function') loaded.push(pack.id);
    }
    return loaded.sort();
  });
  assert.deepEqual(modules, expectedPacks, 'loadable language packs');

  const sample = await evaluate(async () => {
    const res = await fetch('/samples/sounds/sine-440hz-a4.wav', { headers: { Range: 'bytes=0-3' } });
    return { status: res.status, body: await res.text() };
  });
  if (expectSamples) assert.deepEqual(sample, { status: 206, body: 'RIFF' }, 'sample streaming');
  else assert.equal(sample.status, 404, 'sample library omitted');

  // Reaches the Rust command but stops before the Save dialog, which needs a user.
  const ipc = await evaluate(() =>
    window.__TAURI_INTERNALS__.invoke('save_file', new Uint8Array([1])).then(
      () => 'resolved',
      (err) => String(err)
    )
  );
  assert.equal(ipc, 'Missing file name.', 'native save command');

  const page = await evaluate(() => ({
    origin: location.origin,
    secure: isSecureContext,
    webgl2: Boolean(document.createElement('canvas').getContext('webgl2')),
    videoEncoder: typeof VideoEncoder !== 'undefined',
  }));
  assert.equal(page.secure, true, 'secure context');

  if (values.screenshot) {
    await sleep(2000);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(values.screenshot, Buffer.from(data, 'base64'));
  }
  return { packs: installed, samples: caps.samplesAvailable, ...page };
}

const [exe] = positionals;
assert.ok(exe, 'Usage: smoke-test-desktop.mjs <path-to-exe>');

const app = spawn(exe, {
  stdio: 'inherit',
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  },
});
const exited = new Promise((resolve) => {
  app.once('exit', (code) => resolve(`Desktop app exited early with code ${code}`));
  app.once('error', (err) => resolve(`Desktop app did not start: ${err.message}`));
});

let client;
try {
  const run = async () => {
    const target = await waitFor('the app window', async () => {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      return pages.find((page) => page.type === 'page' && page.url.includes('continuum'));
    });
    client = await connect(target.webSocketDebuggerUrl);
    return checkApp(client);
  };
  const report = await Promise.race([run(), exited.then((message) => Promise.reject(new Error(message)))]);
  const summary = `Desktop smoke test passed: ${JSON.stringify(report)}`;
  console.log(process.env.GITHUB_ACTIONS ? `::notice::${summary}` : summary);
} catch (err) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::Desktop smoke test: ${err.message}` : err);
  process.exitCode = 1;
} finally {
  client?.close();
  app.kill();
}
