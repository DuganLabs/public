-- Explicit choices in the GreenPut account. No page views, copies of
-- articles, email addresses, click history, provider links or consent.
CREATE TABLE IF NOT EXISTS consumer_reader_choices (
  id TEXT NOT NULL PRIMARY KEY,
  consumer_id TEXT NOT NULL REFERENCES consumer_accounts(id) ON DELETE CASCADE,
  site_id TEXT NOT NULL CHECK (site_id IN ('boxsized','visitnorthwood','warrendugan','warrenmd')),
  kind TEXT NOT NULL CHECK (kind IN ('follow','save')),
  slug TEXT NOT NULL DEFAULT '',
  CHECK ((kind='follow' AND slug='') OR
         (kind='save' AND length(slug) BETWEEN 1 AND 72 AND slug NOT GLOB '*[^a-z0-9-]*'
          AND slug NOT LIKE '-%' AND slug NOT LIKE '%-' AND slug NOT LIKE '%--%')),
  UNIQUE (consumer_id, kind, site_id, slug)
);
