import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

export default defineConfig({
  plugins: [solid()],
  base: './', // relative paths, so TV wrappers can load the files locally
  resolve: {
    alias: { '@jellyfin-tv/core': fileURLToPath(new URL('../../packages/jellyfin-core/src/index.ts', import.meta.url)) },
  },
  build: { target: 'chrome68' }, // older smart TV browsers
});
