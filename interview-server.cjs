'use strict';
// Render entry point for rtj-prompter: Interview relay first, static files second.
// Prepared by Selah, Dec 17, 2026, for the Option A deploy (Curtis's ship word given).
// - /guest, /guest-link.js, /interview/signal are handled by Astra's guest-relay.cjs
//   exactly as built (it reads guest.html + guest-link.js from this same directory).
// - Everything else serves the repo's static files, so the existing site keeps
//   answering at the root while the service type changes from Static to Web.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const relay = require('./guest-relay.cjs');

const root = __dirname;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (pathname === '/guest' || pathname === '/guest-link.js' || pathname === '/interview/signal') {
    relay(req, res, () => { res.writeHead(404).end(); });
    return;
  }
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

server.listen(Number(process.env.PORT || 19460), '0.0.0.0');
