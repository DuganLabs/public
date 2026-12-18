// greenput T12 (brief F10): backend pre-contact compliance gate for outbound marketing calls/texts.
// One gate every marketing call/text passes before it goes out:
//   1. consent & revocation: T10 PEWC gate (marketingOutboundGate) for a lead, T9 checkConsentState for a bare number.
//      A revocation / unsubscribe / suppression / internal DNC hit ALWAYS blocks, even if PEWC or EBR existed.
//   2. recipient local quiet hours: federal TCPA 8am-9pm [08:00, 21:00), stricter state mini-TCPA windows when known.
//   3. National DNC scrub through a pluggable provider, with a fail-closed 31-day staleness guard (alerts the owner).
//      A listed number is blocked unless a valid PEWC or a valid EBR (inquiry <= 90 days, transaction <= 18 months,
//      not revoked) applies; the deciding record is logged.
//   4. Every evaluation writes a structured allow/deny decision (no raw PII) to precontact_decisions (migration 0017)
//      and/or a pluggable audit sink, ready for F11.
// Zero live vendor spend: no SAN subscription is wired. Without configured scrub data the gate fails closed.
// Fails closed on any unexpected error. Nothing here changes public forms, routeLead or the v2 consent wording.
import { iso, sha256 } from './ledger.js';
import { checkConsentState, subjectIdFor } from './consent-ledger.js';
import { marketingOutboundGate, PEWC_CHANNELS } from './pewc.js';
import { checkInternalDnc } from './opt-out.js';
import { recordGateDecisionAudit } from './audit-log.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DNC_MAX_AGE_MS = 31 * DAY_MS;
export const EBR_INQUIRY_MAX_MS = 90 * DAY_MS;
export const EBR_TRANSACTION_MONTHS = 18;
export const FEDERAL_WINDOW = Object.freeze({ start: '08:00', end: '21:00' });

// State mini-TCPA calling windows that are stricter than the federal 8am-9pm. PENDING LAWYER REVIEW (brief F10
// lawyer_review: yes): values are a starting table, not legal advice. end is exclusive.
export const STATE_RULES_PENDING_LAWYER_REVIEW = true;
export const STATE_QUIET_HOURS = Object.freeze({
  FL: Object.freeze({ start: '08:00', end: '20:00' }),
  OK: Object.freeze({ start: '08:00', end: '20:00' }),
  WA: Object.freeze({ start: '08:00', end: '20:00' }),
  AL: Object.freeze({ start: '08:00', end: '20:00' }),
  LA: Object.freeze({ start: '08:00', end: '20:00' }),
  MS: Object.freeze({ start: '08:00', end: '20:00' }),
  MD: Object.freeze({ start: '08:00', end: '20:00' }),
});

const CHANNEL_SET = new Set(PEWC_CHANNELS);
const SELLER_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const STATE_RE = /^[A-Za-z]{2}$/;
const TZ_RE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+){0,2}$/;
const REVOCATION_REASONS = new Set(['revoke', 'unsubscribe', 'suppression', 'complaint', 'erasure', 'expire']);

const PRIVATE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS });

// ---------------------------------------------------------------- time zones

const ET = 'America/New_York';
const CT = 'America/Chicago';
const MT = 'America/Denver';
const AZ = 'America/Phoenix';
const PT = 'America/Los_Angeles';
const AKT = 'America/Anchorage';
const HT = 'Pacific/Honolulu';
const AT = 'America/Puerto_Rico';

