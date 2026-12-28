# Protected products: T4BS player history

The [T4BS invitation and player access](tenant-experiences.md) workflow carries the original approved invitation into play. This implemented slice adds a read-only player membership view at the exact account host and path, `https://account.t4bs.com/membership`. It remains disabled unless `T4BS_PLAY_ENABLED` is explicitly true and the published tenant mapping and verified host-local player session permit access. Public coming-soon visibility is unchanged; no deployment, activation, live credential enrollment or real user data is covered by this receipt.

## History and boundaries

The [membership handler](../../services/tenant-site/src/t4bs-membership.js) uses the same [original accepted invitation claim](../../services/tenant-site/src/t4bs-player-claim.js) as current play authorization. It reads up to seven completed daily puzzle results, from the separately bound game database, and displays calendar dates, outcomes and scores. No browser-local or legacy unscoped progress is assigned to a person. It performs a fresh session and claim check after reading. Revocation or expiry during the database read, altered or replacement grants, foreign sessions, absent/shared storage and invalid records cannot reveal history. The route does not write game data, and returns a private no-store/noindex page.

The issuer offers the separate account handoff to the current invited player. It does not grant access from a waitlist entry, owner session or direct membership record alone. No live payment, messaging or external delivery occurs.

## Evidence

[PR 605](https://github.com/DuganLabs/public/pull/605) merged into main as `666e65159c65a5b1661ad5055d211118a4978f4f`. Exact PR [CI](https://github.com/DuganLabs/public/actions/runs/52351093979), [protected paths](https://github.com/DuganLabs/public/actions/runs/52351094168), and exact [main CI](https://github.com/DuganLabs/public/actions/runs/52352612157) passed, with release scope skipped. Local synthetic verification passed 31 combined source checks and seven compiled/browser checks against SHA256 `972576472CD62DB383B11AD251AD5A7024B80309B39E769AF44D87923D07869A`.

- [Source acceptance](../../services/tenant-site/test/t4bs-player-history.test.mjs): completed records, correct original player claim, isolated read-only storage, absent/shared/invalid storage, revocation during a read, replacement/altered grants.
- [Browser acceptance](../../services/tenant-site/test/t4bs-player-history-browser.mjs): responsive history at 390 pixels/dark and 1440 pixels/light, actual compiled Worker in a synthetic fixture.
- [Membership regression](../../services/tenant-site/test/t4bs-membership-access.test.mjs): original verified invitation and current authorization continue to govern game and account access.

This is a source and synthetic acceptance receipt, not certification of the hosted access configuration or an operational release.
