import { DEMO_WORKSPACE_NAME } from '../../../../libs/shared/models/src/demo-workspace.js';
import {
  aiContext,
  investorsContext,
  pricingContext,
  shot,
  type PricingPlan,
} from './page-data.js';
import {
  CANONICAL_ONE_SENTENCE,
  OPERATOR_BODY_NAME,
  operatorBodyByline,
  SUPPORT_EMAIL,
} from './geo/entity.js';

/**
 * The marketing routes that PR #276 left on the old shell, restated in the
 * v4 section vocabulary (section / article / header / menu). Copy is the
 * copy those pages already served. Icons are the shared sprite.
 */

const check = '<svg aria-hidden="true"><use href="#i-check"/></svg>';
const chev = '<svg aria-hidden="true"><use href="#i-chev"/></svg>';

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function icon(id: string): string {
  return `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
}

function hero(options: {
  id: string;
  headingId: string;
  title: string;
  lead: string;
  extra?: string;
  /** Inner HTML of the hero figure: one img, or nested figures for the composite. */
  figure?: string;
}): string {
  const visual = options.figure ? `<figure>${options.figure}</figure>` : '';
  return `<section id="${options.id}" data-sec="s1" data-density="spacious" aria-labelledby="${options.headingId}"><header><h1 id="${options.headingId}">${options.title}</h1><p>${options.lead}</p>${options.extra ?? ''}</header>${visual}</section>`;
}

function prose(id: string, heading: string, body: string): string {
  return `<section data-density="spacious" aria-labelledby="${id}"><header><h2 id="${id}">${heading}</h2></header><article variant="flat">${body}</article></section>`;
}

function passage(body: string): string {
  return `<section data-density="spacious"><article variant="flat">${body}</article></section>`;
}

function cta(
  id: string,
  heading: string,
  paragraphs: string[],
  menu: string,
): string {
  const copy = paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join('');
  return `<section data-density="spacious" aria-labelledby="${id}"><header><h2 id="${id}">${heading}</h2>${copy}<menu>${menu}</menu></header></section>`;
}

function faq(
  id: string,
  heading: string,
  items: ReadonlyArray<{ question: string; answer: string }>,
): string {
  const rows = items
    .map(
      (item) =>
        `<details><summary>${chev}${esc(item.question)}</summary><p>${esc(item.answer)}</p></details>`,
    )
    .join('');
  return `<section data-density="spacious" aria-labelledby="${id}"><header><h2 id="${id}">${heading}</h2></header>${rows}</section>`;
}

function planArticle(plan: PricingPlan): string {
  const items = plan.features
    .map((feature) => `<li>${check}${esc(feature)}</li>`)
    .join('');
  const variant = plan.featured ? 'featured' : 'raised';
  const featured = plan.featured ? ' data-featured' : '';
  const kicker = plan.featured ? '<p>Core revenue model</p>' : '';
  const button = plan.featured ? 'primary' : 'secondary';
  return `<article variant="${variant}"${featured}>${kicker}<h3>${esc(plan.name)}</h3><p>${esc(plan.priceLabel)}</p><p>${esc(plan.tagline)}</p><ul>${items}</ul><menu><li><a variant="${button}" href="${esc(plan.ctaHref)}">${esc(plan.cta)}</a></li></menu></article>`;
}

const pricingPlans = pricingContext.plans.map(planArticle).join('');

export const pricingTemplate = `${hero({
  id: 'pricing',
  headingId: 'pricing-heading',
  title: 'Know when a booking is billable',
  lead: pricingContext.description,
  figure: shot('scheduling-week', 'high'),
})}
<section data-density="spacious" aria-labelledby="pricing-plans"><header><h2 id="pricing-plans">Pricing plans</h2></header>${pricingPlans}</section>
${prose(
  'pricing-billing-support',
  'Transparent billing, payment methods, and support',
  `<p>Track a GreenPut booking fee separately from the contractor’s invoice to the homeowner. When a supported provider is connected, its processing terms and fees still apply. No live merchant payment or integration is implied by a demo. Review our <a href="/terms">Terms of Service</a> or contact <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</p>`,
)}
${faq('faq-heading', 'Frequently Asked Questions', pricingContext.faqs)}`;

export const privacyTemplate = `${hero({
  id: 'privacy',
  headingId: 'privacy-heading',
  title: 'Privacy Policy',
  lead: 'Last updated November 28, 2026.',
})}
${passage(`<p>${OPERATOR_BODY_NAME} ("we", "us"), operating as a sole proprietorship at greenput.com, builds browser-native operations and communications software for trade contractors. This policy explains what personal data we collect, how we use and protect it, and how you can exercise your privacy rights.</p>`)}
${prose(
  'privacy-collect',
  'What we collect',
  '<p>We collect information you provide directly, including your name, email address, business name, trade, contact form messages, billing details processed by Stripe, and — when you verify your account during onboarding — your U.S. mobile phone number and explicit SMS verification consent record. We also log basic request metadata (such as referring page and IP address) to prevent spam and abuse. We do not use third-party advertising pixels or cross-site tracking cookies.</p>',
)}
${prose(
  'privacy-use',
  'How we use and share information',
  `<p>We use your information to verify accounts, operate GreenPut, deliver transactional email notifications, process billing and invoices, and respond to support requests. We never sell your personal information. We share information only with:</p>
<ul>
<li><strong>Service providers acting on our behalf</strong> — Cloudflare (hosting and storage), Twilio Verify (strictly for one-time onboarding and account phone verification codes), Twilio SendGrid (transactional email digests and notifications), and Stripe (Checkout and Invoicing payment processing).</li>
<li><strong>The contractor you choose</strong> — when a homeowner books or requests a job, their name, contact information, service address, and job details go only to the selected contractor.</li>
<li><strong>A second contractor, only with your separate permission</strong> — if the selected shop cannot take the job, GreenPut asks for an explicit per-field grant before sharing with another verified contractor, and provides a revocable sharing receipt.</li>
</ul>`,
)}
${prose(
  'privacy-texts',
  'Mobile information and SMS verification',
  `<p>${OPERATOR_BODY_NAME} uses SMS strictly for one-time onboarding and account phone verification via Twilio Verify. We do not send SMS marketing messages or ongoing outbound SMS promotions. Message frequency varies. Message and data rates may apply. Reply STOP to opt out and HELP for help.</p>
<p><strong>No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. All the above categories exclude text messaging originator opt-in data and consent; this information will not be shared with any third parties.</strong></p>`,
)}
${prose(
  'privacy-retention',
  'Data retention',
  '<p>We retain contact submissions and account records for as long as needed to provide the service, maintain security and anti-abuse logs, and comply with legal and accounting obligations. You may request account or data deletion at any time.</p>',
)}
${prose(
  'privacy-rights',
  'Your rights',
  `<p>You may request access to, correction of, export of, or deletion of your personal information at any time by emailing <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> or submitting the <a href="/contact">contact form</a>.</p>`,
)}
${prose(
  'privacy-controls',
  'Control over job information',
  '<p>When a participating contractor offers data permissions, review which details are needed and who receives them. An additional shop needs separate permission. Revoking a grant stops future access through that grant; it does not undo previous authorized use or required recordkeeping. You can ask for a copy of your information using the contacts above.</p>',
)}
${prose(
  'privacy-contact',
  'Contact us',
  `<p>Questions about this Privacy Policy? Email <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> or use our <a href="/contact">contact form</a>. ${operatorBodyByline()}.</p>`,
)}`;

export const termsTemplate = `${hero({
  id: 'terms',
  headingId: 'terms-heading',
  title: 'Terms of Service',
  lead: 'Last updated November 28, 2026.',
})}
${passage(
  `<p>These Terms of Service govern your access to and use of greenput.com and the GreenPut platform operated by ${OPERATOR_BODY_NAME} as a sole proprietorship. By creating an account or using the site, you agree to these terms and our <a href="/privacy">Privacy Policy</a>.</p>`,
)}
${prose(
  'terms-using',
  'Using GreenPut',
  '<p>You agree to provide accurate account information, maintain only one verified account per unique U.S. mobile phone number, and refrain from unlawful, abusive, fraudulent, or disruptive use of the site or platform.</p>',
)}
${prose(
  'terms-texts',
  'SMS One-Time Verification Program',
  `<p>${operatorBodyByline()}. GreenPut sends SMS messages strictly for one-time onboarding and account phone verification codes via Twilio Verify. We do not send marketing texts or promotional SMS campaigns. By checking the separate SMS verification consent box during onboarding, you opt in to receive one-time verification text messages at the mobile number you provide.</p>
<ul>
<li><strong>Opt-out:</strong> Reply <strong>STOP</strong> at any time to opt out of SMS verification messages.</li>
<li><strong>Help:</strong> Reply <strong>HELP</strong> for assistance, or email <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</li>
<li><strong>Frequency &amp; rates:</strong> Message frequency varies. Message and data rates may apply.</li>
<li><strong>Carrier disclaimer:</strong> Carriers are not liable for delayed or undelivered messages.</li>
<li><strong>Privacy:</strong> Consent to receive SMS verification codes is not a condition of purchase. See our <a href="/privacy">Privacy Policy</a> for mobile data handling.</li>
</ul>`,
)}
${prose(
  'terms-billing',
  'Billing, Cancellations, and Refunds',
  `<p>GreenPut charges no recurring subscription tiers. Usage-based charges and invoices are processed through Stripe Checkout (supporting major cards, Apple Pay, and Google Pay) and Stripe Invoicing.</p>
<ul>
<li><strong>Cancellations:</strong> You may pause lead delivery or close your account at any time without cancellation fees by updating your workspace settings or emailing <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.</li>
<li><strong>Refunds:</strong> If you are billed in error, experience a duplicate charge, or close your account with an unused prepaid balance, contact <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> within 30 days of the transaction date. Approved refunds are issued back to the original payment method within 5–10 business days.</li>
<li><strong>Disputes:</strong> Please reach out to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> first so we can resolve billing questions quickly before initiating a card dispute.</li>
</ul>`,
)}
${prose(
  'terms-warranty',
  'Disclaimer of warranties',
  '<p>GreenPut and greenput.com are provided "as is" and "as available" without warranties of any kind, express or implied. Pricing, feature descriptions, and availability may change with notice.</p>',
)}
${prose(
  'terms-changes',
  'Changes to these terms',
  '<p>We may update these Terms of Service as GreenPut evolves. The date at the top of this page reflects the most recent revision.</p>',
)}
${prose(
  'terms-contact',
  'Contact us',
  `<p>Questions about these terms, SMS verification, or billing? Email <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a> or use our <a href="/contact">contact form</a>. ${operatorBodyByline()}.</p>`,
)}`;

export const technologyTemplate = `${hero({
  id: 'technology',
  headingId: 'technology-heading',
  title: 'We measured it, so you don’t have to take our word for it',
  lead: 'Every number on this page comes from a Lighthouse report our own CI produces automatically — on the same reference site you can visit right now.',
  extra:
    '<menu><li><a href="{{ demoUrl }}" variant="accent" rel="noopener noreferrer">View the Live Reference Site</a></li></menu>',
  figure: shot('portal', 'high'),
})}
<section data-density="spacious"><article variant="flat"><p>This is <strong>${DEMO_WORKSPACE_NAME}</strong> — a fictional residential electrician built entirely on the same tenant-site platform every GreenPut contractor gets. It’s clearly labelled as a demo and kept out of search results (see Methodology below for why), but the HTML, CSS, and server it runs on are exactly what a paying customer’s site runs on.</p>
<p>We ran it — and two publicly available alternatives contractors are commonly sold today — through Google Lighthouse, on both mobile and desktop, on {{ measuredOn }}.</p></article></section>
<section data-density="spacious" aria-labelledby="tech-scores-heading"><header><h2 id="tech-scores-heading">Lighthouse scores (mobile)</h2></header>
<ul>
<template @for="site of sites; track site.id">
<li><article variant="plain" :data-featured="site.isGreenput ? '' : null"><h3>{{ site.name }}</h3>
<ul data-bn="bn-metrics">
<li data-bn="bn-metric"><strong>{{ site.mobile.performance }}</strong><small>Performance</small></li>
<li data-bn="bn-metric"><strong>{{ site.mobile.accessibility }}</strong><small>Accessibility</small></li>
<li data-bn="bn-metric"><strong>{{ site.mobile.bestPractices }}</strong><small>Best practices</small></li>
<li data-bn="bn-metric"><strong>{{ site.mobile.seo }}</strong><small>SEO</small></li>
</ul>
<p>{{ site.pageWeightKb }} KB · {{ site.requests }} requests · {{ site.lcpMobileMs }}ms LCP</p>
</article></li>
</template>
</ul>
<p>* GreenPut’s SEO score excludes Lighthouse’s "is-crawlable" check — the demo tenant is deliberately noindexed so it never competes with a real customer in search results. A real GreenPut tenant site is not noindexed. See Methodology.</p>
</section>
<section data-density="spacious" aria-labelledby="tech-table-heading"><header><h2 id="tech-table-heading">The full comparison</h2></header>
<figure tabindex="0" role="region" aria-labelledby="tech-table-heading">
<table>
<thead>
<tr>
<th scope="col">Site</th>
<th scope="col">Perf. (mobile / desktop)</th>
<th scope="col">Access. (mobile / desktop)</th>
<th scope="col">Best Practices (mobile / desktop)</th>
<th scope="col">SEO (mobile / desktop)</th>
<th scope="col">LCP (mobile)</th>
<th scope="col">Page weight</th>
<th scope="col">Requests</th>
</tr>
</thead>
<tbody>
<template @for="site of sites; track site.id">
<tr :data-featured="site.isGreenput ? '' : null">
<th scope="row">{{ site.name }}</th>
<td>{{ site.mobile.performance }} / {{ site.desktop.performance }}</td>
<td>{{ site.mobile.accessibility }} / {{ site.desktop.accessibility }}</td>
<td>{{ site.mobile.bestPractices }} / {{ site.desktop.bestPractices }}</td>
<td>{{ site.mobile.seo }} / {{ site.desktop.seo }}</td>
<td>{{ site.lcpMobileMs }}ms</td>
<td>{{ site.pageWeightKb }} KB</td>
<td>{{ site.requests }}</td>
</tr>
</template>
</tbody>
</table>
</figure>
</section>
<section data-density="spacious" aria-labelledby="tech-produces"><header><h2 id="tech-produces">What actually produces these numbers</h2></header><ul><li><article variant="plain">${icon('i-code')}<h3>Server-rendered HTML, no framework runtime tax</h3><p>Every tenant page is rendered to plain HTML on Cloudflare’s edge with <code>@basenative/server</code> — there’s no client-side framework to download, hydrate, or execute before the page is usable. That’s most of why Total Blocking Time measured 0ms on the reference site above: there’s barely any JavaScript to block the main thread with in the first place.</p></article></li><li><article variant="plain">${icon('i-doc')}<h3>Structured data by default</h3><p>Every tenant page ships LocalBusiness JSON-LD from that contractor’s own row: name, and phone, email, or address only when the row has them. The About page’s FAQ is the same list the page shows — a licence line only when a licence number is stored, a service area only from the city and state on file, and a one-business-day response line. There is no question offering an estimate at no charge, and no insurance claim. FAQPage markup is built from that same list.</p></article></li><li><article variant="plain">${icon('i-eye')}<h3>Image handling — not demonstrated here</h3><p>The reference site above intentionally ships with no photos, so none of the numbers above include image weight — we didn’t want to invent stock photography that could read as a real business’s real work. In production, tenant logos and job photos are served through Cloudflare’s image resizing, so a real tenant’s own numbers will include images and may differ from what’s shown here.</p></article></li><li><article variant="plain">${icon('i-shield')}<h3>Security headers on every response</h3><p>Content-Security-Policy, HSTS, X-Frame-Options, and the rest are set on every response by default, not bolted on after the fact.</p></article></li></ul></section>
<section data-density="spacious" aria-labelledby="tech-method"><header><h2 id="tech-method">Methodology</h2></header><ul><li>${icon('i-gauge')}<p>We ran <a href="https://developer.chrome.com/docs/lighthouse/overview" rel="noopener noreferrer">Google Lighthouse</a> against each site, on both a throttled mobile connection and desktop, using the same script our own CI runs on every push to main (<code>scripts/audit/lighthouse.mjs</code>). After staging deploys, CI re-runs it against the reference site’s always-on staging deployment as a post-deploy check, and fails that run when performance or best-practices drop below 90, or accessibility or SEO drops below 95.</p></li><li>${icon('i-search')}<p>The two comparison sites are a mainstream SaaS website-builder’s own public template preview and a free, publicly downloadable HTML template — both real, both live at the time of measurement, and both measured on {{ measuredOn }}. We’re deliberately not naming or linking either one: this page exists to make an honest, provable point about a category of product contractors are sold today, not to call out a specific business or template author.</p></li><li>${icon('i-shield')}<p>What we didn’t do: we didn’t audit any specific competitor’s paying customer site, we didn’t invent numbers for anything we couldn’t measure ourselves, and we didn’t give the reference site any credential, license number, or testimonial it doesn’t actually have.</p></li></ul></section>
${cta(
  'tech-cta-heading',
  'Want this for your business?',
  [
    'Every GreenPut tenant site is built on the same platform as the reference site above.',
  ],
  '<li><a href="https://app.greenput.com/onboarding" variant="accent">Get Started</a></li>',
)}`;

const toolIcons = ['i-search', 'i-doc', 'i-lock'] as const;

const aiTools = aiContext.tools
  .map(
    (tool, index) =>
      `<li><article variant="plain">${icon(toolIcons[index] ?? 'i-code')}<h3><code>${esc(tool.name)}</code></h3><p>${esc(tool.summary)}</p><p>${esc(tool.access)}</p></article></li>`,
  )
  .join('');

const modelIcons = [
  'i-receipt',
  'i-layers',
  'i-heart-hand',
  'i-chart',
] as const;

const investorCards = investorsContext.modelPoints
  .map(
    (point, index) =>
      `<li><article variant="plain">${icon(modelIcons[index] ?? 'i-flag')}<h3>${esc(point.title)}</h3><p>${esc(point.description)}</p></article></li>`,
  )
  .join('');

const compoundIcons = ['i-bolt', 'i-flag', 'i-loop'] as const;

const compoundCards = investorsContext.compoundPoints
  .map(
    (point, index) =>
      `<li><article variant="plain">${icon(compoundIcons[index] ?? 'i-layers')}<h3>${esc(point.title)}</h3><p>${esc(point.description)}</p></article></li>`,
  )
  .join('');

export const aiTemplate = `${hero({
  id: 'ai',
  headingId: 'ai-heading',
  title: 'From asking for help to confirming a job',
  lead: 'See how a GreenPut assistant would ask about the work, compare verified contractors, and let you approve the booking. This is a planned experience. The prototype runs on mock data and is not yet listed in ChatGPT or Claude.',
  figure: shot('scheduling-week', 'high'),
})}
<section data-density="spacious" aria-labelledby="ai-demo-heading"><header><h2 id="ai-demo-heading">One booking, start to finish</h2><p>Illustrated walkthrough · Demo data</p><p>This example uses one fictional contractor. The price and appointment are illustrative.</p></header>
<ol data-walkthrough>
<li><header><h3>Get the job details</h3><p>The assistant uses the shared questions for the job type. An EV charger installation and a panel upgrade have different requirements. Electricians use the same rules for the same job.</p><p>It reuses valid details from the conversation and checks anything uncertain or out of date.</p></header>
<article variant="plain">
<blockquote>
<p><b>Homeowner</b>Can someone install my Wall Connector in Rivertown this week?</p>
<p><b>Assistant</b>Is it still for your garage? Where should it go, and has an electrician checked the panel?</p>
<p><b>Homeowner</b>Yes, right beside the panel. The electrician confirmed it has capacity.</p>
</blockquote>
<p data-status="confirmed">${check}Job details checked</p>
<p>Rivertown · Garage installation beside the panel · Capacity confirmed</p>
</article></li>
<li><header><h3>Check the match</h3><p>Only after all required answers are in does the assistant search the verified directory. It checks qualifications, service area, configured pricing, availability and scope.</p><p>When the scope is uncertain, a person reviews it before the shop offers a price or time.</p></header>
<article variant="plain">
<h4>${DEMO_WORKSPACE_NAME}</h4>
<dl>
<dt>Qualification</dt><dd>Verified for this installation in Rivertown</dd>
<dt>Quoted price</dt><dd><strong>$1,180</strong>Based on the confirmed scope</dd>
<dt>Available time</dt><dd>Friday, January 8 at 10 a.m. Central</dd>
</dl>
<blockquote><p><b>Homeowner</b>That time works. Show me exactly what I’m approving.</p></blockquote>
</article></li>
<li><header><h3>Approve the terms and sharing</h3><p>The customer reviews the exact appointment and decides what the assistant may send to this shop. If either decision is declined, the assistant stops before sharing or booking.</p><p>Automatic rerouting is off. Another shop needs fresh approval.</p></header>
<article variant="plain">
<h4>${DEMO_WORKSPACE_NAME}</h4>
<dl>
<dt>Appointment</dt><dd>Friday, January 8 at 10 a.m. Central</dd>
<dt>Scope and price</dt><dd>Wall Connector beside the garage panel · $1,180</dd>
<dt>Share with the shop</dt><dd>Name, phone number, service address and job details for quoting and scheduling</dd>
<dt>Invoice and payment</dt><dd>Nothing due at booking. Review and approve the invoice and payment separately after the work.</dd>
</dl>
<blockquote>
<p><b>Sharing approval</b>Yes, share only those details with ${DEMO_WORKSPACE_NAME}.</p>
<p><b>Booking approval</b>Book Friday at 10 a.m. for $1,180.</p>
</blockquote>
</article></li>
<li><header><h3>Keep the confirmation</h3><p>The assistant can book directly once approved. The shop commits to the agreed time, price and scope. Only a qualified, confirmed booking counts as a paid lead. An inquiry, match or quote does not.</p><p>If the conversation stops, use the reference to check status before trying again.</p></header>
<article variant="plain">
<h4 data-status="confirmed">${check}Booking confirmed</h4>
<dl>
<dt>Appointment</dt><dd>Friday, January 8 at 10 a.m. Pacific</dd>
<dt>Agreed price</dt><dd>$1,180 · Garage charger installation</dd>
<dt>Booking reference</dt><dd>DEMO-1042</dd>
<dt>Shared with</dt><dd>${DEMO_WORKSPACE_NAME} only</dd>
<dt>Purpose</dt><dd>Quoting and scheduling this installation</dd>
<dt>Sharing receipt</dt><dd>DEMO-17 · January 5, 9 a.m. Central<br>Name, phone number, service address and job details</dd>
</dl>
<p><b>Request a change</b> Both sides must approve a new time, scope or price. Keep the existing appointment until confirmed.</p>
<p><b>Cancel the booking</b> Give the shop notice so it can release the slot. Check for cancellation confirmation.</p>
<p><b>Revoke sharing</b> Stop future sharing without cancelling the appointment.</p>
</article></li>
</ol>
</section>
<section data-density="spacious" aria-labelledby="ai-tools-heading"><header><h2 id="ai-tools-heading">What the prototype does today</h2><p>The <code>greenput-discovery</code> prototype runs on mock data. It does not run the booking flow shown here. These three tools demonstrate parts of the handoff.</p></header>
<ul>${aiTools}</ul>
<p>For help with a real project today, see the <a href="/guides">homeowner guides</a>.</p>
</section>
${cta(
  'ai-cta-heading',
  'Explore the GreenPut electrician beta',
  [
    'GreenPut is evaluating the beta with residential electricians. Ask us about participating. The assistant directory is not open and cannot search, quote or book your shop today.',
  ],
  '<li><a href="/contact" variant="accent">Contact us</a></li><li><a href="/pricing" variant="secondary">See pricing</a></li>',
)}`;

export const investorsTemplate = `${hero({
  id: 'investors',
  headingId: 'investors-heading',
  title: 'Booked jobs, not bought leads.',
  lead:
    CANONICAL_ONE_SENTENCE +
    ' GreenPut is raising $1M on a standard YC post-money SAFE: cap-only, $8M cap, no discount, no MFN.',
  figure: `<figure>${shot('leads', 'high')}</figure><figure>${shot('scheduling-week', 'lazy')}</figure>`,
})}
<section data-density="spacious" aria-labelledby="investors-opening-heading"><header><h2 id="investors-opening-heading">The wedge: the directory stops at the phone number</h2><p>Tesla’s certified installer program counts 7,000+ installers in 35+ countries, with 1M+ installations behind it — the largest trained installer network in home electrification. When a customer finds a shop through it, the directory hands them a business name, a phone number, and a website, and stops.</p><p>Everything after that click — the quote, the scheduling, the completion, the payment — is unowned. The shop runs it on phone calls and callbacks; the customer waits. That unowned stretch, from first click to payment, is the business GreenPut is. Tesla One handles Tesla product ordering and quoting; GreenPut runs all of the shop’s work, Tesla and non-Tesla, from first click to payment.</p></header><figure>${shot('portal', 'lazy')}</figure></section>
<section data-density="spacious" aria-labelledby="investors-model-heading"><header><h2 id="investors-model-heading">The model</h2><p>Everything a contractor pays GreenPut sits in four rules:</p></header>
<ul>${investorCards}</ul>
<p>There is no homeowner booking deposit. At confirmed booking, the contractor pays the disclosed fee for that qualified lead. No charge applies just for receiving or accepting it. The agreed scope and price are locked; changes require affirmative customer approval. The contractor’s invoice and verified payment are separate from the platform fee. A cancellation does not reverse an already-booked lead fee except when the charge is reversed for fraud or platform fault.</p>
</section>
<section data-density="spacious" aria-labelledby="investors-compounds-heading"><header><h2 id="investors-compounds-heading">Why it compounds</h2></header><ul>${compoundCards}</ul></section>
<section data-density="spacious" aria-labelledby="investors-status-heading"><header><h2 id="investors-status-heading">Where it stands, and what happens next</h2><p>Stated plainly, the way our llms.txt states it: GreenPut is a built product in beta. It is pre-first-user and pre-revenue.</p><p>Shipped in October 2026: a persisted consent record that stands ahead of every customer text — no record, no send; the network pool mechanism, with cross-shop reassignment under the customer’s grant; and schedule-aware delivery that auto-books a delivered job into a shop’s open slots under the shop’s own rules for time windows, service coverage and team enrollment.</p><p>A pilot is being set now with a Tesla-certified electrician in Orange County at $1 per lead — priced to prove the mechanics, not to make money. It is the first shop of the proof cohort. From here the sequence is short: close the round, the founder goes full-time, a cohort of 5–10 electricians goes live and transacting, and the quote-to-paid dataset starts compounding. That cohort’s record is the evidence the next round prices on.</p></header><figure>${shot('customers', 'lazy')}</figure></section>
<section data-density="spacious" aria-labelledby="investors-round-heading"><header><h2 id="investors-round-heading">The round</h2></header><ul><li>${icon('i-card')}<p>GreenPut is raising $1M on a standard YC post-money SAFE. Cap-only: an $8M cap, no discount, no MFN. Those are the whole terms — there is no range and no second set.</p></li><li>${icon('i-clock')}<p>The money buys 18–24 months of runway: the founder goes full-time at close, and a proof cohort of 5–10 electricians goes live and transacting in the first vertical.</p></li><li>${icon('i-doc')}<p>The data room — the product, the plan and the numbers behind this page — is available on request.</p></li></ul></section>
${cta(
  'investors-cta-heading',
  'Ask for the data room',
  [
    'If you invest in marketplaces, vertical software, or the trades, ask for the data room: the product, the plan, and the numbers behind this page. You get access, not a deck tour.',
  ],
  '<li><a href="/contact" variant="accent">Talk to us</a></li>',
)}`;

export const notFoundTemplate = `<section data-sec="s1" data-density="spacious" aria-labelledby="not-found-heading"><header><p aria-hidden="true">404</p><h1 id="not-found-heading">We couldn’t find that page</h1><p>The page you’re looking for may have moved, or never existed. Let’s get you back on track.</p><menu><li><a href="/" variant="accent">Back to home</a></li><li><a href="/contact" variant="ghost">Contact us</a></li></menu></header><figure>${shot('leads', 'high')}</figure></section>`;
