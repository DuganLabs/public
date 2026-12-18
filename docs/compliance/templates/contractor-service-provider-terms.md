---
template_id: contractor_service_provider_terms
version: f17-contractor-terms-v1
status: draft_pending_lawyer_review
lawyer_review_pending: true
regulations:
  - CCPA 1798.100(d)
  - CCPA 1798.140(ag)
  - 11 CCR 7051
  - TCPA 47 U.S.C. 227
---

# GreenPut Contractor & CCPA Service-Provider Terms (DRAFT — LAWYER REVIEW PENDING)

> **NOTICE:** This template is a non-binding engineering draft carrying `lawyer_review_pending: true`. Counsel must review and approve all terms before live contractor execution.

## 1. Scope & Service-Provider Designation (CCPA 1798.100(d), 1798.140(ag), 11 CCR 7051)

1.1. GreenPut ("Business") discloses consumer lead personal information to Contractor ("Service Provider") solely for the limited and specified business purpose of responding to the consumer's requested service inquiry.
1.2. Contractor is prohibited from:
- Selling or sharing consumer personal information received from GreenPut;
- Retaining, using, or disclosing consumer personal information for any purpose other than the specified business purpose, or outside the direct business relationship with GreenPut;
- Combining consumer personal information received from GreenPut with personal information received from other sources, except as expressly permitted under 11 CCR 7050(c).
1.3. Contractor shall comply with all applicable obligations under the CCPA/CPRA, provide the same level of privacy protection required of the Business, and notify GreenPut if Contractor can no longer meet its CCPA obligations.
1.4. GreenPut retains the right to take reasonable and appropriate steps to ensure Contractor uses personal information consistently with the Business's CCPA obligations and to stop and remediate unauthorized use.

## 2. TCPA, Revocations & Pre-Contact Gate (F9 / F10)

2.1. Contractor shall honor every consumer opt-out, STOP, unsubscribe, or consent revocation immediately upon notice from GreenPut or directly from the consumer, and shall propagate direct revocations back to GreenPut.
2.2. Before initiating any automated call or SMS, Contractor shall verify eligibility through GreenPut's pre-contact gate (F10: consent verification, quiet-hours check, and internal DNC check).
2.3. Contractor shall not contact any consumer on GreenPut's internal DNC or suppression list.

## 3. Data Subject Requests (F15) & Retention (F16)

3.1. Upon receipt of a GreenPut DSAR erasure or access notice, Contractor shall delete or export the consumer's personal information within the statutory window and record acknowledgment.
3.2. Contractor shall retain consumer personal information no longer than necessary for the specified purpose or applicable legal obligations.

## 4. Subprocessors & Clickwrap Acceptance

4.1. Contractor acknowledges GreenPut's versioned subprocessor registry (`docs/compliance/subprocessors.json`) and 30-day advance notice period for material changes.
4.2. Acceptance of version `f17-contractor-terms-v1` (including explicit TCPA gate and revocation acknowledgments) is required before GreenPut routes any leads to Contractor and is recorded in GreenPut's F11 compliance audit log.
