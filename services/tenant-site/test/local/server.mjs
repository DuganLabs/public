// Local launcher and its browser test only. No Wrangler config, upstream
// credentials, Cloudflare client or fallback to the network.
import './offline.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import '../../../leads/test/_ts.mjs';
import leads from '../../../leads/src/index.js';
import { asD1, d1 } from '../../../leads/test/_d1.mjs';
import { buildOwnerSessionCookie, signOwnerSession } from '@duganlabs/basenative';
import { noopMailer } from '@duganlabs/greenput';
import { buildSeedSql, loadAllDomainConfigs } from '../../../../tools/greenput/seed-all-domains.mjs';
import { createTenantSiteWorker } from '../../src/index.js';
import { OWNER_MOUNTS } from '../../src/private-hosts.js';
import { openRows, addRow, rows, rowsPath } from './rows.mjs';

function localBindings(db, sites) {
  const DB = asD1(db);
  return {
    async fetch(input, init) {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.origin !== 'https://leads.internal') return new Response(null, { status: 403 });
      if (req.method === 'GET' && ['/leads', '/lead-summary'].includes(url.pathname)) {
        return leads.fetch(req, { DB });
      }
      // No delivery, anti-bot provider, billing or contractor routing. Never
      // persist contact details, tokens, request metadata or arbitrary fields.
      if (req.method === 'POST' && url.pathname === '/lead') {
        const { email, source } = await req.json();
        const site = sites.find(s => s.slug === source);
        if (!site || !/^synthetic\+[a-z0-9-]{1,40}@example\.com$/.test(email)) {
          return Response.json({ error: 'email' }, { status: 400 });
        }
        addRow(db, site, 'Sample signup', email);
        return Response.json({ ok: true });
      }
      return new Response('Unbound local service', { status: 503 });
    },
  };
}

const deny = (status = 403) => new Response('Unavailable in the local replica', { status });
const loopback = '127.0.0.1';

export async function run(file, command = 'start') {
  const sites = loadAllDomainConfigs();
  const db = openRows(file, sites, command);
  if (command !== 'start') {
    db.close();
    return;
  }

  // Refresh the catalog from this checkout on each run. Only fixture rows persist.
  const catalog = d1();
  catalog.db.exec(buildSeedSql(sites));
  const worker = createTenantSiteWorker({ mailer: noopMailer });
  const env = {
    DB: catalog.DB, LEADS: localBindings(db, sites),
    OWNER_EMAILS: 'owner@example.com', OWNER_AUTH_SECRET: crypto.randomUUID(),
  };
  const cookie = buildOwnerSessionCookie(await signOwnerSession(env.OWNER_EMAILS, env.OWNER_AUTH_SECRET));
  const csrf = crypto.randomUUID();
  const hosts = new Map(sites.flatMap(site => site.hostnames.map(h => [h.hostname, site])));
  const suffix = '.' + crypto.randomUUID().slice(0, 12) + '.localhost';
  const address = host => host + suffix + ':' + port;
  const origin = host => 'http://' + address(host);
  const destinations = new Map();

  function localUrl(value, base) {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.port || !hosts.has(url.hostname)) return null;
    return origin(url.hostname) + url.pathname + url.search + url.hash;
  }

  async function dispatch(req, host, target) {
    const { method, headers } = req;
    const site = hosts.get(host);
    const editor = target.pathname === rowsPath && host === 'private.' + site.domain;
    if (!['GET', 'HEAD', 'POST'].includes(method)) return deny(405);
    if (target.pathname.startsWith('/__local/') && !editor) return deny(404);
    const forwarded = new Headers({ host });
    for (const key of ['accept', 'accept-language', 'cookie', 'sec-gpc']) {
      if (headers[key]) forwarded.set(key, headers[key]);
    }
    let body;
    if (method === 'POST') {
      if (headers.origin !== origin(host) || (!editor && target.pathname !== '/api/lead')) return deny();
      if (headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return deny(415);
      forwarded.set('origin', target.origin);
      forwarded.set('content-type', headers['content-type']);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 8192) return deny(413);
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }
    const request = new Request(target, { method, headers: forwarded, body });
    if (editor) return rows(request, db, site, { csrf, cookie, mount: OWNER_MOUNTS[site.slug] ?? '' });
    return worker.fetch(request, env);
  }

  const server = createServer(async (req, res) => {
    try {
      const host = destinations.get(req.headers.host);
      if (!host || !req.url.startsWith('/')) return res.writeHead(421).end();
      const base = 'https://' + host;
      const target = new URL(req.url, base);
      if (target.origin !== base) return res.writeHead(400).end();
      const response = await dispatch(req, host, target);
      const headers = response.headers;
      const location = headers.get('location');
      if (location) {
        const local = localUrl(location, target);
        if (!local) return res.writeHead(502).end();
        res.setHeader('location', local);
      }
      for (const key of ['content-type', 'content-disposition', 'x-greenput-tenant', 'x-content-type-options']) {
        if (headers.has(key)) res.setHeader(key, headers.get(key));
      }
      if (headers.has('set-cookie')) res.setHeader('set-cookie', headers.getSetCookie());
      res.setHeader('cache-control', 'no-store');
      // Native form submissions need a non-null Origin for the POST check.
      res.setHeader('referrer-policy', 'same-origin');
      res.setHeader('x-dns-prefetch-control', 'off');
      res.setHeader('permissions-policy', 'publickey-credentials-get=(), publickey-credentials-create=()');
      let data = Buffer.from(await response.arrayBuffer());
      if (headers.get('content-type')?.startsWith('text/html')) {
        // Preserve Worker nonces but remove third-party CSP allowances. Map
        // navigation as well as redirects, including across known tenants.
        const policy = headers.get('content-security-policy') ?? "default-src 'none'";
        res.setHeader('content-security-policy', policy.replace(/ https?:\/\/[^\s;]+/gi, ''));
        data = data.toString().replace(/\b(href|action|src)\s*=\s*(["'])\s*((?:[a-z]+:|\/\/).*?)\2/gi,
          (_, attr, quote, url) => attr + '=' + quote + (localUrl(url, target) ?? '/__local/blocked') + quote);
      }
      res.writeHead(response.status).end(data);
    } catch {
      res.writeHead(500).end('Local Worker error');
    }
  });
  server.on('close', () => { db.close(); catalog.db.close(); });
  server.listen(0, loopback);
  await once(server, 'listening');
  const { port } = server.address();
  for (const host of hosts.keys()) destinations.set(address(host), host);
  return { server, origin };
}
