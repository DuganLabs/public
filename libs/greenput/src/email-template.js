// T22 (greenput F20): branded HTML + plain-text email templates for every GreenPut flow mail.
// Sender name, mark and accent colors come from the sending site's brand block (content.json brand, resolved through the
// BaseNative brand system so every color is contrast-checked). Single column, max-width 600px, real text >= 16px, a
// bulletproof confirm button with the raw URL below it, and a CAN-SPAM footer (sender identity, postal address, visible
// unsubscribe link). The postal address comes only from config/env (Doppler MAIL_POSTAL_ADDRESS); it is never hardcoded,
// and a message cannot be built without a usable one (fail closed).
import { deriveTheme, isHex, contrast } from '@duganlabs/basenative/brand';
import { marks } from '@duganlabs/basenative/marks/index';
import { listUnsubscribeHeaders } from './unsubscribe.js';

export const POSTAL_ADDRESS_VAR = 'MAIL_POSTAL_ADDRESS';
export const EMAIL_MAX_WIDTH = 600;
export const LIGHT = Object.freeze({ page: '#f4f4f2', card: '#ffffff', text: '#1a1a1a', muted: '#4a4a4a', rule: '#e2e2e0' });
export const DARK = Object.freeze({ page: '#0b0c0e', card: '#131418', text: '#f2f2f2', muted: '#c4c4c4', rule: '#2a2b30' });

const CTRL = /[\u0000-\u001f\u007f]/;
const POSTAL_MAX = 200;
const GROUP = 'fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"';

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** The usable postal address, or null when missing, blank, too long, control characters, or a PLACEHOLDER value. */
export function usablePostalAddress(value) {
  if (typeof value !== 'string') return null;
  const postal = value.replace(/\s+/g, ' ').trim();
  if (!postal || postal.length > POSTAL_MAX || CTRL.test(postal) || postal.startsWith('PLACEHOLDER')) return null;
  return postal;
}

/** Contrast-safe email colors for one site brand: link text and button text >= 4.5:1 on their backgrounds, light and dark. */
export function emailBrand(content) {
  const name = oneLine(content?.name || content?.domain);
  if (!name) throw new Error('emailBrand: site name required');
  const primary = content?.brand?.primary;
  if (!isHex(primary)) throw new Error('emailBrand: brand.primary (#rrggbb) required');
  const t = deriveTheme(primary, content?.brand?.secondary);
  const mark = content?.brand?.mark && marks[content.brand.mark] ? content.brand.mark : null;
  return Object.freeze({
    name,
    mark,
    accent: t.accent,
    light: Object.freeze({ link: t.accentStrong, button: t.accentFill, buttonText: t.accentInk, markColor: t.accentStrong }),
    dark: Object.freeze({ link: t.accentDark, button: t.accentDark, buttonText: t.accentInkDark, markColor: t.accentDark }),
  });
}

