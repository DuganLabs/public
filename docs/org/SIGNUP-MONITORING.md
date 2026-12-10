# Signup monitoring

Workflow `Signup synthetic` (`.github/workflows/signup-synthetic.yml`, every 6 hours) runs
`tools/synthetic/signup-check.mjs` per lead-form domain and once for config.

- Per domain: form#lead and sitekey, CSP allows Turnstile, dummy-token POST gives 400 `verify`.
- Closed apex (`form: false` + `privateForm: true`, e.g. hipowerinc.com): no form on the apex. The job proves the
  apex serves no form#lead or Turnstile, POST `/api/lead` on the apex is 404/410, `private.<domain>/lead-form`
  signed out is 302 `/login`, and the private intake signed out is 401/403. The real form is tested by hand
  behind the owner login (a real lead, Turnstile included).
- Config: dl-leads secret names, Turnstile widget hostnames (the widget must cover `private.<domain>` for closed-apex sites), siteverify accepts each live secret.
- Limitation: Cloudflare may serve GitHub's datacenter IPs a managed challenge (HTTP 403,
  `cf-mitigated: challenge`). The check then logs a warning annotation, not a red job, because
  it says nothing about real visitors. Those domains are covered by the config job plus manual
  real-browser submits (agent-browser, visible browser). Do not weaken zone security for this.
- Nothing is written to D1; no Turnstile bypass.
