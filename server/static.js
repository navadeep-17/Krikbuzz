import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';

const DIST = resolve('dist');
const TYPES = {
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  svg: 'image/svg+xml',
};

/** Serve the built client. The build writes .br and .gz files, so no CPU is spent per request. */
export function serveClient(app) {
  if (!existsSync(resolve(DIST, 'index.html'))) return;
  app.use((req, res, next) => {
    const file = req.path === '/' ? '/index.html' : req.path;
    const type = TYPES[file.split('.').at(-1)];
    if (
      (req.method !== 'GET' && req.method !== 'HEAD') ||
      !type ||
      !/^[\w./-]+$/.test(file) ||
      file.includes('..')
    )
      return next();
    const accepted = String(req.headers['accept-encoding'] || '');
    for (const [encoding, extension] of [
      ['br', '.br'],
      ['gzip', '.gz'],
    ])
      if (accepted.includes(encoding) && existsSync(DIST + file + extension)) {
        res.set({
          'Content-Encoding': encoding,
          'Content-Type': `${type}; charset=utf-8`,
          Vary: 'Accept-Encoding',
          'Cache-Control': cachePolicy(file),
        });
        return res.sendFile(DIST + file + extension, { cacheControl: false });
      }
    next();
  });
  app.use(
    express.static(DIST, {
      cacheControl: false,
      setHeaders: (res, path) => res.set('Cache-Control', cachePolicy(path.slice(DIST.length))),
    }),
  );
  app.get('/{*path}', (_req, res) =>
    res.set('Cache-Control', 'no-cache').sendFile(resolve(DIST, 'index.html')),
  );
}

// Hashed filenames never change content. Everything else must be revalidated, above all the
// service worker and its manifest, or an old release could pin itself in the browser.
function cachePolicy(path) {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (path.startsWith('/fonts/') || path.startsWith('/icons/')) return 'public, max-age=604800';
  return 'no-cache';
}
