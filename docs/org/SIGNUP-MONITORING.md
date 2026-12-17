# Signup monitoring

Workflow `Signup synthetic` (`.github/workflows/signup-synthetic.yml`, every 6 hours) runs
`tools/synthetic/signup-check.mjs` per lead-form domain and once for config.

- Per domain (all 11 apexes): form#lead with an email input and a sitekey whose Turnstile widget allows the host
  (`libs/greenput/src/signup.js TURNSTILE_WIDGETS`), CSP allows Turnstile, dummy-token POST gives 400 `verify`, and the
  no-JS POST gives 303 to `?error=verify#lead`. PR-time twin: `libs/greenput/test/apex-signup.test.mjs` runs every
  site's real Worker entry against the real dl-leads Worker with D1 and siteverify stubbed (303 `/?joined=1`).
- `privateForm` sites (hipowerinc.com): the apex keeps the email signup; the pilot lead form lives only on
  `private.<domain>/lead-form`. The job also proves that path signed out is 302 `/login` and the private intake
  signed out is 401/403. The real pilot form is tested by hand behind the owner login.
- Closed apex (`form: false` + `privateForm: true`, none today): no form on the apex, POST `/api/lead` is 404/410,
  plus the private checks above.
- Config: dl-leads secret names, Turnstile widget hostnames (and `libs/greenput/src/signup.js TURNSTILE_WIDGETS` matches them), siteverify accepts each live secret.
- Limitation: Cloudflare may serve GitHub's datacenter IPs a managed challenge (HTTP 403,
  `cf-mitigated: challenge`). The check then logs a warning annotation, not a red job, because
  it says nothing about real visitors. Those domains are covered by the config job plus manual
  real-browser submits (agent-browser, visible browser). Do not weaken zone security for this.
- Coverage (greenput/T828534): every site job ends with one line per apex, and appends the same row to the job summary:
  - `SIGNUP-COVERAGE <domain>: exercised`: the form, CSP and intake checks ran against that apex.
  - `SIGNUP-COVERAGE <domain>: challenged (not exercised)`: Cloudflare challenged the runner (on the page GET, the dummy-token POST or the no-JS POST), so signup was not fully exercised there. The job stays green (warning).
  - A failed apex prints no coverage line; its job is red. A green run means all 11 apexes work only when all 11 lines say `exercised`; otherwise each `challenged` apex needs the manual real-browser check below.
  - Manual real-browser check for a challenged apex: open `https://<domain>/` in a visible browser (agent-browser), confirm form#lead renders with the Turnstile widget, and submit a `synthetic+` address only where a test lead is allowed; otherwise stop before submitting and check the form and widget render. No Turnstile bypass, no zone-security change.
- Nothing is written to D1; no Turnstile bypass.
