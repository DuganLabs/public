-- greenput T15 (brief F13): no-sale/share flag persisted on leads in dl-leads.
-- Strictly additive. sale_share_opt_out = 1 when the submit carried a GPC signal (Sec-GPC: 1), the visitor's
-- shared-CMP choice had advertising or personalization off, or the address has a F14 sale/share opt-out.
-- sale_share_opt_out_source records why (gpc | cmp | preferences | gpc+cmp ...), never PII.
-- Routing stays unchanged until counsel rules on whether lead routing is a sale (F13 lawyer_review).

ALTER TABLE leads ADD COLUMN sale_share_opt_out INTEGER NOT NULL DEFAULT 0;
ALTER TABLE leads ADD COLUMN sale_share_opt_out_source TEXT;
