import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { createRequire } from 'module';
import { stampServiceWorker } from './src/lib/sw-stamp';

import fs from 'fs';
import { lucideNamesIn, lucideSubset, type IconSet } from './src/lib/icon-subset';

// Load the shared repo-root .env (PORT for the web app is WEB_PORT there).
const rootDir = path.resolve(import.meta.dirname, '..', '..');
const envFile = path.join(rootDir, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
if (process.env.WEB_PORT) process.env.PORT = process.env.WEB_PORT;
process.env.BASE_PATH ??= '/';

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    'BASE_PATH environment variable is required but was not provided.',
  );
}

/**
 * The Lucide icons the source names, as one module. Iconify otherwise fetches each icon from a remote API the first time it
 * is drawn, so a page opened offline (or on a flaky link) had blank buttons.
 */
function coveIcons(): Plugin {
  const id = 'virtual:cove-icons';
  const srcDir = path.resolve(import.meta.dirname, 'src');
  const sources = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return sources(full);
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [full] : [];
    });
  return {
    name: 'cove-icons',
    resolveId: (source) => (source === id ? '\0' + id : undefined),
    load(source) {
      if (source !== '\0' + id) return undefined;
      const set = createRequire(import.meta.url)('@iconify-json/lucide/icons.json') as IconSet;
      const names = [...new Set(sources(srcDir).flatMap((f) => lucideNamesIn(fs.readFileSync(f, 'utf8'))))].sort();
      const { subset, missing } = lucideSubset(set, names);
      if (missing.length) this.warn('Not in the Lucide set (they will not draw): ' + missing.join(', '));
      return 'export default ' + JSON.stringify(subset) + ';';
    },
  };
}

// public/sw.js is copied as it is; this gives its cache a name that changes with the build, so a new worker drops the old build's bundles.
function stampSwCache(): Plugin {
  let outDir = '';
  return {
    name: 'cove-stamp-sw-cache',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const sw = path.join(outDir, 'sw.js');
      if (!fs.existsSync(sw)) return;
      fs.writeFileSync(sw, stampServiceWorker(fs.readFileSync(sw, 'utf8'), fs.readdirSync(path.join(outDir, 'assets'))));
    },
  };
}

export default defineConfig({
  base: basePath,
  envDir: rootDir,
  plugins: [
    coveIcons(),
    react(),
    tailwindcss({ optimize: false }),
    stampSwCache(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
    // Vite's own CORS layer answers preflights with a localhost-only allowlist, which
    // rejects the browser extension (chrome-extension://…) before the /api proxy runs.
    // Disable it so preflights reach the API server, which handles CORS itself.
    cors: false,
    // Forward API calls to the local API server so the UI and API share an origin.
    proxy: {
      // Keep the browser's Host: the API refuses a write whose Origin host differs from the Host it sees.
      '/api': { target: `http://localhost:${process.env.API_PORT ?? '8080'}`, changeOrigin: false },
    },
  },
  // Same /api forwarding as dev so a production build can be tested locally (e2e PWA checks).
  preview: {
    // The real host answers every response (assets included) with "Vary: Origin" (app.ts: cors({ origin: true })). Say so here too, or a Cache API match that
    // ignores Origin differences would pass these tests and still fail on Catalyst.
    headers: { Vary: 'Origin' },
    proxy: {
      // Keep the browser's Host: the API refuses a write whose Origin host differs from the Host it sees.
      '/api': { target: `http://localhost:${process.env.API_PORT ?? '8080'}`, changeOrigin: false },
    },
    strictPort: true,
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
