import { tenantExperience } from '@duganlabs/greenput/experiences';
import { publicInformationPage } from '@duganlabs/greenput/publishing';
import { releasePolicy } from './publication-access.js';

// A published configuration can still be the signup. Confirm that this exact
// public apex is currently serving the selected, intact marketing revision.
export async function releasedInformation(request, env, entry) {
  const url = new URL(request.url);
  const { tenantId, slug: siteId, hostname, config } = entry;
  const tenant = tenantExperience(siteId);
  const release = releasePolicy(env, siteId);
  if (!release.configured || !release.launch || env.TENANT_PAGES_SITE !== siteId ||
      env.ALLOW_PREVIEW_HOST === 'true' || !['GET', 'HEAD'].includes(request.method) ||
      !tenant || tenant.capabilities.includes('household') || entry.role !== 'public_apex' ||
      hostname !== tenant.domain || url.origin !== 'https://' + hostname || entry.canonicalOrigin !== url.origin ||
      !entry.customDomainActive || !env.DB?.prepare || config.status !== 'published' ||
      config.slug !== siteId || config.tenantId !== tenantId || config.manifest.siteId !== siteId) return null;

  const { manifest } = config;
  const candidates = manifest.pages.filter(page => page.path.startsWith('/pages/'));
  if (!candidates.length) return null;
  try {
    const current = await env.DB.prepare(`SELECT c.manifest_json, c.manifest_sha256 FROM tenants t
      JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
      JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex' AND h.hostname=t.domain
      WHERE t.id=? AND t.slug=? AND t.domain=? AND t.coming_soon=0 AND h.ssl_status='active'
        AND c.version=? AND c.version<>t.signup_version AND c.status='published' AND c.published_at IS NOT NULL
        AND 1=(SELECT COUNT(*) FROM tenant_hostnames WHERE tenant_id=t.id AND role='public_apex')
        AND 1=(SELECT COUNT(*) FROM tenant_site_configs WHERE tenant_id=t.id AND status='published')`)
      .bind(tenantId, siteId, hostname, config.version).first();
    if (!current || current.manifest_json !== JSON.stringify(manifest)) return null;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(current.manifest_json));
    if (Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') !== current.manifest_sha256)
      return null;
    const pages = candidates.map(publicInformationPage).filter(Boolean);
    const links = pages.map(page => ({ href: page.path, label: page.meta.title }));
    const selected = pages.find(page => page.path === url.pathname);
    if (!selected) return links.length ? { links } : null;
    const { schemaVersion, siteName, brand, lang } = manifest;
    if (manifest.pages.find(page => page.path === '/')?.meta.noindex) selected.meta.noindex = true;
    return { links, page: { schemaVersion, siteId, siteName, brand, lang, pages: [selected] } };
  } catch {
    // Optional navigation must never break the existing signup or legal pages.
    return null;
  }
}
