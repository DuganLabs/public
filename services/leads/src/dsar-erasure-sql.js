export const PSEUDONYM_PREFIX = 'erased:';

export const leadScrubFields = `email = '${PSEUDONYM_PREFIX}' || id,
  name = NULL, phone = NULL, zip = NULL, interest = NULL, ip_hash = NULL, user_agent = NULL, host = NULL,
  doi_nonce = NULL, doi_code_hash = NULL, doi_code_expires_at = NULL`;
