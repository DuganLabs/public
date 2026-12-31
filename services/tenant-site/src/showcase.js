import { baseSecurityHeaders } from '@duganlabs/basenative/headers';
import photos from '../tenants/greenput/photos.json' with { type: 'json' };
import layers from '../tenants/basenative/photos.json' with { type: 'json' };

// Only first-party public assets. Nothing in a tenant manifest selects a host,
// configures a redirect or grants access to another tenant's media.
const waitlist = { label: 'Join the waitlist', href: '#lead' };
const greenput = {
  photos,
  showcase: {
    category: 'Coming soon',
    hero: { src: '/_bn/media/business-507679747a742c18.webp', alt: 'Sample Rivertown Electric dashboard with scheduled visits and a mobile job list' },
    icons: ['inbox', 'calendar', 'card'],
    feature: {
      src: '/_bn/media/customer-d52aefab3fb6cb2c.webp', alt: 'Sample Rivertown Electric customer portal with messages, a scheduled visit, an estimate and an invoice',
      category: 'For homeowners', title: 'Your job, in one place.',
      text: 'Message your contractor and see scheduled visits, estimates and invoices in one place. Access is by invitation.',
      link: waitlist,
    },
  },
};

const basenative = {
  photos: layers,
  showcase: {
    category: 'Coming soon',
    hero: {
      src: '/_bn/media/layers-75ab3e5071e48dd8.webp', smallSrc: '/_bn/media/layers-36d6079739f8f0dc.webp',
      square: true, alt: 'Three floating layers of frosted glass, amber and graphite',
    },
    icons: ['layers', 'spark', 'shield'],
  },
};

export function matchShowcase(siteId, hostname) {
  if (siteId === 'basenative' && hostname === 'basenative.com') return basenative;
  return siteId === 'greenput' && hostname === 'greenput.com' ? greenput : null;
}

// Only for known portfolio apexes. Reuse published branding and descriptive
// content without carrying over app actions, sign-in links or inquiry fields.
export function waitlistManifest(manifest, home, consentText, showcase) {
  const hero = home.sections.find(section => section.type === 'hero')?.props ?? {};
  const signup = home.sections.find(section => section.type === 'lead-capture-form')?.props;
  const points = home.sections.filter(section => section.type === 'points-grid');
  const sections = [
    { id: 'hero-1', type: 'hero', props: {
      headline: hero.headline ?? hero.heading,
      subheadline: hero.subheadline ?? hero.description,
      ...(!showcase ? { eyebrow: 'Coming soon' } : {}),
      ...(showcase || points.length ? { primaryCta: waitlist } : {}),
    } },
    ...points,
    { id: 'signup-1', type: 'lead-capture-form', props: {
      mode: 'email-signup',
      doubleOptIn: signup?.doubleOptIn,
      emailPlaceholder: signup?.emailPlaceholder,
      consentText,
      ...(showcase ? { heading: 'Get launch updates' } : {}),
      description: 'Get an email when we launch. Early access is by invitation only.',
      submitLabel: 'Join waitlist',
    } },
  ];
  return {
    ...manifest,
    header: { links: [] },
    footer: {},
    pages: manifest.pages.map(page => page === home ? { ...page, sections } : page),
  };
}

export function photoResponse(request, photos) {
  const { pathname, search } = new URL(request.url);
  if (search || !['GET', 'HEAD'].includes(request.method) || !Object.hasOwn(photos, pathname)) {
    return new Response(null, { status: 404, headers: { ...baseSecurityHeaders(), 'cache-control': 'no-store' } });
  }
  const body = request.method === 'HEAD' ? null : Uint8Array.from(atob(photos[pathname]), c => c.charCodeAt(0));
  return new Response(body, { headers: {
    ...baseSecurityHeaders(),
    'content-type': 'image/webp',
    'cache-control': 'public, max-age=31536000, immutable, no-transform',
    'cross-origin-resource-policy': 'same-origin',
  } });
}
