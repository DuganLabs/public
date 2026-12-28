// Fixed public release checks. No credentials, redirects, script execution or forms.
import { setTimeout as wait } from 'node:timers/promises';

const tenants = [
  'basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness',
  't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd',
];
const probes = tenants.map(tenant => ({ host: tenant + '.com', tenant, status: 200 }));
for (const tenant of ['basenative', 'greenput']) {
  const apex = tenant + '.com';
  probes.push(
    { host: 'www.' + apex, tenant, status: 301, target: 'https://' + apex + '/' },
    { host: 'private.' + apex, status: 302, target: 'https://private.' + apex + '/login' },
  );
}
const legalProbes = tenants.flatMap(tenant => ['/privacy', '/terms'].map(path =>
  ({ host: tenant + '.com', tenant, path, status: 200 })));
const fonts = ['alata-latin', 'instrument-sans-latin-variable', 'red-hat-mono-latin-variable'];

// Only messages built from the fixed probes and known reasons may survive a rollback.
class TenantVerificationError extends Error {}
export function tenantFailure(error) {
  return error instanceof TenantVerificationError ? error.message : undefined;
}

function inspectHome(html, waitlist) {
  const document = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  if (waitlist) {
    const visible = document.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    if (!/coming soon/i.test(visible) || !/by invitation only/i.test(visible) || !/join waitlist/i.test(visible)) return 'waitlist copy';
    if (!/<form\b[^>]*\baction="\/api\/lead"/i.test(document) || !/<input\b[^>]*\btype="email"/i.test(document)) return 'waitlist form';
    if (/<a\b[^>]*\bhref="https:\/\/(?:app|play|admin|customer|provider)\.[^"]+/i.test(document)) return 'public product link';
  }
  const footer = document.match(/<footer\b[^>]*data-bn="site-footer"[^>]*>[\s\S]*?<\/footer>/i)?.[0];
  const group = footer?.match(/<fieldset data-bn="appearance" data-scope="page">[\s\S]*?<\/fieldset>/)?.[0];
  const choices = [...(group ?? '').matchAll(/<input type="radio" name="bn-appearance" value="([^"]+)"/g)];
  if (choices.map(m => m[1]).join(',') !== 'system,light,dark') return 'footer theme';
  const styles = [...document.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n');
  if (!fonts.every(font => styles.includes('url("/_bn/fonts/' + font + '.woff2")'))) return 'font URLs';
  return null;
}

// Check the published BaseNative document, never the banner, footer or metadata.
function inspectLegal(html, path) {
  const doc = html.replace(/<!--[\s\S]*?-->|<(script|style|template|nav|footer|dialog)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const main = doc.match(/<main\b[^>]*data-template="LegalProsePage"[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
  const prose = main.match(/<article\b[^>]*data-variant="prose"[^>]*>([\s\S]*?)<\/article>/i)?.[1] ?? '';
  const heading = path === '/privacy' ? /<h1\b[^>]*>\s*Privacy\b/i : /<h1\b[^>]*>\s*Terms\b/i;
  if (!heading.test(prose)) return 'legal heading';
  for (const [, , attrs, body] of prose.matchAll(/<(p|li)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    if (/\shidden\b|\saria-hidden="true"/i.test(attrs)) continue;
    const text = body.replace(/<[^>]*>|&[#\w]+;/g, ' ').trim();
    if (!/^Last updated\b/i.test(text) && (text.match(/\p{L}+/gu)?.length ?? 0) >= 4) return null;
  }
  return 'legal body';
}

async function check({ host, tenant, status, target, path = '/' }, fetchImpl, timeoutMs, waitlist) {
  const url = 'https://' + host + path;
  const controller = new AbortController();
  let response;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    response = await fetchImpl(url, {
      method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal,
      headers: { Accept: 'text/html', 'Cache-Control': 'no-cache', 'User-Agent': 'DuganLabs product release verification' },
    });
    if (response.status !== status) return Number.isInteger(response.status) ? 'HTTP ' + response.status : 'invalid status';
    if (tenant && response.headers.get('x-greenput-tenant') !== tenant) return 'tenant';
    if (target) {
      const to = response.headers.get('location');
      return to && new URL(to, url).href === target ? null : 'redirect';
    }
    if (!/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) return 'content type';
    const html = await response.text();
    return path === '/' ? inspectHome(html, waitlist) : inspectLegal(html, path);
  } catch {
    return controller.signal.aborted ? 'timeout' : 'request failed';
  } finally {
    clearTimeout(timer);
    if (response?.body && !response.bodyUsed) void response.body.cancel().catch(() => {});
  }
}

// Opt into legal checks after promotion. The previous release may still have title-only documents.
export async function verifyTenantSites({ fetchImpl = globalThis.fetch, timeoutMs = 6000, retryMs = 2000, includeLegal = false, waitlist = false } = {}) {
  const selected = includeLegal ? probes.concat(legalProbes) : probes;
  let pending = selected;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) await wait(retryMs * (attempt - 1));
    const failed = [];
    for (let i = 0; i < pending.length; i += 5) {
      const batch = pending.slice(i, i + 5);
      const results = await Promise.all(batch.map(probe => check(probe, fetchImpl, timeoutMs, waitlist)));
      batch.forEach((probe, j) => {
        if (results[j]) failed.push({ ...probe, reason: results[j] });
      });
    }
    if (!failed.length) return { checks: selected.length, attempts: attempt };
    pending = failed;
  }
  // Do not copy response bodies, Location values or provider errors into release logs.
  throw new TenantVerificationError('Tenant verification failed for ' + pending.map(p => p.host + (p.path ?? '') + ' (' + p.reason + ')').join(', '));
}