// NANP area code -> [primary IANA zone, state/territory]. Area codes that straddle zones use the zone of most of
// their population; an explicit recipient time zone or state always takes precedence when given.
const AREA_CODES = {
  // Eastern
  ...codes(ET, 'CT', '203 475 860 959'), ...codes(ET, 'DE', '302'), ...codes(ET, 'DC', '202 771'),
  ...codes(ET, 'FL', '239 305 321 352 386 407 561 656 689 727 754 772 786 813 863 904 941'),
  ...codes(ET, 'GA', '229 404 470 478 678 706 762 770 912 943'),
  ...codes(ET, 'IN', '317 463 765 812 930'), ...codes(ET, 'KY', '502 606 859'), ...codes(ET, 'ME', '207'),
  ...codes(ET, 'MD', '227 240 301 410 443 667'), ...codes(ET, 'MA', '339 351 413 508 617 774 781 857 978'),
  ...codes(ET, 'MI', '231 248 269 313 517 586 616 734 810 906 947 989'), ...codes(ET, 'NH', '603'),
  ...codes(ET, 'NJ', '201 551 609 640 732 848 856 862 908 973'),
  ...codes(ET, 'NY', '212 315 329 332 347 363 516 518 585 607 631 646 680 716 718 838 845 914 917 929 934'),
  ...codes(ET, 'NC', '252 336 704 743 828 910 919 980 984'),
  ...codes(ET, 'OH', '216 220 234 326 330 380 419 440 513 567 614 740 937'),
  ...codes(ET, 'PA', '215 223 267 272 412 445 484 570 582 610 717 724 814 835 878'), ...codes(ET, 'RI', '401'),
  ...codes(ET, 'SC', '803 821 839 843 854 864'), ...codes(ET, 'TN', '423 865'), ...codes(ET, 'VT', '802'),
  ...codes(ET, 'VA', '276 434 540 571 686 703 757 804 826 948'), ...codes(ET, 'WV', '304 681'),
  // Central
  ...codes(CT, 'AL', '205 251 256 334 659 938'), ...codes(CT, 'AR', '479 501 870'),
  ...codes(CT, 'FL', '448 850'),
  ...codes(CT, 'IL', '217 224 309 312 331 447 464 618 630 708 730 773 779 815 847 872'),
  ...codes(CT, 'IN', '219 574'), ...codes(CT, 'IA', '319 515 563 641 712'),
  ...codes(CT, 'KS', '316 620 785 913'), ...codes(CT, 'KY', '270 364'),
  ...codes(CT, 'LA', '225 318 337 504 985'), ...codes(CT, 'MN', '218 320 507 612 651 763 952'),
  ...codes(CT, 'MS', '228 601 662 769'), ...codes(CT, 'MO', '314 417 557 573 636 660 816 975'),
  ...codes(CT, 'NE', '402 531'), ...codes(CT, 'ND', '701'), ...codes(CT, 'OK', '405 539 572 580 918'),
  ...codes(CT, 'SD', '605'), ...codes(CT, 'TN', '615 629 731 901 931'),
  ...codes(CT, 'TX', '210 214 254 281 325 346 361 409 430 432 469 512 621 682 713 726 737 806 817 830 832 903 936 940 945 956 972 979'),
  ...codes(CT, 'WI', '262 274 414 534 608 715 920'),
  // Mountain (DST) and Arizona (no DST)
  ...codes(MT, 'CO', '303 719 720 970 983'), ...codes(MT, 'ID', '208 986'), ...codes(MT, 'MT', '406'),
  ...codes(MT, 'NE', '308'), ...codes(MT, 'NM', '505 575'), ...codes(MT, 'TX', '915'),
  ...codes(MT, 'UT', '385 435 801'), ...codes(MT, 'WY', '307'),
  ...codes(AZ, 'AZ', '480 520 602 623 928'),
  // Pacific
  ...codes(PT, 'CA', '209 213 279 310 323 341 350 369 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 738 747 760 805 818 820 831 840 858 909 916 925 949 951'),
  ...codes(PT, 'NV', '702 725 775'), ...codes(PT, 'OR', '458 503 541 971'),
  ...codes(PT, 'WA', '206 253 360 425 509 564'),
  // Alaska, Hawaii, Atlantic (Puerto Rico, USVI: no DST)
  ...codes(AKT, 'AK', '907'), ...codes(HT, 'HI', '808'), ...codes(AT, 'PR', '787 939'), ...codes(AT, 'VI', '340'),
};

function codes(tz, state, list) {
  const out = {};
  for (const c of list.split(/\s+/).filter(Boolean)) out[c] = [tz, state];
  return out;
}

export const AREA_CODE_COUNT = Object.keys(AREA_CODES).length;
export const areaCodeInfo = (ac) => (Object.hasOwn(AREA_CODES, ac) ? { timezone: AREA_CODES[ac][0], state: AREA_CODES[ac][1] } : null);

// State -> IANA zone for single-zone states/territories. Multi-zone states are resolved with the area code.
const STATE_TZ = {
  CT: ET, DE: ET, DC: ET, GA: ET, ME: ET, MD: ET, MA: ET, NH: ET, NJ: ET, NY: ET, NC: ET, OH: ET, PA: ET, RI: ET,
  SC: ET, VT: ET, VA: ET, WV: ET,
  AL: CT, AR: CT, IL: CT, IA: CT, LA: CT, MN: CT, MS: CT, MO: CT, OK: CT, WI: CT,
  CO: MT, MT: MT, NM: MT, UT: MT, WY: MT, AZ: AZ,
  CA: PT, NV: PT, WA: PT,
  AK: AKT, HI: HT, PR: AT, VI: AT,
};
const MULTI_ZONE_STATES = new Set(['FL', 'TX', 'KY', 'TN', 'IN', 'MI', 'KS', 'NE', 'ND', 'SD', 'ID', 'OR']);

