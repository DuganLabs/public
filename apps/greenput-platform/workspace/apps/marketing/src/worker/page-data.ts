import {
  DEFAULT_USAGE_THRESHOLD_CENTS,
  DEFAULT_USAGE_TOPUP_CENTS,
  TWILIO_US_SMS_SEGMENT_MICRO_USD,
} from '@greenput/shared/notifications';

/** Dollars, from the same constants the API charges. $0.0083 stays four places. */
const SMS_SEGMENT_USD = (TWILIO_US_SMS_SEGMENT_MICRO_USD / 1_000_000).toFixed(
  4,
);
const SMS_TOPUP_USD = DEFAULT_USAGE_TOPUP_CENTS / 100;
const SMS_THRESHOLD_USD = DEFAULT_USAGE_THRESHOLD_CENTS / 100;

export interface StatItem {
  label: string;
  value: string;
  growth: string | null;
}

export interface PipelineStage {
  name: string;
  slug: string;
  count: number;
}

export interface PainPoint {
  /** Stroke path drawn on the same 24-unit grid as every other Greenput
   *  icon. It replaced an emoji, which rendered as a tofu box on any
   *  machine without an emoji font and never matched the icon set. */
  iconPath: string;
  title: string;
  description: string;
}

export interface HomeFeature {
  title: string;
  description: string;
  iconPath: string;
  badge?: string;
}

export interface PipelineStep {
  step: string;
  title: string;
  description: string;
}

export interface HomePlan {
  name: string;
  /** Short label like "At cost" or "Per lead". No subscription tiers. */
  priceLabel: string;
  tagline: string;
  featured: boolean;
  cta: string;
  ctaHref: string;
  features: string[];
}

export interface HomeContext {
  stats: StatItem[];
  pipeline: PipelineStage[];
  painPoints: PainPoint[];
  features: HomeFeature[];
  pipelineSteps: PipelineStep[];
  plans: HomePlan[];
}

