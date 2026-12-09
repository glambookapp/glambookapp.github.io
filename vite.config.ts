import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Stamps the service worker with a build id so phones pick up each new version.
function swVersion(): Plugin {
  return {
    name: 'sw-version',
    apply: 'build',
    closeBundle() {
      const p = resolve(__dirname, 'dist/sw.js');
      const assets = readdirSync(resolve(__dirname, 'dist/assets')).map((f) => './assets/' + f);
      writeFileSync(p, readFileSync(p, 'utf8').replace('__BUILD__', Date.now().toString(36)).replace("'__ASSETS__'", assets.map((a) => JSON.stringify(a)).join(', ')));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), swVersion()],
  build: { target: ['es2020', 'safari14'], sourcemap: false, chunkSizeWarningLimit: 800 },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);
