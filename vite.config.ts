import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Build-time plugin that injects the exact hashed Vite JS/CSS/font assets and a unique
 * build version into dist/sw.js so offline mode works reliably after a single visit.
 */
function injectSwPrecache(): Plugin {
  return {
    name: 'estacade-sw-precache',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(ROOT_DIR, 'dist');
      const swPath = path.join(distDir, 'sw.js');
      const assetsDir = path.join(distDir, 'assets');
      if (!fs.existsSync(swPath) || !fs.existsSync(assetsDir)) return;

      const assetFiles = fs
        .readdirSync(assetsDir)
        .filter((f) => /\.(js|css|woff2)$/i.test(f))
        .sort()
        .map((f) => `./assets/${f}`);

      const buildHash = crypto
        .createHash('sha256')
        .update(assetFiles.join('\n'))
        .digest('hex')
        .slice(0, 10);

      const criticalList = ['./', './index.html', ...assetFiles];
      let swSrc = fs.readFileSync(swPath, 'utf8');
      swSrc = swSrc.replace('__ESTACADE_CACHE_VERSION__', `estacade-v2-${buildHash}`);
      swSrc = swSrc.replace(
        '/* __ESTACADE_PRECACHE_LIST__ */ []',
        JSON.stringify(criticalList),
      );
      fs.writeFileSync(swPath, swSrc, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), injectSwPrecache()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
