import { baseSecurityHeaders } from '@duganlabs/basenative/headers';
import photos from '../tenants/greenput/photos.json' with { type: 'json' };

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

export function matchShowcase(siteId, hostname) {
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
