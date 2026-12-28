// @ts-check
/* The Holy Trinity registry.
   Components register themselves (name, root element, view-model factory,
   template, styles) and register their variant NAMES. Registration
   validates the rules mechanically: a component that breaks them cannot
   register. A variant's styles are authored CSS in the component's own
   styles.css — JS never carries style values; registration reserves the
   (element, variant) address and lets the loader refuse unregistered
   tags. Consumers may register additional variant names at startup and
   style them from their own sheets. */

/* The one data- vocabulary a template or sheet may name: the spec-valid
   registration attributes (plain or `:`-bound). Anything else under
   data- stays refused, so arbitrary data- attributes never sneak in. */
const ALLOWED_DATA_ATTR = /^:?data-(variant|size|state|tone|open|selected|active|label|align|slot)\b/i;
const ALLOWED_DATA_SELECTOR = /^\[data-(variant|size|state|tone|open|selected|active|label|align|slot)\b/i;

const LITERAL = /#|rgb\(|hsl\(|oklch\(|url\(/i;
const RAW_UNIT = /(?:^|[\s,(])(?:-?(?:0?\.[0-9]+|[1-9][0-9]*(?:\.[0-9]+)?))(?:px|rem|em|vh|vw|svh|dvh|ch|ex|cm|mm|in|pt|pc|ms|s|deg|rad|turn)\b/i;
const CSS_KEYWORD =
  /^(auto|none|normal|inherit|initial|unset|revert|transparent|currentcolor|flex|inline-flex|grid|inline-grid|block|inline-block|inline|contents|table|table-row|table-cell|relative|absolute|fixed|sticky|static|hidden|visible|collapse|clip|scroll|wrap|nowrap|row|column|center|start|end|flex-start|flex-end|stretch|baseline|middle|space-between|space-around|space-evenly|pointer|default|text|not-allowed|progress|all|border-box|content-box|solid|dashed|dotted|double|bold|italic|underline|uppercase|lowercase|capitalize|break-word|anywhere|ellipsis|contain|cover|smooth|both|horizontal|vertical|pre|pre-wrap|tabular-nums|separate|thin|inline-size|content|infinite|linear|ease|ease-in|ease-out|ease-in-out|forwards|backwards|alternate|running|paused|Canvas|CanvasText|LinkText|VisitedText|ActiveText|ButtonFace|ButtonText|ButtonBorder|Field|FieldText|Highlight|HighlightText|SelectedItem|SelectedItemText|Mark|MarkText|GrayText|AccentColor|AccentColorText|0|1|0\.5|100%|[0-9]+fr)$/i;
const CSS_COLOR_KEYWORDS =
  /^(aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen)$/i;

/**
 * Strip nested `var(--name)` / `var(--name, fallback)` and `calc(...)` / `max(...)` / `min(...)` / `clamp(...)` / `env(...)` wrappers.
 * @param {string} value
 */
function stripVarCalls(value) {
  let prev;
  let cur = value;
  do {
    prev = cur;
    cur = cur
      .replace(/var\(\s*--[a-z0-9-_]+(?:\s*,\s*([^()]*))?\)/gi, (_, /** @type {string | undefined} */ fb) => (fb ? ` ${fb} ` : ' '))
      .replace(/(?:calc|min|max|clamp|env)\(([^()]*)\)/gi, (_, /** @type {string} */ inner) => ` ${inner} `);
  } while (cur !== prev);
  return cur;
}

/**
 * @param {string} html
 * @returns {void}
 */
export function validateTemplate(html) {
  if (/<\/?(div|span)\b/i.test(html)) {
    throw new TypeError('template: div and span are not semantic elements');
  }
  if (/\sclass\s*=/i.test(html)) {
    throw new TypeError('template: class attributes are not used; the element is the selector');
  }
  const dataAttr = /\s:?data-([a-z0-9-]+)(?=[\s=/>])/gi;
  for (const [full] of html.matchAll(dataAttr)) {
    if (!ALLOWED_DATA_ATTR.test(full.trim())) {
      throw new TypeError('template: data- attributes are not used; state lives in the view model');
    }
  }
  const text = html
    .replace(/\{\{[\s\S]*?\}\}/g, '')
    .replace(/<[^>]+>/g, '')
    .trim();
  if (text !== '') {
    throw new TypeError(`template: literal text "${text.slice(0, 24)}" — all data is bound to the view model`);
  }
}

/**
 * @param {string} css
 * @returns {void}
 */
export function validateCss(css) {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const dataSelector = /\[data-([a-z0-9-]+)(?=[\s\]=~|^$*:])/gi;
  for (const [, attr] of uncommented.matchAll(dataSelector)) {
    if (!ALLOWED_DATA_SELECTOR.test(`[data-${attr}`)) {
      throw new TypeError('styles: data- selectors are not used');
    }
  }
  if (/(^|[\s,{>+~])\.[a-z]/i.test(uncommented)) {
    throw new TypeError('styles: class selectors are not used; the element is the selector');
  }
  const withoutCustomProps = uncommented.replace(/--[a-z0-9-_]+\s*:\s*[^;{}]+;/g, '');
  const declarations = withoutCustomProps.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g);
  for (const [, property, rawValue = ''] of declarations) {
    const value = rawValue.trim();
    if (LITERAL.test(value) || RAW_UNIT.test(value)) {
      throw new TypeError(
        `styles: "${property}: ${value}" is not token-only — every design value comes from a global custom property`,
      );
    }
    const stripped = stripVarCalls(value)
      .replace(/\s+[+\-*/]\s+/g, ' ')
      .replace(/[,\s+*/()]+/g, ' ')
      .trim();
    const tokens = stripped === '' ? [] : stripped.split(' ');
    for (const token of tokens) {
      if (CSS_COLOR_KEYWORDS.test(token)) {
        throw new TypeError(
          `styles: "${property}: ${value}" is not token-only — every design value comes from a global custom property`,
        );
      }
      // Allow standard CSS keywords, safe-area env() names, and CSS property names inside transition lists
      const isTransitionProp =
        (property === 'transition' || property === 'transition-property') &&
        /^[a-z-]+$/.test(token);
      const isSafeAreaEnv = /^safe-area-inset-(top|right|bottom|left)$/i.test(token);
      if (!CSS_KEYWORD.test(token) && !isTransitionProp && !isSafeAreaEnv) {
        throw new TypeError(
          `styles: "${property}: ${value}" is not token-only — every design value comes from a global custom property`,
        );
      }
    }
  }
}

/** @typedef {ReturnType<typeof createRegistry>} Registry */

/**
 * Different factories share one registry. Looking up a name alone does
 * not establish which inputs are valid for the returned factory.
 * @typedef {object} Registration
 * @property {string} name
 * @property {string} root
 * @property {(props: never) => unknown} create
 * @property {string} [template]
 * @property {string} [styles]
 */

export function createRegistry() {
  /** @type {Map<string, Registration>} */
  const components = new Map();
  /** @type {Map<string, Set<string>>} */
  const variants = new Map();

  /** @param {Registration} def */
  function registerComponent(def) {
    if (!def?.name || !def?.root || typeof def?.create !== 'function') {
      throw new TypeError('registerComponent: a component needs a name, a root element, and a create() view-model factory');
    }
    if (def.root === 'div' || def.root === 'span') {
      throw new TypeError(`registerComponent: "${def.root}" is not a semantic root element`);
    }
    if (typeof def.template === 'string') validateTemplate(def.template);
    if (typeof def.styles === 'string') validateCss(def.styles);
    const existing = components.get(def.name);
    if (existing && existing !== def) {
      throw new TypeError(`registerComponent: "${def.name}" is already registered with a different definition`);
    }
    components.set(def.name, def);
    if (!variants.has(def.name)) variants.set(def.name, new Set());
    return def;
  }

  /**
   * @param {string} component
   * @param {string} name
   */
  function registerVariant(component, name) {
    const def = components.get(component);
    const forComponent = variants.get(component);
    if (!def || !forComponent) {
      throw new TypeError(`registerVariant: component "${component}" is not registered — register it before its variants`);
    }
    // A (root element, variant) pair is a global address: two components
    // may share a root element only if their variant names never collide.
    const root = def.root;
    for (const [otherName, otherDef] of components) {
      if (otherName !== component && otherDef.root === root && variants.get(otherName)?.has(name)) {
        throw new TypeError(`registerVariant: "${root}[data-variant=\\"${name}\\"]" is already registered by "${otherName}" — the registration tag must identify one component`);
      }
    }
    forComponent.add(name);
  }

  /**
   * @param {string} component
   * @param {string} name
   */
  function resolveVariant(component, name) {
    const forComponent = variants.get(component);
    if (!forComponent?.has(name)) {
      const known = forComponent ? [...forComponent].join(', ') : 'none';
      throw new TypeError(`resolveVariant: "${component}/${name}" is not registered (registered: ${known})`);
    }
    return name;
  }

  /** @param {string} component */
  function listVariants(component) {
    return [...(variants.get(component) ?? [])];
  }

  function listComponents() {
    return [...components.keys()];
  }

  /** @param {string} name */
  function getComponent(name) {
    const def = components.get(name);
    if (!def) {
      throw new TypeError(`registry: component "${name}" is not registered (registered: ${listComponents().join(', ') || 'none'})`);
    }
    return def;
  }

  return { registerComponent, registerVariant, resolveVariant, listVariants, listComponents, getComponent };
}

/** The default registry instance, for apps that do not need isolation. */
export const registry = createRegistry();