/** RFC 5322 display name for the From header: quoted when needed, control characters and quotes removed. */
export function fromDisplayName(name) {
  const clean = oneLine(String(name ?? '').replace(/[\u0000-\u001f\u007f"<>\\]/g, ' ')).slice(0, 60) || 'GreenPut';
  return /[^A-Za-z0-9 !#$%&'*+\-\/=?^_\x60{|}~]/.test(clean) || /^\.|\.$|\.\./.test(clean) ? '"' + clean + '"' : clean;
}

const httpsUrl = (v) => typeof v === 'string' && v.startsWith('https://') && !/[\s<>"\u0000-\u001f\u007f]/.test(v);

function markHtml(brand) {
  if (!brand.mark) return '';
  const body = marks[brand.mark].body;
  return '<svg class="mk" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="28" height="28" aria-hidden="true" focusable="false" style="vertical-align:middle;margin-right:8px;color:' + brand.light.markColor + '"><g ' + GROUP + '>' + body + '</g></svg>';
}

function button(href, label, brand) {
  const bg = brand.light.button, fg = brand.light.buttonText;
  return '<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="' + esc(href) + '" style="height:48px;v-text-anchor:middle;width:240px;" arcsize="12%" stroke="f" fillcolor="' + bg + '"><w:anchorlock/><center style="color:' + fg + ';font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">' + esc(label) + '</center></v:roundrect><![endif]-->' +
    '<!--[if !mso]><!--><table role="presentation" class="btn" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;"><tr><td align="center" bgcolor="' + bg + '" style="border-radius:6px;background:' + bg + ';mso-padding-alt:14px 28px;"><a class="btn-a" href="' + esc(href) + '" target="_blank" style="display:inline-block;padding:14px 28px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;font-size:16px;line-height:20px;font-weight:700;color:' + fg + ';text-decoration:none;border-radius:6px;border:1px solid ' + bg + ';">' + esc(label) + '</a></td></tr></table><!--<![endif]-->';
}

function styles(brand) {
  return '<style>' +
    'body{margin:0;padding:0;}' +
    '@media only screen and (max-width:620px){.wrap{width:100%!important;}}' +
    '@media (prefers-color-scheme: dark){' +
    '.bg{background:' + DARK.page + '!important;}' +
    '.card{background:' + DARK.card + '!important;}' +
    '.tx{color:' + DARK.text + '!important;}' +
    '.mu{color:' + DARK.muted + '!important;}' +
    '.ln,.ln a{color:' + (brand?.dark.link ?? DARK.text) + '!important;}' +
    (brand
      ? '.mk{color:' + brand.dark.markColor + '!important;}' +
        '.btn td{background:' + brand.dark.button + '!important;}' +
        '.btn-a{color:' + brand.dark.buttonText + '!important;background:' + brand.dark.button + '!important;border-color:' + brand.dark.button + '!important;}'
      : '') +
    '.rl{border-color:' + DARK.rule + '!important;}' +
    '}' +
    '</style>';
}

const greenPutWordmark = 'GreenPut';
const greenPutDomain = 'greenput.com';
const emailFont = 'Arial,sans-serif';

function greenPutParagraph(text, className = 'tx') {
  const color = className === 'mu' ? LIGHT.muted : LIGHT.text;
  return '<p class="' + className + '" style="margin:0 0 16px;color:' + color + ';font-size:16px;line-height:24px;">' + esc(text) + '</p>';
}

function greenPutEmailHtml({ subject, body, footer = '' }) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>' + esc(subject) + '</title>' + styles() + '</head>' +
    '<body class="bg" style="margin:0;background:' + LIGHT.page + ';"><table role="presentation" class="bg" width="100%" cellspacing="0" cellpadding="0" style="background:' + LIGHT.page + ';"><tr><td align="center" style="padding:24px 8px;">' +
    '<table role="presentation" class="wrap card" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:' + EMAIL_MAX_WIDTH + 'px;background:' + LIGHT.card + ';border-radius:8px;"><tr><td style="padding:24px;font-family:' + emailFont + ';">' +
    '<p class="tx" style="margin:0 0 24px;font-size:20px;line-height:28px;font-weight:700;color:' + LIGHT.text + ';">' + greenPutWordmark + '</p>' +
    body + '<div class="rl" style="border-top:1px solid ' + LIGHT.rule + ';padding-top:16px;">' +
    greenPutParagraph(greenPutWordmark + ' · ' + greenPutDomain, 'mu') + footer + '</div></td></tr></table></td></tr></table></body></html>';
}

function greenPutUnsubscribeFooter(postalAddress, unsubscribeUrl) {
  return greenPutParagraph(postalAddress, 'mu') +
    '<p class="mu" style="margin:0;color:' + LIGHT.muted + ';font-size:16px;line-height:24px;"><a class="ln" style="color:' + LIGHT.text + ';text-decoration:underline;" href="' + esc(unsubscribeUrl) + '">Unsubscribe</a></p>';
}

export function ownerVerificationMessage(code) {
  if (!/^[a-f0-9]{12}$/.test(code)) throw new Error('Invalid owner code');
  const subject = 'Verify your GreenPut owner email';
  const lines = [
    'You asked to verify your email in GreenPut. Enter this code in Settings → Sites at app.greenput.com.',
    code,
    'The code expires in 15 minutes. Do not share it. If you did not request it, ignore this email.',
  ];
  return { subject, text: lines.join('\n\n'), html: greenPutEmailHtml({
    subject, body: lines.map(line => greenPutParagraph(line)).join(''),
  }) };
}

export function greenPutWelcomeEmail({ postalAddress, unsubscribeUrl }) {
  const postal = usablePostalAddress(postalAddress);
  if (!postal) throw new Error('email: postal-address-missing');
  if (!httpsUrl(unsubscribeUrl)) throw new Error('email: unsubscribe url must be https');
  const subject = 'Welcome to the GreenPut waitlist';
  const paragraphs = [
    'Your email is confirmed. Welcome to the GreenPut waitlist.',
    'GreenPut gives trade contractors one place to manage customer requests, visits, estimates, invoices, and messages.',
    'We’ll email you when we have launch news or an invitation for you. Early access is by invitation. This signup does not create an account.',
  ];
  const html = greenPutEmailHtml({
    subject,
    body: paragraphs.map(text => greenPutParagraph(text)).join(''),
    footer: greenPutUnsubscribeFooter(postal, unsubscribeUrl),
  });
  const text = [...paragraphs, greenPutWordmark + ' · ' + greenPutDomain, postal, 'Unsubscribe: ' + unsubscribeUrl].join('\n\n');
  return { subject, text, html, headers: listUnsubscribeHeaders(unsubscribeUrl) };
}

export function greenPutVerificationMessage({ subject, code, ttlMinutes, link, postalAddress, unsubscribeUrl }) {
  const intro = 'Thanks for joining the GreenPut waitlist. Here’s your verification code:';
  const expires = 'Enter the code on greenput.com. It expires in ' + ttlMinutes + ' minutes.';
  const unexpected = "If this wasn't you, ignore this email.";
  const fallback = httpsUrl(link) ? link : null;
  const body = greenPutParagraph(intro) +
    '<p class="tx" style="margin:0 0 16px;font-size:32px;line-height:40px;font-weight:700;letter-spacing:6px;font-family:Consolas,Menlo,monospace;color:' + LIGHT.text + ';">' + esc(code) + '</p>' +
    greenPutParagraph(expires) +
    (fallback ? '<p class="tx" style="margin:0 0 16px;font-size:16px;line-height:24px;">Or <a class="ln" style="color:' + LIGHT.text + ';text-decoration:underline;" href="' + esc(fallback) + '">Confirm email</a>.</p>' : '') +
    greenPutParagraph(unexpected, 'mu');
  const footer = postalAddress ? greenPutUnsubscribeFooter(postalAddress, unsubscribeUrl) : '';
  const text = [intro, String(code), expires, ...(fallback ? ['Or open this link: ' + fallback] : []), unexpected,
    greenPutWordmark + ' · ' + greenPutDomain,
    ...(postalAddress ? [postalAddress, 'Unsubscribe: ' + unsubscribeUrl] : [])].join('\n\n');
  const html = greenPutEmailHtml({ subject, body, footer });
  return { subject, text, html, ...(unsubscribeUrl ? { headers: listUnsubscribeHeaders(unsubscribeUrl) } : {}) };
}

/**
 * Build a branded message: { fromName, subject, text, html, headers }.
 * paragraphs: array of strings. code: optional 6-digit code shown large. action: optional { url, label } -> bulletproof button + raw URL.
 * unsubscribeUrl: https URL, required (visible footer link + RFC 8058 headers). postalAddress: required, from config/env only.
 */
export function buildBrandedEmail({ content, subject, preheader, paragraphs = [], code, after = [], action, unsubscribeUrl, postalAddress }) {
  const postal = usablePostalAddress(postalAddress);
  if (!postal) throw new Error('email: postal-address-missing');
  if (!httpsUrl(unsubscribeUrl)) throw new Error('email: unsubscribe url must be https');
  const brand = emailBrand(content);
  const tail = oneLine(subject);
  if (!tail) throw new Error('email: subject required');
  if (code !== undefined && !/^\d{6}$/.test(String(code))) throw new Error('email: code must be exactly 6 digits');
  if (action && !httpsUrl(action.url)) throw new Error('email: action url must be https');
  const fullSubject = brand.name + ': ' + tail;
  if (CTRL.test(fullSubject)) throw new Error('email: invalid subject');
  const paras = paragraphs.map(oneLine).filter(Boolean);
  const label = action ? oneLine(action.label || 'Confirm my email') : '';

  const textLines = [brand.name, ''];
  for (const p of paras) textLines.push(p, '');
  if (code !== undefined) textLines.push(String(code), '');
  for (const p of after.map(oneLine).filter(Boolean)) textLines.push(p, '');
  if (action) textLines.push(label, 'Or open this link: ' + action.url, '');
  textLines.push('--', brand.name, postal, 'Unsubscribe: ' + unsubscribeUrl);
  const text = textLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';

  const P = (s, cls = 'tx') => '<p class="' + cls + '" style="margin:0 0 16px;font-size:16px;line-height:24px;color:' + (cls === 'mu' ? LIGHT.muted : LIGHT.text) + ';">' + s + '</p>';
  const link = (href, labelText) => '<a class="ln" href="' + esc(href) + '" style="color:' + brand.light.link + ';text-decoration:underline;word-break:break-all;">' + esc(labelText) + '</a>';
  const rows = [];
  rows.push('<tr><td class="tx" style="padding:24px 24px 8px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;font-size:20px;line-height:28px;font-weight:700;color:' + LIGHT.text + ';">' + markHtml(brand) + '<span style="vertical-align:middle;">' + esc(brand.name) + '</span></td></tr>');
  let bodyHtml = paras.map((p) => P(esc(p))).join('');
  if (code !== undefined) bodyHtml += '<p class="tx" style="margin:0 0 16px;font-size:32px;line-height:40px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,Menlo,Consolas,monospace;color:' + LIGHT.text + ';">' + esc(code) + '</p>';
  bodyHtml += after.map(oneLine).filter(Boolean).map((p) => P(esc(p))).join('');
  if (action) {
    bodyHtml += '<div style="margin:8px 0 16px;">' + button(action.url, label, brand) + '</div>';
    bodyHtml += P('Or open this link:<br>' + link(action.url, action.url), 'mu ln');
  }
  rows.push('<tr><td style="padding:8px 24px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">' + bodyHtml + '</td></tr>');
  rows.push('<tr><td class="rl" style="padding:16px 24px 24px;border-top:1px solid ' + LIGHT.rule + ';font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">' +
    '<p class="mu" style="margin:0 0 4px;font-size:16px;line-height:24px;color:' + LIGHT.muted + ';">' + esc(brand.name) + '</p>' +
    '<p class="mu" style="margin:0 0 4px;font-size:16px;line-height:24px;color:' + LIGHT.muted + ';">' + esc(postal) + '</p>' +
    '<p class="mu ln" style="margin:0;font-size:16px;line-height:24px;color:' + LIGHT.muted + ';"><a class="ln" href="' + esc(unsubscribeUrl) + '" style="color:' + brand.light.link + ';text-decoration:underline;">Unsubscribe:</a> ' + '<span style="word-break:break-all;">' + esc(unsubscribeUrl) + '</span></p>' +
    '</td></tr>');

  const html = '<!doctype html><html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>' + esc(fullSubject) + '</title>' + styles(brand) + '</head>' +
    '<body class="bg" style="margin:0;padding:0;background:' + LIGHT.page + ';">' +
    (preheader ? '<div style="display:none;max-height:0;overflow:hidden;">' + esc(oneLine(preheader)) + '</div>' : '') +
    '<table role="presentation" class="bg" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:' + LIGHT.page + ';"><tr><td align="center" style="padding:24px 8px;">' +
    '<table role="presentation" class="wrap card" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:' + EMAIL_MAX_WIDTH + 'px;background:' + LIGHT.card + ';border-radius:8px;">' +
    rows.join('') +
    '</table></td></tr></table></body></html>';

  return { fromName: brand.name, subject: fullSubject, text, html, headers: listUnsubscribeHeaders(unsubscribeUrl) };
}

/**
 * The signup verification email (6-digit code plus fallback confirm link), branded for the sending site.
 * Same copy as the plain code email (Warren, Dec 14): no consent or marketing lines. Throws when the postal address is unusable.
 */
export function brandedVerificationEmail({ content, code, ttlMinutes, link, unsubscribeUrl, postalAddress }) {
  if (!/^\d{6}$/.test(String(code))) throw new Error('brandedVerificationEmail: code must be exactly 6 digits');
  const name = oneLine(content?.name || content?.domain);
  const domain = oneLine(content?.domain);
  const mins = Number(ttlMinutes);
  const fallback = httpsUrl(link) ? link : null;
  if (domain === greenPutDomain) {
    const postal = usablePostalAddress(postalAddress);
    if (!postal) throw new Error('email: postal-address-missing');
    if (!httpsUrl(unsubscribeUrl)) throw new Error('email: unsubscribe url must be https');
    return { fromName: name, ...greenPutVerificationMessage({
      subject: name + ': Confirm your email', code, ttlMinutes: mins, link: fallback, postalAddress: postal, unsubscribeUrl,
    }) };
  }
  return buildBrandedEmail({
    content,
    subject: 'Confirm your email',
    preheader: 'Your ' + name + ' verification code',
    paragraphs: ['Your ' + name + ' verification code is:'],
    code: String(code),
    after: ['Enter it on ' + domain + '. It expires in ' + mins + ' minutes.', "If this wasn't you, ignore this email."],
    ...(fallback ? { action: { url: fallback, label: 'Confirm my email' } } : {}),
    unsubscribeUrl,
    postalAddress,
  });
}

/**
 * Pick the verification email for one send. With a usable postal address (Doppler MAIL_POSTAL_ADDRESS) it is the branded
 * template with the CAN-SPAM footer. Without one, the plain code email is kept so live verification mail keeps flowing on
 * Workers that do not receive MAIL_POSTAL_ADDRESS yet; branded: false tells the caller which was used.
 */
export function verificationEmail({ content, code, ttlMinutes, link, unsubscribeUrl, postalAddress }) {
  if (usablePostalAddress(postalAddress)) {
    return { ...brandedVerificationEmail({ content, code, ttlMinutes, link, unsubscribeUrl, postalAddress }), branded: true };
  }
  return { branded: false };
}
