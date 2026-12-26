import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';

const PUBLIC = ['favicon.svg', 'manifest.json', 'theme.js'];

/** After the bundle is written: list and version the offline shell, then precompress text. */
function offlineShell() {
  return {
    name: 'krikbuzz-offline-shell',
    apply: 'build',
    enforce: 'post',
    writeBundle({ dir }, bundle) {
      const list = (folder) =>
        readdirSync(join(dir, folder))
          .filter((name) => /\.(woff2|png)$/.test(name))
          .map((name) => `${folder}/${name}`);
      const files = [
        ...PUBLIC,
        ...list('fonts'),
        ...list('icons'),
        ...Object.keys(bundle).filter((name) => name !== 'index.html'),
      ];
      const hash = createHash('sha256');
      for (const file of ['index.html', ...files]) hash.update(readFileSync(join(dir, file)));
      const version = hash.digest('hex').slice(0, 12);
      writeFileSync(
        join(dir, 'precache-manifest.json'),
        JSON.stringify({ version, assets: ['/', ...files.map((file) => `/${file}`)] }),
      );
      const worker = join(dir, 'sw.js');
      writeFileSync(worker, readFileSync(worker, 'utf8').replace('__BUILD__', version));
      for (const file of ['index.html', 'sw.js', ...files]) {
        if (!/\.(js|css|html|svg|json)$/.test(file)) continue;
        const source = readFileSync(join(dir, file));
        writeFileSync(join(dir, `${file}.br`), brotliCompressSync(source));
        writeFileSync(join(dir, `${file}.gz`), gzipSync(source, { level: 9 }));
      }
    },
  };
}

export default defineConfig({
  plugins: [offlineShell()],
  server: {
    proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
  build: { outDir: 'dist' },
});
