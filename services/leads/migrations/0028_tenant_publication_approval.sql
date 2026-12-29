-- An approval is valid only at the generation committed by the approval itself.
-- Any subsequent edit or publication change invalidates it atomically.
ALTER TABLE tenants ADD COLUMN approved_draft_generation INTEGER;
