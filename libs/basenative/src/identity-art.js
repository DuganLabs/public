// Original inline artwork for the built-in identities. Only a reviewed mark
// key selects a drawing. No URLs, generated IDs, tenant text or remote assets.
import { html, raw } from './escape.js';

const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
const paper = 'var(--identity-paper)';
const ink = 'var(--identity-ink)';
const tint = 'currentColor';
const middle = 'var(--identity-middle)';
const soft = 'var(--identity-soft)';

const group = (transform, body) => `<g transform="${transform}">${body}</g>`;
const shape = (d, fill = tint) => `<path fill="${fill}" d="${d}"/>`;
const line = (d, color = ink, width = 2) =>
  `<path fill="none" stroke="${color}" stroke-width="${width}" d="${d}"/>`;
const dot = (x, y, r, fill = tint) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const rect = (x, y, w, h, r, fill) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;

// Set the architectural and landscape scenes on the same horizon.
const pine = (x, y, scale, color) => group(`translate(${x} ${y}) scale(${scale})`,
  shape('M-2 0v-12l-24 4 14-23-10 3 13-23-7 2 16-38 16 38-7-2 13 23-10-3 14 23-24-4V0Z', color));
const cabin = (x, y, scale, color) => group(`translate(${x} ${y}) scale(${scale})`,
  shape('M-31 0v-31l16-17h33l14 17V0Z', color) +
  shape('M-30-30l15-16 15 16V0h-30Z', paper) +
  line('M-36-28l21-22L4-29M-30-30V0H0v-30', color, 3) +
  shape('M-19 0v-17h8V0Z', color) +
  shape('M6-23h6v9H6zM19-23h6v9h-6z', paper));
const birds = (x, y) => group(`translate(${x} ${y})`,
  line('M0 0q9-2 15 7Q17-3 28-6m6 22q7-1 11 5 2-7 10-9', ink, 2.5));

function northwood() {
  return dot(219, 165, 141, soft) + dot(256, 105, 53, middle) +
    birds(114, 89) +
    shape('M37 220Q118 127 158 143T236 174Q317 87 389 186L357 266H79Z', middle) +
    repeat(22, i => pine(57 + 15 * i, 238, .8 + .34 * Math.sin(i * .8), tint)) +
    shape('M28 240Q144 210 240 233T415 246L328 293H91Z', soft) +
    cabin(157, 245, .9, ink) + cabin(237, 232, 1.18, ink) +
    shape('M40 260Q182 220 397 263Q364 317 228 332Q95 323 40 260Z', tint) +
    shape('M207 241C91 275 338 262 197 328L252 329C363 262 125 276 226 241Z', paper) +
    pine(85, 274, 1.8, ink) + pine(43, 269, 1.05, ink) + pine(358, 285, 2.26, ink) + pine(395, 264, 1.37, ink);
}

function archive() {
  return dot(220, 171, 150, soft) + dot(282, 99, 41, paper) + birds(107, 95) +
    shape('M30 198Q78 137 156 163Q286 94 410 189V221H30Z', middle) +
    shape('M20 216Q108 198 179 200T416 207V224H20Z', tint) +
    cabin(122, 213, .97, ink) + cabin(312, 214, .75, ink) +
    shape('M165 215V166l23-20h60l21 20v49Z', ink) +
    shape('M185 215v-76h9V99h22v40h9v76Z', paper) +
    shape('M189 105l16-62 16 62Z M196 113h6v16h-6zM208 113h6v16h-6zM199 215v-27q6-10 12 0v27Z', ink) +
    line('M195 104v32h-8v74m28-106v32h8v74', ink, 3) +
    pine(66, 213, .93, ink) + pine(359, 212, 1.1, ink) +
    rect(14, 215, 412, 112, 0, paper) +
    repeat(11, i => group(`translate(220 ${219 + i * 10}) scale(${(1 - i * i / 125).toFixed(2)} 1)`,
      line('M-203 0q17-6 34 0t34 0t34 0t34 0t34 0t34 0t34 0t34 0t34 0t34 0t34 0t34 0', i % 3 === 1 ? middle : tint, 3))) +
    repeat(8, i => rect(192 + (i % 2) * 7, 218 + 10 * i, 44 - 5 * i, 4, 2, ink));
}

