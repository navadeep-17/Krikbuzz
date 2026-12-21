import { defineConfig } from 'vite';
import { readdirSync } from 'node:fs';
export default defineConfig({
  plugins: [
    {
      name: 'krikbuzz-offline-precache',
      enforce: 'post',
      apply: 'build',
      generateBundle(_options, bundle) {
        const fonts = readdirSync(new URL('./public/fonts', import.meta.url))
          .filter((name) => /\.(css|ttf|woff2?)$/.test(name))
          .map((name) => `/fonts/${name}`);
        const assets = [
          ...new Set([
            '/',
            '/favicon.svg',
            '/manifest.json',
            ...Object.keys(bundle).map((name) => `/${name}`),
            ...fonts,
          ]),
        ];
        this.emitFile({
          type: 'asset',
          fileName: 'precache-manifest.json',
          source: JSON.stringify({ assets }),
        });
      },
    },
  ],
  server: {
    proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
  build: { outDir: 'dist' },
});
