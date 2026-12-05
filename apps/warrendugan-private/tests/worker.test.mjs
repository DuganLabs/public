import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const assets = {
  async fetch(req) {
    const { pathname } = new URL(req.url);
    const files = { '/index.html': 'home', '/': 'home', '/contact.html': 'contact', '/ritual.html': 'ritual', '/404.html': 'missing' };
    if (pathname in files) return new Response(files[pathname], { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('nf', { status: 404 });
  },
};
const env = { ASSETS: assets };
const get = (p, init) => worker.fetch(new Request('https://private.warrendugan.com' + p, init), env);

test('serves the home page with security headers', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'home');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
});

test('contact is static and refuses POST (no storage)', async () => {
  assert.equal(await (await get('/contact')).text(), 'contact');
  const r = await get('/contact', { method: 'POST', body: new URLSearchParams({ name: 'a', email: 'a@example.com', message: 'hi' }) });
  assert.equal(r.status, 405);
});

test('ritual and unknown paths', async () => {
  assert.equal(await (await get('/ritual')).text(), 'ritual');
  const r = await get('/nope');
  assert.equal(r.status, 404);
  assert.equal(await r.text(), 'missing');
});