function house() {
  return dot(208, 178, 151, soft) + dot(140, 103, 47, paper) +
    rect(53, 279, 333, 5, 2.5, ink) + pine(90, 279, 1.97, tint) + pine(355, 279, 1.53, tint) +
    shape('M128 277V161L204 91h65l47 70v116Z', tint) +
    shape('M121 277V164l78-74 78 74v113Z', paper) +
    line('M121 277V164l78-74 78 74v113M105 175l94-91h78l58 91', ink, 8) +
    shape('M269 90v-31h21v46Z', ink) + dot(199, 151, 21, middle) +
    line('M199 129v44m-22-22h44', paper, 5) +
    shape('M177 277v-50a22 22 0 0 1 44 0v50Z', ink) + dot(211, 250, 3, paper) +
    rect(134, 208, 22, 35, 2, tint) + rect(240, 208, 22, 35, 2, tint) +
    line('M129 224h33m73 0h33', paper, 4) + birds(266, 34) +
    repeat(3, i => rect(165 - 9 * i, 290 + 11 * i, 66 + i * 18, 5, 2, middle));
}

// Isometric planes, with overlapping silhouettes kept in the source order.
function cube(x, y, size, top, left, right) {
  return group(`translate(${x} ${y}) scale(${size})`,
    shape('M0 0l75 40-75 40-75-40Z', top) +
    shape('M-75 40L0 80v83l-75-40Z', left) +
    shape('M75 40L0 80v83l75-40Z', right));
}
const cross = (x, y) => group(`translate(${x} ${y})`, line('M-7 0H7M0-7V7', middle, 1.8));
function boxes() {
  return cross(44, 58) + cross(396, 58) + cross(44, 311) + cross(396, 311) +
    line('M44 228l176 94 176-94-176-94ZM220 134V31 M44 58v170m352 0V58', middle, 1.2) +
    cube(220, 102, 1.27, soft, middle, tint) +
    shape('M220 121l60 32-60 32-60-32Z', ink) +
    shape('M125 153l95 51-47 39-95-51Z', tint) +
    shape('M315 153l-95 51 47 39 95-51Z', middle) +
    cube(220, 28, .68, middle, tint, ink) + cube(315, 66, .26, soft, middle, ink) +
    line('M144 246l28 15m-28-5 17 9', paper, 3);
}
function studio() {
  return dot(224, 185, 148, soft) +
    group('rotate(-30 220 180)', repeat(12, i => {
      const y = 40 + i * 21;
      const radius = Math.round(55 + 64 * Math.sin(Math.PI * i / 12));
      return `<ellipse cx="220" cy="${y}" rx="${radius}" ry="40" fill="${i === 6 ? paper : i < 5 ? tint : ink}" stroke="${paper}" stroke-width="2.5"/>`;
    }) + `<ellipse cx="220" cy="40" rx="36" ry="23" fill="${ink}"/>`) +
    dot(102, 212, 31, tint) + dot(324, 96, 19, ink) + dot(292, 43, 7, tint) +
    cross(54, 112) + cross(385, 261);
}
function controls() {
  const switchTrack = rect(0, 0, 171, 94, 47, tint) + dot(123, 47, 35, ink) + dot(123, 43, 34, paper);
  return dot(220, 186, 145, soft) +
    group('rotate(-12 220 180)', rect(88, 77, 173, 216, 30, ink) + rect(82, 69, 173, 216, 30, middle) +
      repeat(4, i => rect(103 + i * 33, 177 - i * 16, 21, 48 + i * 16, 8, i === 3 ? tint : paper)) +
      rect(103, 243, 101, 9, 4, ink)) +
    group('translate(186 37) rotate(9)', switchTrack) +
    group('rotate(9 298 225)', rect(208, 166, 177, 116, 24, ink) + rect(202, 159, 177, 116, 24, tint) +
      line('M227 195h127m-127 44h127', ink, 5) + dot(261, 195, 13, paper) + dot(324, 239, 13, paper)) +
    cross(69, 41) + cross(357, 319);
}

