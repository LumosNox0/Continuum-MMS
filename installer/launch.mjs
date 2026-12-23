#!/usr/bin/env node
/**
 * Continuum-MMS Local Desktop Launcher (zero dependencies).
 * Serves the installed IDE bundle, dynamically detects installed MSLS/MSLC
 * language packs and optional Sample Media Library on disk, and opens the UI.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const INSTALL_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.join(INSTALL_DIR, 'app');
const LANG_DIR = path.join(INSTALL_DIR, 'languages');
const SAMPLES_DIR = path.join(INSTALL_DIR, 'samples');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

function detectCapabilities() {
  const packs = {};
  for (const id of ['msls', 'mslc']) {
    const dir = path.join(LANG_DIR, id);
    const manifestPath = path.join(dir, 'pack.json');
    const modulePath = path.join(dir, 'pack.mjs');
    if (fs.existsSync(manifestPath) && fs.existsSync(modulePath)) {
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        packs[id] = {
          id,
          installed: true,
          manifest,
          moduleUrl: `/languages/${id}/pack.mjs`,
        };
      } catch (err) {
        packs[id] = {
          id,
          installed: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    } else {
      packs[id] = { id, installed: false };
    }
  }

  let samplesAvailable = false;
  if (fs.existsSync(SAMPLES_DIR)) {
    try {
      samplesAvailable = fs.readdirSync(SAMPLES_DIR).length > 0;
    } catch {
      samplesAvailable = false;
    }
  }

  return { mode: 'desktop-hosted', packs, samplesAvailable };
}

function serveFile(res, baseDir, relPath) {
  const safeRel = path.normalize(decodeURIComponent(relPath)).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, safeRel);
  if (!fullPath.startsWith(baseDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return false;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/__runtime/packs.json') {
    const payload = JSON.stringify(detectCapabilities(), null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(payload);
    return;
  }

  if (urlPath.startsWith('/languages/')) {
    if (serveFile(res, LANG_DIR, urlPath.slice('/languages/'.length))) return;
    res.writeHead(404);
    res.end('Language pack asset not found.');
    return;
  }

  if (urlPath.startsWith('/samples/')) {
    if (serveFile(res, SAMPLES_DIR, urlPath.slice('/samples/'.length))) return;
    res.writeHead(404);
    res.end('Optional sample asset not installed.');
    return;
  }

  if (serveFile(res, APP_DIR, urlPath === '/' ? 'index.html' : urlPath)) return;

  // SPA fallback for client routes
  if (serveFile(res, APP_DIR, 'index.html')) return;

  res.writeHead(404);
  res.end('Not found');
});

const port = Number(process.env.PORT || 0);
server.listen(port, '127.0.0.1', () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : 3000;
  const appUrl = `http://127.0.0.1:${actualPort}/`;
  const caps = detectCapabilities();
  const installed = Object.values(caps.packs)
    .filter((p) => p.installed)
    .map((p) => p.id.toUpperCase())
    .join(', ');

  console.log(`Continuum-MMS running at ${appUrl}`);
  console.log(`Installed language packs: ${installed || 'none'}`);
  console.log(`Sample Media Library: ${caps.samplesAvailable ? 'installed' : 'not installed'}`);
  console.log('Press Ctrl+C to stop.');

  if (!process.argv.includes('--no-open')) {
    if (process.platform === 'win32') {
      execFile('cmd.exe', ['/c', 'start', '', appUrl], () => {});
    } else if (process.platform === 'darwin') {
      execFile('open', [appUrl], () => {});
    }
  }
});
