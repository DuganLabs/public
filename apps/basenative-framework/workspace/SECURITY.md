# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 0.3.x (current) | ✓ |
| < 0.3.0 | ✗ |

Security fixes are applied to the current `main` branch. Once v1.0 ships, the latest minor will receive security patches.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Report privately via [GitHub Security Advisories](https://github.com/DuganLabs/BaseNative/security/advisories/new) or email the maintainers directly.

## Reporting

Please report security issues privately to the maintainers before opening a public issue.

Include:

- affected package or file
- reproduction details
- impact assessment
- proposed mitigation if known

## Security Posture

Current priorities:

- no eval-like sinks in shipped runtime/server code
- explicit browser support and fallback policy
- honest documentation for partial hydration behavior

## CSP-Safe Architecture

BaseNative's expression engine (`src/shared/expression.js`) is designed to be Content Security Policy safe:

- **No `eval()`** — expressions are parsed into an AST and interpreted
- **No `new Function()`** — no dynamic code generation
- **No `setTimeout(string)`** — no string-to-code conversion
- **Blocked properties** — `__proto__`, `prototype`, and `constructor` access is forbidden in expressions
- **Automated verification** — `packages/runtime/src/csp.test.js` scans all shipped code for eval-like patterns

## Template trust

`render()` and `hydrate()` operate on reviewed application markup. Direct
rendering preserves static HTML, including host scripts. The browser can act
on it before hydration. The expression language can invoke functions supplied
by the host. Give it only the capabilities required by the template.

`@basenative/validate` checks generated fragments against an explicit element
and attribute vocabulary. MCP `render_preview` requires that check first.
Use these diagnostics to review generated source. Keep unreviewed output as
plain text. The scanner cannot establish that arbitrary HTML is safe to mount.
Use fixed templates with plain data for untrusted inputs.

## OWASP Considerations

| Risk | Mitigation |
|------|-----------|
| Injection (A03) | The expression interpreter restricts syntax and property access. The host chooses callable functions. |
| XSS | SSR escapes substituted data. The client writes plain text and attributes with DOM APIs. URL bindings additionally check schemes. |
| Insecure Dependencies | Runtime has zero dependencies; server depends only on `node-html-parser`; CI runs `pnpm audit` |
| Security Misconfiguration | Expressions require no dynamic code generation. Check host scripts and deferred streaming output against the deployed CSP. |

## Output Escaping

`@basenative/server` escapes interpolated **values**. The client uses
`textContent` and `setAttribute` for ordinary bindings. Keep active content
such as script, inline handlers, styles and `srcdoc` under developer control.

- Text position: `&`, `<`, `>`
- Attribute position: additionally `"` and `'`
- URL-bearing attributes (`href`, `src`, `action`, `formaction`, `poster`, …): values
  whose scheme is `javascript:`, `vbscript:`, `data:`, `blob:` or `file:` are dropped and
  reported as the `BN_UNSAFE_URL` diagnostic. Whitespace and control characters are
  stripped before that test, because browsers ignore them when resolving a URL.
  Both `:href="path"` and `href="{{ path }}"` check the assembled value on the
  server and on every client update. The host must restrict destinations
  separately where required.

Both sides share `@basenative/runtime/shared/escape`. That is deliberate: escaping used
to exist on neither side, and the client's use of `textContent` meant hydration silently
rewrote an injected payload as text *after* it had executed — the server and client
disagreeing is the failure mode this module exists to prevent.

### Opting out

```js
import { raw } from '@basenative/runtime';

render('<div>{{ body }}</div>', { body: raw('<em>trusted</em>') });
```

`raw()` is a trust assertion about one specific value. It is a function call rather than
a template directive or a config flag so that every exemption is greppable:

```bash
grep -rn "raw(" src/
```

Other substitutions in the same text node remain escaped. A `raw()` value
used in an attribute still goes through the usual serialization and URL
checks. The contents of a trusted HTML fragment supplied to `raw()` in a text
position bypass escaping and receive no structural or URL inspection.

Never pass unvalidated user input to `raw()`.

## Dependency Audit

The CI pipeline includes `pnpm audit` to check for known vulnerabilities. The runtime package has **zero external dependencies**, minimizing the attack surface.

## CSP Policy Recommendation

When deploying BaseNative applications, use a strict Content Security Policy:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'
```

BaseNative does not require `'unsafe-eval'` in your CSP policy.