export const homeContext: HomeContext = {
  stats: [
    { label: 'Leads This Month', value: '24', growth: '18' },
    { label: 'Active Jobs', value: '7', growth: null },
    { label: 'Revenue MTD', value: '$12,400', growth: '23' },
    { label: 'Conversion Rate', value: '68%', growth: null },
  ],
  pipeline: [
    { name: 'New', slug: 'new', count: 8 },
    { name: 'Contacted', slug: 'contacted', count: 5 },
    { name: 'Qualified', slug: 'qualified', count: 6 },
    { name: 'Converted', slug: 'converted', count: 5 },
  ],
  painPoints: [
    {
      iconPath:
        'M9 4h6v3H9zM7 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1M8.5 12.5l1.5 1.5 3-3.5',
      title: 'Leads fall through the cracks',
      description:
        'Phone calls go unreturned. Sticky notes get lost. Potential customers hire the competitor who followed up.',
    },
    {
      iconPath: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M8.5 14l1.5 1.5 3-3',
      title: 'Scheduling is a nightmare',
      description:
        'Double-booking, missed jobs, and last-minute scrambles waste time and damage your reputation.',
    },
    {
      iconPath:
        'M3 6h18v9H3zM12 8.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6M6 19h12',
      title: 'Getting paid takes forever',
      description:
        'Paper invoices, forgotten follow-ups, and slow payment cycles kill cash flow for growing businesses.',
    },
    {
      iconPath: 'M4 20V4M4 20h16M8 16V11M12.5 16V7M17 16v-3',
      title: 'No visibility into your business',
      description:
        'Without real data, you can’t see which services are most profitable or which team members are most effective.',
    },
    {
      iconPath:
        'M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1ZM17 9.5a4 4 0 0 1 0 5',
      title: 'Marketing is hit or miss',
      description:
        'You’re spending money on ads and referrals without knowing what actually brings in good customers.',
    },
    {
      iconPath: 'M4 7h7l2 2h7v10H4zM9 13h6M9 16h4',
      title: 'Customer data is scattered',
      description:
        'Job history, contact info, and notes spread across email, spreadsheets, and your memory.',
    },
  ],
  features: [
    {
      title: 'Lead Management',
      description:
        'Capture leads from your website, referrals, and campaigns. Track every contact from first touch to closed job.',
      iconPath:
        'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
    },
    {
      title: 'Job Scheduling',
      description:
        'Visual calendar with drag-and-drop scheduling. Assign jobs to crew members and prevent double-booking.',
      iconPath:
        'M8 2v4 M16 2v4 M3 10h18 M3 6h18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
    },
    {
      title: 'Invoicing & Payments',
      description:
        'Render an invoice from a job and share the link. Taking a card in the customer’s browser is not shipped yet.',
      iconPath:
        'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8',
    },
    {
      title: 'Customer Portal',
      badge: 'Coming soon',
      description:
        'Give customers a dedicated portal to view job status, approve estimates, and make payments.',
      iconPath:
        'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z',
    },
    {
      title: 'Campaign Tracking',
      description:
        'Run marketing campaigns and track which channels generate the best leads and highest job values.',
      iconPath: 'M22 12h-4l-3 9L9 3l-3 9H2',
    },
    {
      title: 'Business Insights',
      description:
        'Real-time dashboards showing revenue trends, team performance, and pipeline health at a glance.',
      iconPath: 'M3 3v18h18 M18.4 9.4l-4.8 4.8-2.8-2.8-4 4',
    },
  ],
  pipelineSteps: [
    {
      step: '1',
      title: 'Quote',
      description:
        'The quote is the first thing. The homeowner starts a quote, and the engine’s questions happen inside it — which service, where the job is, hardwired or plug-in, a photo of the electrical panel. No price at first; as the answers land, a range firms into one exact quote.',
    },
    {
      step: '2',
      title: 'Book',
      description:
        'At confirmed booking, the contractor pays the disclosed fee for that qualified lead. No charge applies just for receiving or accepting it.',
    },
    {
      step: '3',
      title: 'Arrive',
      description:
        'The contractor files an arrival record at the address, verifies the job’s facts on site against the ticket, and confirms the price before any work begins.',
    },
    {
      step: '4',
      title: 'Work',
      description:
        'The work runs off the ticket. A price change moves as a change request on the ticket, approved by the customer on their own device before the changed work proceeds — never as a surprise on the invoice.',
    },
    {
      step: '5',
      title: 'Close',
      description:
        'The customer confirms completion, the engine-written invoice settles, and the job is tracked to its outcome: quoted → scheduled → completed → paid.',
    },
  ],
  plans: [
    {
      name: 'Prepaid SMS',
      priceLabel: 'At cost',
      tagline:
        'Outbound SMS is paid from a prepaid balance that tops up from the card on file.',
      featured: false,
      cta: 'See full pricing',
      ctaHref: '/pricing',
      features: [
        `Twilio SMS — $${SMS_SEGMENT_USD} per segment, then adjusted to Twilio’s price`,
        `$${SMS_TOPUP_USD} top-up when the balance falls below $${SMS_THRESHOLD_USD}`,
        'Sign-in codes are not charged to the workspace',
        'Cloudflare request volume is not billed',
        'No bundled "infrastructure fee"',
      ],
    },
    {
      name: 'Outcome-tracked lead delivery',
      priceLabel: 'Per qualified booking',
      tagline:
        'Leads priced per vertical and per service — an EV-charger install lead and a drain-cleaning lead are priced differently. Lead delivery pauses when your schedule fills up. Every delivered lead is tracked to its outcome: quoted, scheduled, completed, paid.',
      featured: true,
      cta: 'Talk to us',
      ctaHref: '/contact',
      features: [
        'Priced per vertical and per service',
        'Lead delivery pauses when your schedule is full',
        'One contractor per lead, unless the customer grants a reroute',
        'Every delivered lead’s outcome is recorded: quoted, scheduled, completed, paid. Those records do not recalibrate prices yet',
        'No subscription tier',
        'No commitment',
      ],
    },
  ],
};

