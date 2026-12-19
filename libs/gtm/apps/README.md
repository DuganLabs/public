# Per-app overrides (opted-in apps only)

One file per app that opts into GTM: `libs/gtm/apps/<app>.json`, where `<app>` is the app's folder name under `apps/`.

**No live site is opted in.** This directory holds no override today, so the generator produces no container for any of the 11 live sites and GTM stays off everywhere. Opting an app in is a separate, explicit change (its `content.json` `loader.gtm` config, brief F21) and is not part of T21.

An override is generated only when it sets `"optIn": true`. See the README one level up for the file format and `test/fixtures/apps/` for examples.
