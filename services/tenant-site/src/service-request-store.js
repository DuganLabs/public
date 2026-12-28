const fields = ['name', 'email', 'job_details'];
export const consentFields = JSON.stringify(fields);
export const consentText = 'I confirm these answers and authorize HiPowerInc to use my first name, verified email and service answers to quote and schedule this work and contact me by email about this request. No marketing or referrals.';

// A short comparison label only. Never accept it as a key or capability.
export async function requestReference(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)) return 'Request reference unavailable';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('service-request-reference:' + id));
  const label = Array.from(new Uint8Array(bytes, 0, 6), n => n.toString(16).padStart(2, '0')).join('');
  return 'Request reference · ' + label.toUpperCase().match(/.{4}/g).join('-');
}