/** Local captures with synthetic records. Match their real intrinsic dimensions. */
const screens = {
  today: [
    1280,
    800,
    'Sample Business Portal Today view with the run sheet, jobs needing attention, and recent activity',
  ],
  jobs: [
    1280,
    800,
    'Sample Business Portal job list with technicians, scheduled dates, and job statuses',
  ],
  leads: [
    1280,
    800,
    'Sample Leads list with inquiry details, estimated values, and statuses',
  ],
  'scheduling-week': [
    1280,
    800,
    'Sample Jobs calendar with scheduled service work and unscheduled deals',
  ],
  customers: [
    1280,
    800,
    'Sample customer record with contact details and a history of scheduled, invoiced, and marked paid jobs',
  ],
  invoicing: [
    1600,
    1000,
    'Sample Northline Electric invoice with two line items, a $1,288.00 total, and a print button',
  ],
  'customer-portal': [
    1600,
    1000,
    'Sample invited Customer Portal showing a provider conversation, a scheduled job, an estimate, and an invoice',
  ],
  'signup-confirmation': [
    1600,
    1000,
    'Sample Northline Electric signup confirmation email with a verification code and confirm button',
  ],
  portal: [
    1600,
    1000,
    'Sample Rivertown Electric proposal with line items, tax, total, and acceptance status',
  ],
} as const;

export function shot(id: keyof typeof screens, priority: 'high' | 'lazy') {
  const [width, height, alt] = screens[id];
  const loading =
    priority === 'high' ? 'fetchpriority="high"' : 'loading="lazy"';
  return `<img src="/screens/${id}.webp" alt="${alt}" width="${width}" height="${height}" ${loading} decoding="async">`;
}

export interface FeatureDetail {
  id: keyof typeof screens;
  tag: string;
  title: string;
  description: string;
  /**
   * `<img alt>` for the product screenshot at `/screens/<id>.webp` —
   * captured from the actual app or document renderer with synthetic data.
   */
  screenshotAlt: string;
  bullets: string[];
  badge?: string;
  note?: string;
}

export interface Integration {
  name: string;
  category: string;
  badge?: string;
}

export interface FeaturesContext {
  features: FeatureDetail[];
  integrations: Integration[];
}

export const featuresContext: FeaturesContext = {
  features: [
    {
      id: 'leads',
      tag: 'Lead Management',
      title: 'Follow each inquiry',
      description:
        'See which leads are new, contacted, qualified, or converted.',
      screenshotAlt: screens.leads[2],
      bullets: [
        'Record inquiries and their source',
        'Move each lead through the pipeline',
      ],
    },
    {
      id: 'scheduling-week',
      tag: 'Job Scheduling',
      title: 'See what’s on the schedule',
      description:
        'See each visit and who is assigned. Booking depends on the shop enabling the service and having an open slot.',
      screenshotAlt: screens['scheduling-week'][2],
      bullets: [
        'Review scheduled jobs on the calendar',
        'See open work alongside planned visits',
      ],
    },
    {
      id: 'invoicing',
      tag: 'Invoicing',
      title: 'Give customers an itemized invoice',
      description:
        'Create an invoice from completed work, share its link, or print it as a PDF.',
      screenshotAlt: screens.invoicing[2],
      note: 'An agreed booking price is locked. Changes to work or price need the homeowner’s approval first. Payment options depend on the merchant account and setup.',
      bullets: [
        'Show the contractor, job, line items, and invoice total',
        'Record invoice status on the job',
      ],
    },
    {
      id: 'customers',
      tag: 'Customer Records',
      title: 'Keep the customer’s work together',
      description:
        'Find contact details and see the jobs already on file before following up.',
      screenshotAlt: screens.customers[2],
      bullets: [
        'View job history and recorded statuses',
        'Keep notes and preferred contact details together',
      ],
    },
    {
      id: 'customer-portal',
      tag: 'Customer Portal',
      badge: 'Invite only',
      title: 'Give invited customers a clear record',
      description:
        'See the visits, estimates and invoices your contractor shared with you.',
      screenshotAlt: screens['customer-portal'][2],
      note: 'Sharing your information with another shop requires a separate grant. See how to <a href="/privacy">review, revoke or export information</a>.',
      bullets: [
        'See work and documents shared by the shop',
        'Review the conversation with your provider',
      ],
    },
    {
      id: 'signup-confirmation',
      tag: 'Website Signup Email',
      title: 'Show customers where their signup came from',
      description:
        'This sample email shows how a GreenPut site can present a signup confirmation with the shop’s name.',
      screenshotAlt: screens['signup-confirmation'][2],
      bullets: ['Show the verification code and confirmation link'],
    },
  ],
  // Only vendors the code actually calls. Stripe, Twilio Verify, and Twilio
  // SendGrid are real clients. Nothing talks to Google Maps, QuickBooks,
  // Google Business Profile, Nextdoor, or Zapier — those stay labeled coming soon.
  integrations: [
    { name: 'Stripe', category: 'Checkout & Invoicing' },
    { name: 'Twilio Verify', category: 'Phone Verification' },
    { name: 'Twilio SendGrid', category: 'Transactional Email' },
    { name: 'Cloudflare', category: 'Hosting' },
    { name: 'QuickBooks', category: 'Accounting', badge: 'Coming soon' },
    {
      name: 'Google Business Profile',
      category: 'Reviews',
      badge: 'Coming soon',
    },
    { name: 'Nextdoor', category: 'Marketing', badge: 'Coming soon' },
    { name: 'Zapier', category: 'Automation', badge: 'Coming soon' },
  ],
};

