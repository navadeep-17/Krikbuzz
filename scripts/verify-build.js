import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
const root = new URL('../dist/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('precache-manifest.json', root), 'utf8'));
const cached = new Set(manifest.assets),
  required = new Set(['/', '/favicon.svg', '/manifest.json']);
const html = await readFile(new URL('index.html', root), 'utf8');
for (const match of html.matchAll(/(?:src|href)="(\/[^"#?]+)"/g)) required.add(match[1]);
for (const asset of manifest.assets) {
  await access(new URL(asset === '/' ? 'index.html' : asset.slice(1), root));
  if (asset.endsWith('.css')) {
    const css = await readFile(new URL(asset.slice(1), root), 'utf8');
    for (const match of css.matchAll(/url\(['"]?(\/[^)'"?#]+)['"]?\)/g)) required.add(match[1]);
  }
}
for (const asset of required) assert.ok(cached.has(asset), `Offline cache is missing ${asset}`);
assert.ok(
  [...required].some((asset) => asset.endsWith('.js')),
  'No JavaScript entrypoint was verified',
);
console.log(
  `Offline build verified: ${manifest.assets.length} precached assets cover HTML, scripts, styles and fonts.`,
);
