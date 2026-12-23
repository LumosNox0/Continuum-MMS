import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.join(ROOT_DIR, 'samples');

const MIME_BY_EXT: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/**
 * Serves top-level samples/ under /samples/* during dev & preview and copies
 * samples/ into dist/samples/ only when building the standalone web bundle.
 * Desktop builds skip dist/samples/, because the Windows installer packages
 * top-level samples/ as an optional WiX feature instead.
 */
function samplesAssetsPlugin(): Plugin {
  const attachMiddleware = (middlewares: {
    use: (
      prefix: string,
      handler: (
        req: { url?: string },
        res: {
          statusCode: number;
          setHeader: (k: string, v: string) => void;
          end: (b?: string) => void;
        },
        next: () => void
      ) => void
    ) => void;
  }) => {
    middlewares.use('/samples', (req, res, next) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safeRel = path.normalize(decodeURIComponent(reqPath)).replace(/^(\.\.(\/|\\|$))+/, '');
      const fullPath = path.join(SAMPLES_DIR, safeRel);
      if (!fullPath.startsWith(SAMPLES_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        next();
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'application/octet-stream');
      fs.createReadStream(fullPath).pipe(res as unknown as NodeJS.WritableStream);
    });
  };

  return {
    name: 'continuum-samples-assets',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
    closeBundle() {
      // Set by the Tauri CLI while it runs `beforeBuildCommand`.
      if (process.env.TAURI_ENV_PLATFORM) return;
      const distSamples = path.join(ROOT_DIR, 'dist', 'samples');
      if (fs.existsSync(SAMPLES_DIR)) {
        fs.mkdirSync(path.dirname(distSamples), { recursive: true });
        fs.cpSync(SAMPLES_DIR, distSamples, { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), samplesAssetsPlugin()],
  resolve: {
    alias: {
      '@languages': path.resolve(ROOT_DIR, 'languages'),
      '@ide': path.resolve(ROOT_DIR, 'ide/src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
    fs: {
      allow: [ROOT_DIR],
    },
  },
});