// ZIP3 -> state, used only when the caller gives a ZIP but no state ("recipient state/address").
const ZIP3 = [
  [5, 5, 'NY'], [6, 9, 'PR'], [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 54, 'VT'],
  [55, 55, 'MA'], [56, 59, 'VT'], [60, 69, 'CT'], [70, 89, 'NJ'], [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'],
  [200, 200, 'DC'], [201, 201, 'VA'], [202, 205, 'DC'], [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'],
  [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [320, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'],
  [386, 397, 'MS'], [398, 399, 'GA'], [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'], [480, 499, 'MI'],
  [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [570, 577, 'SD'], [580, 588, 'ND'], [590, 599, 'MT'],
  [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'], [716, 729, 'AR'],
  [730, 749, 'OK'], [750, 799, 'TX'], [800, 816, 'CO'], [820, 831, 'WY'], [832, 838, 'ID'], [840, 847, 'UT'],
  [850, 865, 'AZ'], [870, 884, 'NM'], [885, 885, 'TX'], [889, 898, 'NV'], [900, 961, 'CA'], [967, 968, 'HI'],
  [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK'],
];

export function stateFromZip(zip) {
  const m = /^(\d{5})(?:-?\d{4})?$/.exec(String(zip ?? '').trim());
  if (!m) return null;
  const z = Number(m[1].slice(0, 3));
  if (z === 733) return 'TX';
  if (z === 885) return 'TX';
  for (const [lo, hi, st] of ZIP3) if (z >= lo && z <= hi) return st;
  return null;
}

/** Normalize a US phone to E.164 (+1XXXXXXXXXX); returns null when it is not a valid NANP number. */
export function normalizeUsPhone(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  let d = String(v).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
  return '+1' + d;
}

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !TZ_RE.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve the recipient's time zone and state.
 * Time zone: explicit IANA -> single-zone recipient state (or state from ZIP) -> NANP area code. Fails (null) otherwise.
 * State (for the state rule): explicit state -> ZIP -> area code.
 */
export function resolveRecipientLocation({ timezone, state, zip, phone } = {}) {
  const e164 = normalizeUsPhone(phone);
  const ac = e164 ? e164.slice(2, 5) : null;
  const acInfo = ac ? areaCodeInfo(ac) : null;

  let st = null;
  let stateSource = null;
  if (typeof state === 'string' && STATE_RE.test(state.trim())) { st = state.trim().toUpperCase(); stateSource = 'state'; }
  else if (zip != null && zip !== '') { const z = stateFromZip(zip); if (z) { st = z; stateSource = 'zip'; } }
  if (!st && acInfo) { st = acInfo.state; stateSource = 'area_code'; }

  let tz = null;
  let tzSource = null;
  if (timezone != null && timezone !== '') {
    if (!isValidTimeZone(timezone)) return { timezone: null, timezoneSource: 'invalid', state: st, stateSource, areaCode: ac };
    tz = timezone; tzSource = 'explicit';
  } else {
    const stForTz = stateSource === 'state' || stateSource === 'zip' ? st : null;
    if (stForTz && STATE_TZ[stForTz]) { tz = STATE_TZ[stForTz]; tzSource = stateSource; }
    else if (stForTz && MULTI_ZONE_STATES.has(stForTz) && acInfo && acInfo.state === stForTz) { tz = acInfo.timezone; tzSource = 'area_code'; }
    else if (!stForTz && acInfo) { tz = acInfo.timezone; tzSource = 'area_code'; }
    else if (stForTz && acInfo) { tz = acInfo.timezone; tzSource = 'area_code'; } // state given but its zone unknown/multi-zone and area code elsewhere: use the area code zone
  }
  return { timezone: tz, timezoneSource: tzSource, state: st, stateSource, areaCode: ac };
}

/** Local wall-clock parts of an instant in an IANA zone (DST-accurate via Intl). */
export function localParts(ms, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(ms));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  const minute = Number(p.minute);
  return {
    date: p.year + '-' + p.month + '-' + p.day,
    hour,
    minute,
    time: String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0'),
  };
}

const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Quiet-hours window for a state: the stricter of the federal window and any state rule. */
export function quietHoursWindow(state) {
  const rule = state && Object.hasOwn(STATE_QUIET_HOURS, state) ? STATE_QUIET_HOURS[state] : null;
  const start = rule && toMin(rule.start) > toMin(FEDERAL_WINDOW.start) ? rule.start : FEDERAL_WINDOW.start;
  const end = rule && toMin(rule.end) < toMin(FEDERAL_WINDOW.end) ? rule.end : FEDERAL_WINDOW.end;
  return { start, end, rule: rule ? 'state:' + state : 'federal', pendingLawyerReview: rule ? STATE_RULES_PENDING_LAWYER_REVIEW : false };
}

// ---------------------------------------------------------------- National DNC providers

/**
 * Pluggable National DNC scrub provider interface:
 *   { name: string, getScrub(): Promise<{ scrubbedAt: string|number|null, source?: string } | null>,
 *     isListed(e164: string): Promise<boolean> }
 * A live SAN provider can implement this later (subscription pending CFO/Chief approval); nothing here calls a vendor.
 */
export function createMemoryDncProvider({ scrubbedAt = null, listed = [], name = 'memory' } = {}) {
  const set = new Set([...listed].map((n) => normalizeUsPhone(n)).filter(Boolean));
  return {
    name,
    async getScrub() { return scrubbedAt == null ? null : { scrubbedAt, source: name }; },
    async isListed(e164) { return set.has(normalizeUsPhone(e164)); },
  };
}

/** Fail-closed default: no scrub data configured. */
export const NO_DNC_PROVIDER = Object.freeze({
  name: 'none',
  async getScrub() { return null; },
  async isListed() { return false; },
});

async function tableExists(env, name) {
  try {
    const r = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first();
    return !!r;
  } catch {
    return false;
  }
}

/**
 * D1-backed provider over optional tables national_dnc_scrubs (scrubbed_at) and national_dnc_numbers (phone_hash).
 * The tables are not created by this card (a scrub import job would own them); when absent the provider reports no
 * scrub data and the gate fails closed.
 */
export function createD1DncProvider(env) {
  return {
    name: 'd1',
    async getScrub() {
      if (!(await tableExists(env, 'national_dnc_scrubs'))) return null;
      const r = await env.DB.prepare('SELECT scrubbed_at, source FROM national_dnc_scrubs ORDER BY scrubbed_at DESC LIMIT 1').first();
      return r ? { scrubbedAt: r.scrubbed_at, source: r.source ?? 'd1' } : null;
    },
    async isListed(e164) {
      if (!(await tableExists(env, 'national_dnc_numbers'))) return false;
      const h = await dncPhoneHash(env, e164);
      return !!(await env.DB.prepare('SELECT phone_hash FROM national_dnc_numbers WHERE phone_hash = ?').bind(h).first());
    },
  };
}

export const dncPhoneHash = (env, e164) => sha256((env.DNC_HASH_SALT ?? env.CONSENT_SUBJECT_SALT ?? env.SUPPRESSION_SALT ?? 'dl-subject-v1') + ':dnc:' + e164);

function pickProvider(env, options) {
  if (options?.dncProvider) return options.dncProvider;
  if (env?.NATIONAL_DNC_PROVIDER && typeof env.NATIONAL_DNC_PROVIDER.getScrub === 'function') return env.NATIONAL_DNC_PROVIDER;
  if (env?.DB) return createD1DncProvider(env);
  return NO_DNC_PROVIDER;
}

// ---------------------------------------------------------------- internal DNC

async function internalDncHit(env, options, ctx) {
  // 1. Pluggable check (e.g. greenput T11 / F9 internal DNC list), when supplied.
  const fn = options?.internalDnc ?? (typeof env?.INTERNAL_DNC_CHECK === 'function' ? env.INTERNAL_DNC_CHECK : null);
  if (fn) {
    const r = await fn({ phone: ctx.phone, subjectId: ctx.subjectId, channel: ctx.channel, sellerId: ctx.sellerId, leadId: ctx.leadId });
    if (r === true || r?.listed === true) return { hit: true, id: r?.id ?? null, via: 'internalDnc' };
  }
  // 2. T11 (F9) internal_dnc table, only if it exists. Uses T11's own checkInternalDnc (its salted contact_hash,
  //    subject_id, active = 1, channel 'all' or the requested channel) when the T11 schema is present.
  if (env?.DB && (await tableExists(env, 'internal_dnc'))) {
    const { results: cols } = await env.DB.prepare('PRAGMA table_info(internal_dnc)').all();
    const names = new Set((cols ?? []).map((c) => c.name));
    if (names.has('contact_hash') && names.has('contact_type') && names.has('active')) {
      const r = await checkInternalDnc(env, { phone: ctx.phone ?? undefined, subjectId: ctx.subjectId ?? undefined, channel: ctx.channel ?? 'all' });
      if (r.status !== 200 && r.status !== 400) return { hit: true, id: null, via: 'internal_dnc_check_failed' };
      if (r.status === 200 && r.body?.blocked === true) return { hit: true, id: r.body.matches?.[0]?.ledgerEventId ?? null, via: 'internal_dnc' };
      if (r.status === 400 && ctx.subjectId) {
        const row = await env.DB.prepare("SELECT id FROM internal_dnc WHERE subject_id = ? AND active = 1 LIMIT 1").bind(ctx.subjectId).first();
        if (row) return { hit: true, id: row.id, via: 'internal_dnc' };
      }
    } else {
      // Unknown internal_dnc layout: best-effort lookup by subject_id / phone.
      const active = names.has('revoked_at') ? ' AND revoked_at IS NULL' : names.has('active') ? ' AND active = 1' : '';
      const tries = [];
      if (names.has('subject_id') && ctx.subjectId) tries.push(['subject_id', ctx.subjectId]);
      if (names.has('phone') && ctx.phone) tries.push(['phone', ctx.phone]);
      for (const [col, val] of tries) {
        const row = await env.DB.prepare('SELECT rowid AS rid FROM internal_dnc WHERE ' + col + ' = ?' + active + ' LIMIT 1').bind(val).first();
        if (row) return { hit: true, id: row.rid ?? null, via: 'internal_dnc' };
      }
    }
  }
  return { hit: false };
}

// ---------------------------------------------------------------- EBR

function monthsBefore(ms, months) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

/** Established business relationship: inquiry within 90 days or transaction within 18 months, not revoked. */
export function evaluateEbr(ebr, now) {
  if (!ebr || typeof ebr !== 'object') return { valid: false, reason: 'no_ebr' };
  const type = typeof ebr.type === 'string' ? ebr.type.trim().toLowerCase() : '';
  const at = typeof ebr.at === 'number' ? ebr.at : Date.parse(String(ebr.at ?? ''));
  const id = ebr.id == null ? null : String(ebr.id).slice(0, 128);
  if (ebr.revoked === true) return { valid: false, reason: 'ebr_revoked', id, type };
  if (Number.isNaN(at) || at > now) return { valid: false, reason: 'ebr_invalid', id, type };
  if (type === 'inquiry') return at >= now - EBR_INQUIRY_MAX_MS ? { valid: true, id, type } : { valid: false, reason: 'ebr_expired', id, type };
  if (type === 'transaction') return at >= monthsBefore(now, EBR_TRANSACTION_MONTHS) ? { valid: true, id, type } : { valid: false, reason: 'ebr_expired', id, type };
  return { valid: false, reason: 'ebr_invalid', id, type };
}

// ---------------------------------------------------------------- decision log

const recipientHash = (env, e164) => sha256((env.CONSENT_SUBJECT_SALT ?? env.SUPPRESSION_SALT ?? 'dl-subject-v1') + ':precontact:' + e164);
const maskPhone = (e164) => (e164 ? '+1******' + e164.slice(-4) : null);

async function persistDecision(env, rec, options) {
  let persisted = false;
  let sinkOk = true;
  if (options?.persist !== false && env?.DB && (await tableExists(env, 'precontact_decisions'))) {
    try {
      await env.DB.prepare(
        'INSERT INTO precontact_decisions (decision_id, evaluated_at, decision, reasons, deciding_record_id, deciding_record_type, channel, seller_id, lead_id, recipient_hash, recipient_masked, recipient_local_time, recipient_timezone, timezone_source, recipient_state, state_rule, quiet_window, dnc_status, dnc_scrubbed_at, dnc_age_ms, national_dnc_listed, alert_owner) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        rec.decisionId, rec.evaluatedAt, rec.decision, JSON.stringify(rec.reasons), rec.decidingRecord.id, rec.decidingRecord.type,
        rec.channel, rec.sellerId, rec.leadId, rec.recipient.hash, rec.recipient.masked, rec.recipientLocalTime, rec.recipientTimezone,
        rec.timezoneSource, rec.recipientState, rec.stateRule, rec.quietWindow, rec.dnc.status, rec.dnc.scrubbedAt, rec.dnc.ageMs,
        rec.dnc.listed == null ? null : rec.dnc.listed ? 1 : 0, rec.alertOwner ? 1 : 0,
      ).run();
      persisted = true;
    } catch (e) {
      console.error('precontact decision not persisted', e?.message);
    }
  }
  if (options?.persist !== false && env?.DB && persisted) {
    try {
      const auditSub = rec.recipientHash ? 'sub_dnc_' + String(rec.recipientHash).slice(0, 48) : (rec.leadId ? 'sub_lead_' + rec.leadId : 'sub_unknown');
      await recordGateDecisionAudit(env, {
        allowed: rec.allowed,
        decision: rec.decision,
        gate: 'f10_precontact',
        reason: rec.reasons?.[0] ?? (rec.allowed ? 'allowed' : 'denied'),
        subjectId: auditSub,
        channel: rec.channel ?? null,
        sellerId: rec.sellerId ?? '',
        consentRecordId: rec.decidingRecord?.type === 'pewc' && Number.isInteger(Number(rec.decidingRecord?.id)) ? Number(rec.decidingRecord.id) : null,
        leadId: rec.leadId ?? null,
      });
    } catch (e) {
      sinkOk = false;
      console.error('precontact compliance audit write failed', e?.message);
    }
  }
  const sink = options?.auditSink ?? (typeof env?.PRECONTACT_AUDIT_SINK === 'function' ? env.PRECONTACT_AUDIT_SINK : null);
  if (sink) {
    try { await sink(rec); } catch (e) { sinkOk = false; console.error('precontact audit sink failed', e?.message); }
  }
  return { persisted, sinkOk };
}

// ---------------------------------------------------------------- the gate

/**
 * Pre-contact compliance gate. Never throws.
 * query: { leadId?, phone?, channel: 'call'|'sms', sellerId, timezone?, state?, zip?, ebr?: { id?, type: 'inquiry'|'transaction', at, revoked? } }
 * options: { dncProvider?, internalDnc?, auditSink?, persist? }
 * Returns the structured decision record (decision allow|deny, reasons, alertOwner, ...). Fails closed.
 */
export async function precontactGate(env, query, now = Date.now(), options = {}) {
  const q = query && typeof query === 'object' ? query : {};
  const evaluatedAt = iso(now);
  const decisionId = 'pcd_' + crypto.randomUUID();
  const reasons = [];
  const rec = {
    decisionId,
    evaluatedAt,
    decision: 'deny',
    allowed: false,
    reasons,
    reason: null,
    decidingRecord: { id: null, type: null },
    channel: null,
    sellerId: null,
    leadId: null,
    recipient: { hash: null, masked: null },
    recipientLocalTime: null,
    recipientTimezone: null,
    timezoneSource: null,
    recipientState: null,
    stateRule: null,
    quietWindow: null,
    dnc: { status: 'not_checked', scrubbedAt: null, ageMs: null, listed: null, provider: null },
    consent: { pewc: false, consentRecordId: null, ebr: null },
    alertOwner: false,
  };
  const deny = (r) => { if (!reasons.includes(r)) reasons.push(r); };

  try {
    const channel = typeof q.channel === 'string' ? q.channel.trim().toLowerCase() : '';
    rec.channel = CHANNEL_SET.has(channel) ? channel : null;
    if (!rec.channel) deny('invalid_channel');
    const sellerId = typeof q.sellerId === 'string' ? q.sellerId.trim() : '';
    rec.sellerId = SELLER_RE.test(sellerId) ? sellerId : null;
    if (!rec.sellerId) deny('seller_required');

    let leadId = null;
    let lead = null;
    if (q.leadId != null && q.leadId !== '') {
      leadId = Number(q.leadId);
      if (!Number.isInteger(leadId) || leadId <= 0) { leadId = null; deny('invalid_lead_id'); }
      else {
        lead = await env.DB.prepare('SELECT id, email, phone, zip FROM leads WHERE id = ?').bind(leadId).first();
        if (!lead) deny('lead_not_found');
      }
    }
    rec.leadId = lead ? lead.id : null;

    const phone = normalizeUsPhone(q.phone ?? lead?.phone ?? null);
    if (!phone && !reasons.includes('lead_not_found')) deny('invalid_phone');
    if (phone) {
      rec.recipient.hash = await recipientHash(env, phone);
      rec.recipient.masked = maskPhone(phone);
    }
    if (!lead && !phone && q.leadId == null) deny('recipient_required');

    // 1. Consent, revocation, internal DNC.
    let pewcValid = false;
    let revoked = false;
    let subjectId = null;
    if (phone) subjectId = await subjectIdFor(env, phone);
    if (lead && rec.channel && rec.sellerId) {
      const g = await marketingOutboundGate(env, { leadId: lead.id, channel: rec.channel, sellerId: rec.sellerId }, now);
      if (g.allowed === true) { pewcValid = true; rec.consent.consentRecordId = g.consentRecordId ?? null; }
      else if (REVOCATION_REASONS.has(g.reason)) { revoked = true; rec.consent.consentRecordId = g.consentRecordId ?? null; }
      else rec.consent.pewcReason = g.reason ?? null;
    }
    if (subjectId && rec.channel && rec.sellerId) {
      const st = await checkConsentState(env, { subjectId, channel: rec.channel, purpose: 'marketing', sellerId: rec.sellerId }, now);
      if (st.status !== 200) deny('consent_check_failed');
      else {
        if (REVOCATION_REASONS.has(st.body.reason)) { revoked = true; rec.consent.consentRecordId ??= st.body.latestEventId ?? null; }
      }
      // A revocation on any marketing purpose/seller scope for this channel also counts (subject-wide opt-out).
      const any = await env.DB.prepare(
        "SELECT id, event_type FROM consent_ledger WHERE subject_id = ? AND channel = ? AND event_type IN ('revoke','unsubscribe','suppression','complaint','erasure') ORDER BY id DESC LIMIT 1",
      ).bind(subjectId, rec.channel).first();
      if (any) {
        const later = await env.DB.prepare(
          "SELECT id FROM consent_ledger WHERE subject_id = ? AND channel = ? AND event_type IN ('grant','re-consent') AND id > ? LIMIT 1",
        ).bind(subjectId, rec.channel, any.id).first();
        if (!later) { revoked = true; rec.consent.consentRecordId = any.id; }
      }
    }
    rec.consent.pewc = pewcValid;
    if (revoked) deny('revoked');

    const idnc = await internalDncHit(env, options, { phone, subjectId, channel: rec.channel, sellerId: rec.sellerId, leadId: rec.leadId });
    if (idnc.hit) { deny('internal_dnc'); rec.internalDnc = { listed: true, id: idnc.id, via: idnc.via }; }

    // Bare number (no leadId): a PEWC belongs to a lead, so look the number's leads up and apply the stricter T10
    // gate (Turnstile pass, lead flag, seller match) to them; any valid one counts. No lead -> no PEWC.
    if (!lead && phone && rec.channel && rec.sellerId && !reasons.includes('invalid_lead_id')) {
      const { results: same } = await env.DB.prepare('SELECT id FROM leads WHERE phone = ? ORDER BY id ASC LIMIT 20').bind(phone).all();
      for (const row of same ?? []) {
        const g = await marketingOutboundGate(env, { leadId: row.id, channel: rec.channel, sellerId: rec.sellerId }, now);
        if (g.allowed === true) { pewcValid = true; rec.consent.consentRecordId = g.consentRecordId ?? rec.consent.consentRecordId; rec.consent.leadId = row.id; break; }
        if (REVOCATION_REASONS.has(g.reason)) revoked = true;
      }
      rec.consent.pewc = pewcValid;
      if (revoked && !reasons.includes('revoked')) deny('revoked');
    }
    // 2. Recipient local quiet hours.
    const loc = resolveRecipientLocation({ timezone: q.timezone, state: q.state, zip: q.zip ?? lead?.zip ?? null, phone });
    rec.recipientState = loc.state;
    rec.timezoneSource = loc.timezoneSource;
    rec.stateRule = quietHoursWindow(loc.state).rule;
    if (!loc.timezone) deny(loc.timezoneSource === 'invalid' ? 'invalid_timezone' : 'timezone_unresolved');
    else {
      rec.recipientTimezone = loc.timezone;
      const lp = localParts(now, loc.timezone);
      rec.recipientLocalTime = lp.date + 'T' + lp.time;
      const w = quietHoursWindow(loc.state);
      rec.stateRule = w.rule;
      rec.quietWindow = w.start + '-' + w.end;
      const mins = lp.hour * 60 + lp.minute;
      rec.quietHours = { localTime: lp.time, start: w.start, end: w.end, within: mins >= toMin(w.start) && mins < toMin(w.end) };
      if (!rec.quietHours.within) deny('quiet_hours');
    }

    // 3. National DNC scrub + staleness guard.
    const provider = pickProvider(env, options);
    rec.dnc.provider = provider?.name ?? null;
    let scrub = null;
    try { scrub = provider ? await provider.getScrub() : null; } catch { scrub = null; }
    const scrubbedMs = scrub?.scrubbedAt == null ? NaN : typeof scrub.scrubbedAt === 'number' ? scrub.scrubbedAt : Date.parse(String(scrub.scrubbedAt));
    if (Number.isNaN(scrubbedMs)) {
      rec.dnc.status = 'missing';
      deny('dnc_list_stale');
      rec.alertOwner = true;
    } else {
      const age = now - scrubbedMs;
      rec.dnc.scrubbedAt = iso(scrubbedMs);
      rec.dnc.ageMs = age;
      if (age < -DAY_MS || age > DNC_MAX_AGE_MS) {
        rec.dnc.status = 'stale';
        deny('dnc_list_stale');
        rec.alertOwner = true;
      } else {
        rec.dnc.status = 'fresh';
      }
    }

    const ebr = evaluateEbr(q.ebr, now);
    rec.consent.ebr = q.ebr ? { valid: ebr.valid, type: ebr.type ?? null, id: ebr.id ?? null, reason: ebr.valid ? null : ebr.reason } : null;

    if (rec.dnc.status === 'fresh' && phone) {
      let listed;
      try { listed = (await provider.isListed(phone)) === true; } catch { listed = null; }
      if (listed === null) { deny('dnc_check_failed'); rec.dnc.status = 'error'; rec.alertOwner = true; }
      else {
        rec.dnc.listed = listed;
        if (listed) {
          if (pewcValid) rec.decidingRecord = { id: rec.consent.consentRecordId, type: 'pewc' };
          else if (ebr.valid) rec.decidingRecord = { id: ebr.id, type: 'ebr_' + ebr.type };
          else deny('national_dnc_listed');
        }
      }
    }

    // Consent basis: marketing outbound needs a valid PEWC (F7/T10). A valid EBR is only the National DNC
    // exception (47 CFR 64.1200(c)(2)): it lets a listed number through, it is not consent by itself.
    if (!pewcValid && !(rec.dnc.listed === true && ebr.valid)) deny('no_consent');
    if (rec.decidingRecord.type == null) {
      if (pewcValid) rec.decidingRecord = { id: rec.consent.consentRecordId, type: 'pewc' };
      else if (ebr.valid) rec.decidingRecord = { id: ebr.id, type: 'ebr_' + ebr.type };
    }
  } catch (e) {
    console.error('precontact gate failed closed', e?.message);
    deny('error');
  }

  if (reasons.length > 0) {
    rec.decision = 'deny';
    rec.allowed = false;
    rec.decidingRecord = reasons.includes('revoked') || reasons.includes('internal_dnc')
      ? { id: reasons.includes('internal_dnc') ? rec.internalDnc?.id ?? null : rec.consent.consentRecordId, type: reasons.includes('internal_dnc') ? 'internal_dnc' : 'revocation' }
      : rec.decidingRecord;
  } else {
    rec.decision = 'allow';
    rec.allowed = true;
    reasons.push(rec.decidingRecord.type?.startsWith('ebr') ? 'allowed_ebr' : 'allowed_pewc');
  }
  rec.reason = reasons[0];

  const p = await persistDecision(env, rec, options);
  rec.logged = p.persisted;
  if (rec.allowed && (!p.sinkOk || (options?.persist !== false && env?.DB && !p.persisted))) {
    // An allow that could not be written to the audit log is not released (every decision must be logged for F11).
    rec.decision = 'deny';
    rec.allowed = false;
    reasons.push('decision_log_failed');
    rec.reason = reasons[0];
  }
  return rec;
}

/** Batch helper: evaluate several recipients; each gets its own logged decision. */
export async function precontactGateMany(env, queries, now = Date.now(), options = {}) {
  const out = [];
  for (const q of Array.isArray(queries) ? queries : []) out.push(await precontactGate(env, q, now, options));
  return out;
}

/** Service-binding routes: POST /consent/precontact/check, GET /consent/precontact/decisions (recent, no PII). */
export async function handlePrecontactRoute(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (path === '/consent/precontact/check' && method === 'POST') {
    return reply(await precontactGate(env, await request.json().catch(() => null)), 200);
  }
  if (path === '/consent/precontact/check' && (method === 'GET' || method === 'HEAD')) {
    if (method === 'HEAD') return new Response(null, { status: 200, headers: PRIVATE_HEADERS });
    const sp = url.searchParams;
    return reply(await precontactGate(env, {
      leadId: sp.get('leadId') ?? undefined,
      phone: sp.get('phone') ?? undefined,
      channel: sp.get('channel') ?? '',
      sellerId: sp.get('sellerId') ?? '',
      timezone: sp.get('timezone') ?? undefined,
      state: sp.get('state') ?? undefined,
      zip: sp.get('zip') ?? undefined,
    }), 200);
  }
  if (path === '/consent/precontact/decisions' && method === 'GET') {
    if (!(await tableExists(env, 'precontact_decisions'))) return reply({ decisions: [] });
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 100) || 100, 1), 500);
    const { results } = await env.DB.prepare('SELECT * FROM precontact_decisions ORDER BY id DESC LIMIT ?').bind(limit).all();
    return reply({ decisions: (results ?? []).map((r) => ({ ...r, reasons: JSON.parse(r.reasons) })) });
  }
  return null;
}
