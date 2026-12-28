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
  const evaluate = async (fn, ...args) => {
    const serialized = args.map((arg) => JSON.stringify(arg)).join(', ');
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${fn})(${serialized})`,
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

  // Preset Gallery: open, confirm live thumbnail renders, filter/search, return to Studio.
  await evaluate(() => {
    const btn = document.querySelector('button[aria-label="Open Preset Gallery"]');
    if (!btn) throw new Error('Open Preset Gallery button missing');
    btn.click();
  });
  await waitFor('Preset Gallery heading', () =>
    evaluate(() =>
      Array.from(document.querySelectorAll('h1')).some((h) => h.textContent?.trim() === 'Preset Gallery')
    )
  );
  const galleryTotal = await evaluate(() =>
    document.querySelectorAll('[role="button"]').length
  );
  assert.ok(galleryTotal > 0, 'Preset Gallery shows preset cards');
  await waitFor('a rendered preset thumbnail', () =>
    evaluate(() =>
      Array.from(document.querySelectorAll('img')).some((img) => {
        const src = img.getAttribute('src') ?? '';
        return (src.startsWith('data:image/') || src.startsWith('blob:')) && img.complete;
      })
    )
  );
  const galleryFiltered = await evaluate(async () => {
    const search = document.querySelector('input[aria-label="Search presets"]');
    if (!search) throw new Error('Preset Gallery search input missing');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(search, 'Harmonic');
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const count = document.querySelectorAll('[role="button"]').length;
    setter.call(search, '');
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 80));
    const back = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Studio'
    );
    if (!back) throw new Error('Studio return button missing in Preset Gallery');
    back.click();
    return count;
  });
  assert.ok(
    galleryFiltered > 0 && galleryFiltered < galleryTotal,
    `Preset Gallery search narrows cards (${galleryFiltered} of ${galleryTotal})`
  );
  // Studio now launches to the empty "No file open" screen; open a new .msls file to test the editor.
  await waitFor('return to Studio view', () =>
    evaluate(
      () =>
        Boolean(document.querySelector('textarea')) ||
        Array.from(document.querySelectorAll('button')).some((b) =>
          b.textContent?.includes('Create new .msls')
        )
    )
  );
  const openedEmptyState = await evaluate(() => {
    if (document.querySelector('textarea')) return false;
    const createBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Create new .msls')
    );
    if (!createBtn) throw new Error('Create new .msls button missing on empty start screen');
    createBtn.click();
    return true;
  });
  await waitFor('Studio editor textarea', () =>
    evaluate(() => Boolean(document.querySelector('textarea')))
  );

  // Emmet expansion: type vis:hsl:256x256 in the editor, press Tab, assert expansion, then restore.
  const originalCode = await evaluate(() => {
    const ta = document.querySelector('textarea');
    if (!ta) throw new Error('Code editor textarea missing');
    if (ta.readOnly || ta.disabled) return null;
    const prev = ta.value;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, 'vis:hsl:256x256');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    return prev;
  });
  let emmetExpanded = false;
  if (originalCode !== null) {
    await sleep(100);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(150);
    const expandedText = await evaluate(() => document.querySelector('textarea')?.value ?? '');
    emmetExpanded = /HSL/i.test(expandedText) && /256x256/.test(expandedText);
    await evaluate((prev) => {
      const ta = document.querySelector('textarea');
      if (!ta) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, prev);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }, originalCode);
    assert.equal(emmetExpanded, true, 'Emmet Tab expansion for vis:hsl:256x256');
  }

  // Verify the upgraded audio toolbar (XF, Live, Stems, beat/bar ruler) renders cleanly in WebView2.
  const audioUiOk = await evaluate(async () => {
    const audioGroup = Array.from(document.querySelectorAll('div')).find(
      (el) => el.textContent?.startsWith('Audio Signals') && el.getAttribute('class')?.includes('cursor-pointer')
    );
    if (!audioGroup) return false;
    audioGroup.click();
    await new Promise((r) => setTimeout(r, 150));
    const phonk = document.querySelector('[title^="Midnight Drift Phonk"]');
    if (!phonk) return false;
    phonk.click();
    return true;
  });
  let audioControlsReady = false;
  if (audioUiOk) {
    audioControlsReady = await waitFor('audio toolbar controls (XF, Live, Stems)', () =>
      evaluate(() => {
        const labels = Array.from(document.querySelectorAll('button')).map((b) => b.textContent?.trim());
        return labels.includes('XF') && labels.includes('Stems') && labels.includes('Live');
      })
    );
  }

  // Folder sync & storage surface: confirm Open Folder control, localStorage round-trip, and IndexedDB access.
  const folderSync = await evaluate(async () => {
    const hasOpenFolderBtn = Boolean(document.querySelector('button[aria-label="Open Folder"]'));
    const probeKey = '__continuum_smoke_probe__';
    let localStorageOk = false;
    try {
      localStorage.setItem(probeKey, '1');
      localStorageOk = localStorage.getItem(probeKey) === '1';
      localStorage.removeItem(probeKey);
    } catch {
      localStorageOk = false;
    }
    let indexedDbOk = false;
    if (typeof indexedDB !== 'undefined') {
      indexedDbOk = await new Promise((resolve) => {
        try {
          const req = indexedDB.open('continuum-mms-handles', 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains('folders')) {
              req.result.createObjectStore('folders');
            }
          };
          req.onsuccess = () => {
            req.result.close();
            resolve(true);
          };
          req.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    }
    return {
      hasOpenFolderBtn,
      localStorageOk,
      indexedDbOk,
      directoryPicker: typeof window.showDirectoryPicker === 'function',
    };
  });
  assert.equal(folderSync.hasOpenFolderBtn, true, 'Explorer Open Folder button');
  assert.equal(folderSync.localStorageOk, true, 'localStorage read/write');
  assert.equal(folderSync.indexedDbOk, true, 'IndexedDB handle store');

  const page = await evaluate(() => ({
    origin: location.origin,
    secure: isSecureContext,
    webgl2: Boolean(document.createElement('canvas').getContext('webgl2')),
    videoEncoder: typeof VideoEncoder !== 'undefined',
    audioWorklet: typeof AudioWorkletNode !== 'undefined',
  }));
  assert.equal(page.secure, true, 'secure context');

  if (values.screenshot) {
    await sleep(2000);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(values.screenshot, Buffer.from(data, 'base64'));
  }
  return {
    packs: installed,
    samples: caps.samplesAvailable,
    gallery: { total: galleryTotal, filtered: galleryFiltered },
    emptyStartScreen: openedEmptyState,
    emmet: emmetExpanded,
    audioControlsReady,
    folderSync,
    ...page,
  };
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
