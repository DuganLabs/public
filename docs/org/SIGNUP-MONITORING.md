# Signup monitoring

Workflow `Signup synthetic` (`.github/workflows/signup-synthetic.yml`, every 6 hours) runs
`tools/synthetic/signup-check.mjs` per lead-form domain and once for config.

- Per domain: form#lead and sitekey, CSP allows Turnstile, dummy-token POST gives 400 `verify`.
- Config: dl-leads secret names, Turnstile widget hostnames, siteverify accepts each live secret.
- Limitation: Cloudflare may serve GitHub's datacenter IPs a managed challenge (HTTP 403,
  `cf-mitigated: challenge`). The check then logs a warning annotation, not a red job, because
  it says nothing about real visitors. Those domains are covered by the config job plus manual
  real-browser submits (agent-browser, visible browser). Do not weaken zone security for this.
- Nothing is written to D1; no Turnstile bypass.
