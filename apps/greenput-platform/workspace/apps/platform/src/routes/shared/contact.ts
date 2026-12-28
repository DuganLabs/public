import type { Address, ContactInfo } from '@greenput/shared/models';
import { formatPhone } from '@greenput/shared/utils';
import type { DetailField } from './detail.js';

export const CONTACT_LABELS = {
  email: 'Email',
  phone: 'Phone',
  text: 'Text message',
} as const;

/** Preference is separate from available channels and permission to market. */
function preference({ preferredContact, email, phone }: ContactInfo): string {
  if (preferredContact === 'email')
    return email.trim() ? 'Email' : 'Email · no address on file';
  if (preferredContact === 'phone' || preferredContact === 'text') {
    const method = CONTACT_LABELS[preferredContact];
    return phone.trim() ? method : method + ' · no number on file';
  }
  return 'Not recorded';
}

export const contactFields: readonly DetailField<{ contact: ContactInfo }>[] = [
  {
    key: 'email',
    label: 'Email',
    value: ({ contact }) => contact.email.trim() || null,
  },
  {
    key: 'phone',
    label: 'Phone',
    value: ({ contact }) => formatPhone(contact.phone.trim()) || null,
  },
  {
    key: 'preferredContact',
    label: 'Preferred contact',
    value: ({ contact }) => preference(contact),
  },
];

export function addressLine(address?: Address): string | null {
  if (!address) return null;
  const city = [address.city.trim(), address.state.trim()]
    .filter(Boolean)
    .join(', ');
  const locality = [city, address.zip.trim()].filter(Boolean).join(' ');
  return [address.street.trim(), locality].filter(Boolean).join('\n') || null;
}
