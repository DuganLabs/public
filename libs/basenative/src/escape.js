// Every string that reaches HTML goes through esc(). Content files are
// owner-written, but lead data and visitor input are not.
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => MAP[c]);
/** Trusted HTML. Only wrap markup you built yourself. */
export class Raw { constructor(s) { this.s = String(s); } toString() { return this.s; } }
export const raw = (s) => (s instanceof Raw ? s : new Raw(s));
/** Tagged template: interpolations are escaped unless they are Raw. false/null/undefined render nothing. */
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => {
    if (Array.isArray(v)) out += v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('');
    else if (v instanceof Raw) out += v.s;
    else if (v === false || v === null || v === undefined) out += '';
    else out += esc(v);
    out += strings[i + 1];
  });
  return new Raw(out);
}
