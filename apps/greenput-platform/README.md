# GreenPut platform (imported product)

The GreenPut product: `app.greenput.com` (platform, Pages `greenput-app`), `api.greenput.com`
(Worker `greenput-api`), tenant micro-sites `*.greenput.com` incl. `demo.` (Worker
`greenput-tenant`), `brand.greenput.com` (Worker `greenput-brand`), the marketing Worker at
`private.greenput.com` (behind Cloudflare Access) and D1 `greenput`.

- **Code:** `workspace/` is GreenPut's own Nx + pnpm workspace, imported from the private
  `DuganLabs/GreenPut` repo at 3611fa3 **without history** (Warren, Nov 26 2026). Personal
  addresses, a retired credential and a real phone number were replaced with placeholders.
- **Delivery and credentials:** See the [repository CI and release policy](../../standards/ci.md)
  and [Doppler guidance](../../standards/secrets-doppler.md).
- **Nx:** root Nx ignores `workspace/` (`.nxignore`); the wrapper project `greenput-platform`
  exposes `install`, `product-lint`, `product-test`, `product-build`, `serve`.