function trades() {
  return repeat(4, i => group('translate(0 ' + (75 - i * 25) + ')',
    shape('M30 180l190-93 190 93-190 96Z', [soft, middle, tint, ink][i]))) +
    line('M30 180l190 96 190-96M220 276v74', paper, 2) +
    shape('M78 175v-45l130-65 158 79v43l-132 66Z', middle) +
    shape('M78 130l156 79v44L78 175Z', tint) +
    shape('M78 130l130-65 158 79-132 65Z', paper) +
    line('M78 130l130-65 158 79-132 65ZM234 209v44', ink, 3) +
    line('M143 98l158 78m-18-74-128 66m97-2 42-20m-117-13 15-8', middle, 2) +
    dot(314, 99, 57, paper) + dot(314, 99, 49, tint) + line('M292 101l16 15 31-34', paper, 10);
}
function treasury() {
  return dot(220, 178, 155, soft) +
    repeat(6, i => group('translate(0 ' + (i * 12) + ')', line('M40 174h83l71 76h99l85-88', middle, 2))) +
    group('rotate(-13 227 155)', rect(101, 68, 254, 156, 24, ink) +
      rect(94, 56, 254, 156, 24, tint) + rect(119, 86, 44, 32, 7, paper) +
      line('M123 175h26m19 0h26m19 0h26m19 0h26', paper, 8) +
      dot(296, 101, 16, middle) + dot(311, 101, 16, paper)) +
    dot(314, 227, 64, paper) + dot(314, 227, 56, ink) +
    line('M292 250l44-46m-44 0h44v46', paper, 10);
}
function power() {
  return dot(220, 180, 149, ink) +
    repeat(9, i => rect(13 + (i % 3) * 24, 108 + i * 18, 126 - i * 4, 8, 4, i % 2 ? ink : middle)) +
    shape('M233 12h112L236 149h83L121 350l65-149h-70Z', tint) +
    line('M231 14h116L238 148h81', paper, 3) +
    repeat(3, i => group('translate(' + (i * 19) + ' 0)', line('M320 241l24-28', tint, 6)));
}
function game() {
  const tile = (angle, x, y, fill, mark) => group('translate(' + x + ' ' + y + ') rotate(' + angle + ' 74 101)',
    rect(-2, 5, 154, 208, 20, ink) + rect(0, 0, 150, 203, 18, fill) +
    dot(20, 20, 5, mark) + dot(130, 183, 5, mark) + shape('M75 44l43 58-43 57-43-57Z', mark));
  return tile(-24, 65, 98, soft, ink) + tile(-7, 142, 50, middle, paper) +
    tile(16, 212, 72, tint, paper) + shape('M98 24q0 30 28 30-28 0-28 30 0-30-28-30 28 0 28-30Z', tint) +
    shape('M374 237q0 24 22 24-22 0-22 24 0-24-22-24 22 0 22-24Z', ink);
}
function movement() {
  return dot(221, 180, 152, soft) + dot(308, 101, 53, tint) +
    repeat(27, i => {
      const amplitude = Math.round(Math.sin(i * Math.PI / 26) * 107);
      const y = i * 7 + 94;
      return line(`M18 ${y} C100 ${y + amplitude} 94 ${y - amplitude * 2} 161 ${y - 20}
        S225 ${y + amplitude * 2} 288 ${y} S361 ${y - amplitude} 422 ${y}`, i < 14 ? ink : tint, 3.4);
    });
}

const drawings = {
  basenative: controls, boxsized: boxes, duganlabs: studio, greenput: trades, hipowerinc: power,
  pendingbusiness: treasury, t4bs: game, theduganhouse: house, visitnorthwood: northwood,
  warrendugan: movement, warrenmd: archive,
};

export function bnIdentityIllustration(mark) {
  if (typeof mark !== 'string' || !Object.hasOwn(drawings, mark)) return null;
  return html`<svg class="identity-illustration" viewBox="0 0 440 360" width="440" height="360"
    fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false">${raw(drawings[mark]())}</svg>`;
}

export const IDENTITY_CSS = `@layer components {
  .identity-stage{display:grid;align-items:center;gap:var(--spacing-6);padding-block:clamp(1rem,5vw,4.75rem)}
  .identity-intro{min-inline-size:0}
  .identity-intro>.wrap{padding-inline:0}
  .identity-stage .hero.solo{padding-block:0}
  .identity-stage .signup{margin-block-end:0}
  .identity-stage .lede{overflow-wrap:anywhere}
  .identity-stage h1{font-family:var(--font-family-hero,var(--font-family-display));font-weight:var(--font-hero-weight,700);letter-spacing:var(--font-hero-tracking,-.04em);line-height:1.06;overflow-wrap:anywhere}
  .identity-illustration{
    --identity-paper:var(--color-background-grouped);--identity-ink:var(--color-text-label);
    --identity-middle:color-mix(in srgb,var(--color-tint) 52%,var(--identity-paper));
    --identity-soft:color-mix(in srgb,var(--color-tint) 14%,var(--identity-paper));
    display:block;order:-1;color:var(--color-tint);inline-size:clamp(9rem,48vw,16rem);
    max-inline-size:100%;block-size:auto;justify-self:center
  }
  @media(min-width:50rem){
    .identity-stage{grid-template-columns:minmax(0,1.16fr) minmax(0,1fr);gap:clamp(2rem,5vw,4rem)}
    .identity-illustration{order:0;inline-size:100%}
  }
  @media(max-width:49.99rem) and (max-height:36rem){
    .identity-illustration{order:0}
  }
  @media(max-width:359px){
    .identity-stage h1{font-size:var(--font-title-1-size)}
  }
  @media(max-width:14rem){
    .identity-stage h1{hyphens:auto;hyphenate-limit-chars:11 3 3}
  }
}`;
