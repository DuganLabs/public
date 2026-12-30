import { SUPPORT_EMAIL } from '../../../apps/greenput-platform/workspace/apps/marketing/src/worker/geo/entity.ts';

// A fixed public contact, separate from the signed-in marketing app's form.
// Never publish draft sections from a tenant-authored /contact route here.
export function greenputContact(manifest) {
  return {
    ...manifest, header: { links: [] }, footer: {},
    pages: [{
      path: '/contact', template: 'LegalProsePage',
      meta: { title: 'Contact GreenPut', description: 'Get help with GreenPut, the waitlist or a HiPowerInc request confirmation.' },
      sections: [
        { id: 'contact-intro', type: 'legal-document', props: {
          title: 'Contact GreenPut',
          intro: 'GreenPut helps trade contractors manage service requests, scheduling and payments.',
        } },
        { id: 'contact-email', type: 'contact-card', props: {
          heading: 'Email support', email: SUPPORT_EMAIL,
          description: 'For questions about the waitlist, privacy or a HiPowerInc confirmation text, email the GreenPut team.',
        } },
      ],
    }],
  };
}

// Only the reviewed, public notices for these two first-party hosts describe
// the request channel. Joining either waitlist never opts anyone into SMS.
export function requestNotice(siteId, key) {
  if (!['greenput', 'hipowerinc'].includes(siteId)) return [];
  const role = siteId === 'hipowerinc'
    ? 'HiPowerInc uses GreenPut to handle service requests.'
    : 'GreenPut processes service requests for HiPowerInc.';
  if (key === 'privacy') return [{
    heading: 'Service requests and text messages',
    paragraphs: [
      role + ' For a service request, GreenPut records your name, email, phone number, ZIP code, requested service and consent choices. We use these details to route the request and respond to you.',
      'If you choose Yes to texts, GreenPut may send your mobile number and the confirmation message to Twilio for delivery. We keep a record of your choice and any opt-out to honor your preferences.',
      'We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.',
    ],
  }];
  if (key === 'terms') return [{
    heading: 'SMS Terms',
    paragraphs: [
      role + ' Choose Yes on the request form to receive up to one confirmation text per request. The text confirms receipt only. It does not book an appointment.',
      'Text messages are optional. You can choose No and still request service. Joining the email waitlist does not sign you up for texts. We send no promotions through this program.',
      'Message and data rates may apply. Reply STOP to opt out or HELP for help.',
    ],
  }];
  return [];
}