export interface PricingPlan {
  name: string;
  /** Short label like "At cost" or "Per qualified booking". No subscription tiers. */
  priceLabel: string;
  tagline: string;
  featured: boolean;
  cta: string;
  ctaHref: string;
  features: string[];
}

export interface VerticalRate {
  category: string;
  verticals: string[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface PricingContext {
  /**
   * The page’s abstract — what /pricing says in one breath. It is the meta
   * description (index.ts) and is written from the page’s own lead, so the
   * search snippet cannot describe a different product from the page it
   * links to (GP-045). Keep it under ~155 characters.
   */
  description: string;
  plans: PricingPlan[];
  verticalRates: VerticalRate[];
  faqs: FaqItem[];
}

export const pricingContext: PricingContext = {
  description:
    'No subscription tiers. A disclosed fee for qualified leads at confirmed booking, plus eligible messaging passed through at cost.',
  plans: [
    {
      name: 'Eligible messaging',
      priceLabel: 'Provider cost, no markup',
      tagline:
        'For eligible Greenput-managed messaging, a prepaid balance covers the actual provider cost. Your Greenput booking fee is separate.',
      featured: false,
      cta: 'Talk to us',
      ctaHref: '/contact',
      features: [
        'Provider-reported cost reconciled against the amount reserved at send time',
        'No bundled infrastructure fee; eligible usage depends on sender approval and setup',
        'Sign-in codes are not charged to the workspace',
      ],
    },
    {
      name: 'Qualified bookings',
      priceLabel: 'Charged at confirmed booking',
      tagline:
        'Pay when a qualified lead becomes a confirmed booking with your shop, not when a lead arrives or is accepted. Review your rate for each eligible service before enabling paid booking.',
      featured: true,
      cta: 'Talk to us',
      ctaHref: '/contact',
      features: [
        'One fee per lead and receiving shop; same-shop rescheduling does not create another fee',
        'Lead delivery pauses when your schedule is full where schedule-aware booking is enabled',
        'Separate from what the homeowner pays the contractor',
        'No subscription tier or monthly minimum in the beta model',
      ],
    },
  ],
  verticalRates: [],
  faqs: [
    {
      question: 'When is the contractor charged for a lead?',
      answer:
        'At confirmed booking, the contractor pays the disclosed fee for that qualified lead. No charge applies just for receiving or accepting it. The rate varies by service and shop agreement, and is disclosed before paid booking is enabled. This page does not list lead or installation rates.',
    },
    {
      question: 'What happens if a booking is canceled?',
      answer:
        'A normal cancellation, no-show or withdrawal after booking does not reverse the contractor’s lead fee. A booking that never committed was not charged. Proven fraud and platform error are reviewed separately. Homeowners do not pay a booking deposit.',
    },
    {
      question: 'What does at-cost messaging mean?',
      answer:
        'For approved Greenput-managed messaging, Greenput passes through the actual eligible provider charge, without markup, separately from its own fees. Rates vary by message and provider terms. A prepaid balance can reserve usage and reconcile it to the provider’s final charge.',
    },
    {
      question: 'Can I keep an account I already pay for?',
      answer:
        'Where a compatible direct connection is supported and provider terms allow it, the planned option is to keep the account and pay its provider yourself. You keep control of that account and billing, but manage its terms and separate invoice. Greenput-managed billing keeps eligible charges together and can use pooled volume terms where available. Neither model promises savings, a partnership or general availability.',
    },
    {
      question: 'Who pays for the work and for Greenput?',
      answer:
        'The homeowner pays the contractor the agreed job price. The contractor pays Greenput the disclosed booking fee and any eligible managed usage separately. Direct-billed accounts and merchant processing fees stay on the provider’s own terms.',
    },
    {
      question: 'How do I get started?',
      answer:
        'Start at app.greenput.com or contact us to discuss your services, territory and schedule. Creating an account does not turn on paid lead delivery, payment collection or messaging; review availability, rates and required approvals first.',
    },
  ],
};

export interface ContactChannel {
  label: string;
  value: string;
  iconPath: string;
}

/**
 * What the visitor typed, echoed back into the inputs when the server
 * re-renders the page after a rejected no-JavaScript submission (GP-004).
 * The honeypot is deliberately not part of this shape.
 */
export interface ContactFormValues {
  firstName: string;
  lastName: string;
  email: string;
  company: string;
  trade: string;
  message: string;
}

export const EMPTY_CONTACT_FORM: ContactFormValues = {
  firstName: '',
  lastName: '',
  email: '',
  company: '',
  trade: '',
  message: '',
};

export interface ContactContext {
  /** The page was reached by a successful form-encoded POST (GP-004). */
  submitted: boolean;
  /** Fixed server copy for the banner after a rejected POST; null on a GET. */
  formError: string | null;
  /** Name of the input a rejected POST is about, for `aria-invalid`. */
  invalidField: string | null;
  form: ContactFormValues;
  trades: string[];
  contactChannels: ContactChannel[];
}

// submitted/formError/invalidField/form are the GET defaults; POST /contact
// overrides them through renderMarketingPage (see contact.ts).
export const contactContext: ContactContext = {
  submitted: false,
  formError: null,
  invalidField: null,
  form: EMPTY_CONTACT_FORM,
  trades: [
    'Electrician',
    'Plumber',
    'HVAC Technician',
    'Roofer',
    'General Contractor',
    'Painter',
    'Landscaper',
    'Other',
  ],
  contactChannels: [
    {
      label: 'GitHub',
      value: 'github.com/DuganLabs',
      iconPath:
        'M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22',
    },
  ],
};

export interface ValueItem {
  title: string;
  description: string;
}

export interface Principle {
  number: string;
  title: string;
  description: string;
}

export interface AboutContext {
  values: ValueItem[];
  principles: Principle[];
}

export const aboutContext: AboutContext = {
  values: [
    {
      title: 'Trades First',
      description:
        'Every product decision starts with a single question: does this make a trade contractor’s day better? If the answer isn’t yes, we don’t ship it.',
    },
    {
      title: 'Data Transparency',
      description:
        'You own your data. No hidden analytics, no selling your customer data to advertisers. Export everything, anytime, in standard formats.',
    },
    {
      title: 'Radical Simplicity',
      description:
        'Feature creep is the enemy. We’d rather do 10 things extremely well than 50 things adequately. Every screen should be understandable in seconds.',
    },
    {
      title: 'Built to Last',
      description:
        'We’re building for the long term. That means writing clean code, maintaining backwards compatibility, and never introducing artificial lock-in.',
    },
  ],
  principles: [
    {
      number: '01',
      title: 'Schedule-aware by default',
      description:
        'Every feature in Greenput is aware of the contractor’s calendar. Leads route to open slots. No overbooking. No chaos.',
    },
    {
      number: '02',
      title: 'Tradesperson-authored workflows',
      description:
        'The contractor defines their own intake states and status transitions. Greenput provides the structure; the contractor defines the rules.',
    },
    {
      number: '03',
      title: 'First-party data only',
      description:
        'No third-party trackers. No consent banners. No behavioral advertising. The contractor’s data belongs to the contractor.',
    },
    {
      number: '04',
      title: 'Mobile-first, always',
      description:
        'Trade contractors work on job sites. Every feature is designed for a phone screen first, then enhanced for tablets and desktops.',
    },
    {
      number: '05',
      title: 'Zero lock-in',
      description:
        'Export your data in standard CSV and JSON formats at any time. If you leave Greenput, you keep everything you brought in.',
    },
  ],
};

// ─── Technology showcase (/technology) ─────────────────────────────────────
// Every number below was produced by scripts/audit/lighthouse.mjs — the
// harness that’s wired into CI (see .github/workflows/ci.yml’s
// `lighthouse-demo-tenant` job) and re-runs on main after staging deploys
// against the demo tenant’s always-on staging deployment. Nothing here is estimated
// or asserted; it’s a transcription of one dated report. See
// docs/technology-showcase-methodology.md for how these were produced and
// what was deliberately left unmeasured.

export interface LighthouseScores {
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
}

export interface AuditedSite {
  id: string;
  /** Greenput’s own reference site gets its real name; every other row is
   * an anonymised category label — never a named business (see
   * docs/technology-showcase-methodology.md’s anonymisation policy). */
  name: string;
  isGreenput: boolean;
  mobile: LighthouseScores;
  desktop: LighthouseScores;
  lcpMobileMs: number;
  lcpDesktopMs: number;
  pageWeightKb: number;
  requests: number;
}

export interface TechnologyContext {
  measuredOn: string;
  demoUrl: string;
  sites: AuditedSite[];
}

export const technologyContext: TechnologyContext = {
  measuredOn: '2026-09-11',
  demoUrl: 'https://demo.greenput.com',
  sites: [
    {
      id: 'greenput',
      name: 'Greenput demo tenant (this platform)',
      isGreenput: true,
      // Best-Practices and Performance are unmodified. Lighthouse’s
      // "is-crawlable" SEO check was excluded for this one row only,
      // because the demo tenant is deliberately set to noindex (it’s a
      // reference site, not a real business soliciting work — see
      // apps/tenant-site/src/render.ts’s `isDemo` handling) and that
      // audit would otherwise fail for a reason that has nothing to do
      // with markup quality. A real Greenput tenant is never noindexed
      // and this audit runs unmodified for it.
      mobile: {
        performance: 100,
        accessibility: 100,
        bestPractices: 100,
        seo: 100,
      },
      desktop: {
        performance: 100,
        accessibility: 100,
        bestPractices: 100,
        seo: 100,
      },
      lcpMobileMs: 1479,
      lcpDesktopMs: 476,
      pageWeightKb: 65,
      requests: 6,
    },
    {
      id: 'saas-builder',
      name: 'A mainstream SaaS website-builder template',
      isGreenput: false,
      mobile: {
        performance: 69,
        accessibility: 84,
        bestPractices: 96,
        seo: 100,
      },
      desktop: {
        performance: 98,
        accessibility: 84,
        bestPractices: 96,
        seo: 100,
      },
      lcpMobileMs: 3986,
      lcpDesktopMs: 902,
      pageWeightKb: 2221,
      requests: 267,
    },
    {
      id: 'free-template',
      name: 'A free, publicly downloadable HTML template',
      isGreenput: false,
      mobile: {
        performance: 61,
        accessibility: 95,
        bestPractices: 100,
        seo: 92,
      },
      desktop: {
        performance: 95,
        accessibility: 76,
        bestPractices: 100,
        seo: 58,
      },
      lcpMobileMs: 6659,
      lcpDesktopMs: 761,
      pageWeightKb: 696,
      requests: 26,
    },
  ],
};

export interface AiTool {
  /** MCP tool name, exactly as an assistant sees it. */
  name: string;
  /** Plain-English summary for the tools grid. */
  summary: string;
  /** What a call is allowed to do. */
  access: string;
}

export interface AiContext {
  tools: AiTool[];
  /**
   * The walkthrough frames on /ai are illustrative markup in the template,
   * drawn from the homeowner’s side — deliberately not protocol captures.
   * The journey they draw (ask → verified results → sharing grant →
   * receipt) is the designed flow over the prototype’s demo data; the
   * shops, names and prices in them are illustrative, and the page says
   * so. Nothing here carries raw demo payloads anymore.
   */
}

export const aiContext: AiContext = {
  tools: [
    {
      name: 'find_contractors',
      summary:
        'Defined to search verified shops by service and area. The only implementation returns mock shops, and the server is not deployed.',
      access: 'Read-only',
    },
    {
      name: 'start_quote',
      summary:
        'Defined to open a quote session on the shop’s pricing engine. It returns no price until the questions are answered. The only implementation is demo data and cannot quote an actual job.',
      access: 'Read-only',
    },
    {
      name: 'request_booking',
      summary:
        'Defined to hand a booking to one shop, and to refuse without an explicit sharing grant. The prototype does not write into the product database.',
      access: 'Write — grant-gated',
    },
  ],
};

// ─── Investors (/investors) ────────────────────────────────────────────────
// Copy is drawn from the approved fundraise one-pager and llms.txt — the
// same settled facts, stated the same way: a disclosed fee at confirmed qualifying booking,
// no referral fees paid to anyone, and the plainly-stated stage. People
// appear by role only; no names on this page.

export interface InvestorPoint {
  title: string;
  description: string;
}

export interface InvestorsContext {
  /** The model, as cards — one price across three sources of demand. */
  modelPoints: InvestorPoint[];
  /** Why the position compounds — the engines and the outcome dataset. */
  compoundPoints: InvestorPoint[];
}

export const investorsContext: InvestorsContext = {
  modelPoints: [
    {
      title: 'Qualified leads, billed at confirmed booking',
      description:
        'At confirmed booking, the contractor pays the disclosed fee for that qualified lead. No charge applies just for receiving or accepting it. The rate varies by service and shop agreement.',
    },
    {
      title: 'Three sources, one schedule',
      description:
        'The shop’s own website and marketing, the network pool — a job passed to another verified shop only under the customer’s explicit grant — and organic demand earned with content AI assistants cite. Every source feeds the same schedule at the same price.',
    },
    {
      title: 'No referral fees, ever',
      description:
        'Greenput pays nothing for referrals — not to partners, and not to AI assistants that route a customer to a shop. Every source of demand is unpaid distribution: each lead feeds the same schedule at the same price, and no source takes a share of the fee.',
    },
    {
      title: 'Tracked to outcome, infrastructure at cost',
      description:
        'The pilot is designed to track the outcome: quoted → scheduled → completed → paid. For eligible Greenput-managed messaging, the prepaid balance covers actual provider cost. No subscription tiers, no monthly minimum.',
    },
  ],
  compoundPoints: [
    {
      title: 'Pricing engines, defined once',
      description:
        'Pricing is a finite-state engine per service. Its qualification questions — panel photos, charger placement — take the quote from no price to the one exact number the customer books at. Define an engine once and every shop offering that service prices from it.',
    },
    {
      title: 'Outcomes are recorded',
      description:
        'The pilot is designed to connect quotes, bookings and work to independently verified customer payments. The feedback loop does not automatically set new prices.',
    },
    {
      title: 'Each vertical costs less than the last',
      description:
        'Electricians, reached through the Tesla certified installer network, are the proof and calibration phase. The platform does not change across trades, so each added vertical reuses the engine pattern, the playbook and the dataset.',
    },
  ],
};
