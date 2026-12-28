import { baseSecurityHeaders } from '@duganlabs/basenative/headers';
import photos from '../tenants/greenput/photos.json' with { type: 'json' };
import layers from '../tenants/basenative/photos.json' with { type: 'json' };

// Only first-party public assets. Nothing in a tenant manifest selects a host,
// configures a redirect or grants access to another tenant's media.
const customer = { label: 'Customer portal', href: 'https://app.greenput.com/portal/login' };
const business = { label: 'Business sign in', href: 'https://app.greenput.com/login' };
const greenput = {
  photos,
  headerLinks: [customer, business],
  showcase: {
    category: 'Field service software',
    hero: { src: '/_bn/media/field-d8942336af0107a0.webp', alt: 'A contractor checking his phone beside a service van' },
    icons: ['inbox', 'calendar', 'card'],
    feature: {
      src: '/_bn/media/doorstep-9223764bfb10fbe4.webp', alt: 'A contractor and homeowner reviewing a job together',
      category: 'For homeowners', title: 'Your job, in one place.',
      text: 'Message your contractor, check an estimate or find an invoice from your last visit.',
      link: customer,
    },
    signup: { title: 'Bring your crew to GreenPut', text: 'Enter your work email to request access to the private beta.' },
  },
};

const guide = {
  label: 'Get started',
  href: 'https://github.com/DuganLabs/public/blob/main/apps/basenative-framework/workspace/docs/getting-started.md',
};
const basenative = {
  photos: layers,
  headerLinks: [{ label: 'GitHub', href: 'https://github.com/DuganLabs/public/tree/main/apps/basenative-framework/workspace' }, guide],
  showcase: {
    category: 'Open-source UI library',
    hero: {
      src: '/_bn/media/layers-75ab3e5071e48dd8.webp', smallSrc: '/_bn/media/layers-36d6079739f8f0dc.webp',
      square: true, alt: 'Three floating layers of frosted glass, amber and graphite',
    },
    action: { label: 'Try a component', href: '#preview' },
    secondary: { label: 'Starter code', href: 'https://github.com/DuganLabs/public/tree/main/apps/basenative-framework/workspace/examples/starter' },
    icons: ['layers', 'spark', 'shield'],
    buttonPreview: { source: 'https://github.com/DuganLabs/public/blob/main/libs/basenative/src/components.js#L61' },
    signup: { title: 'Follow BaseNative', text: 'Get an email when new components and examples are ready.' },
  },
};

export function matchShowcase(siteId, hostname) {
  if (siteId === 'basenative' && hostname === 'basenative.com') return basenative;
  return siteId === 'greenput' && hostname === 'greenput.com' ? greenput : null;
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
