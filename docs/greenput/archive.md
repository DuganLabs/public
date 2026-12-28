# WarrenMD reviewed archive scan foundation

The dormant archive adapter keeps each published article, its cited source and its separately reviewed scan distinct. It is reached through the existing canonical primary-owner administration gate at `https://admin.warrenmd.com/archive`. Correct a source or citation in the existing private `/publish/articles` editor; saving a draft cannot approve a scan.

Every scan requires the exact live listed article, source URL and non-empty citation, an independently reviewed private catalog entry with a current rights window, matching content-addressed image bytes, and an explicit primary-owner decision on that immutable publication. A correction, pause or restore supersedes approval atomically. Withdrawal can close a scan even if the catalog is unavailable. The cited article remains readable if the underlying editorial release allows it. A changed catalog upload or rights decision requires fresh review, not implicit reapproval from identical bytes.

Public article figures and generated archive shelves are reconstructed from the current approved catalog entries; public GET and HEAD recheck active publication and rights before returning bytes. Missing shelves retain 404 and only offer an existing generated timeline/article index. Private preview and decision routes use the existing host-scoped session, an explicit same-origin form, and no external requests. The adapter has no upload, external source fetching, account registration or provider action.

The adapter requires existing `TENANT_PUBLICATION_SITE` / `TENANT_LAUNCH_SITE` to identify WarrenMD, an explicit separate archive flag, approved private object-store binding and the append-only decision schema. None is activated or bound by this change; there are no real scans, rights assertions, migration applications or production switches. Operators must separately review factual attribution, reproduction rights, underlying images (including metadata), accessibility and release readiness. The independent reader and media engineering scope is distinct from final cleared-material review and physical/hosted acceptance. Preserve real reproduction rights, attribution, approved imports and actual release verification as explicit cross-cutting gates in T940102/T940103; T940205 remains the identity and applicable privacy gate. No material is cleared or approved by a synthetic test. The existing authored archive data register and proposed 24-month audit interval remain explicitly pending lawyer review; the append-only retention category has no automatic purge runner. This is not a rights determination or retention approval.

Synthetic acceptance uses generated geometric PNG pixels and in-memory SQLite migrations:

```sh
node --test libs/greenput/test/archive-media.test.mjs services/tenant-site/test/archive-publication.test.mjs
node --test services/tenant-site/test/archive-publication-browser.mjs
```

Set `TEST_COLLECTION_WORKER` to an exact local dry-run artifact to repeat the Worker and browser checks. No live resource is needed.

## Engineering acceptance receipt

Merged [#672](https://github.com/DuganLabs/public/pull/672) implements exact publication, source, citation, primary-owner decisions and private storage gates; [#695](https://github.com/DuganLabs/public/pull/695) adds final-read expiry, cache/catalog races, same-title and same-citation disambiguation, timeline removal, missing-review recovery and fresh transcription review despite identical bytes. Those source/browser tests use generated synthetic image data. A targeted native browser test now also follows the exact conflicting-source repair link, corrects only the article source, saves the private draft, publishes separately, then reviews and approves the scan. Rollback restores the source mismatch, closes the image URL, and preserves the cited article. The narrow touch case uses a synthetic map and the wide keyboard case a synthetic photograph; both assert the released category shelf, source link and native Tab focus geometry. Existing document proof is retained; existing broader compiled portfolio evidence is retained rather than repeating it. Real media-rights clearance, approved factual imports and actual owner pre-release review remain mandatory.
