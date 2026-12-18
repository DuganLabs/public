---
template_id: gdpr_dpa_template
version: f17-dpa-v1
status: draft_pending_lawyer_review
lawyer_review_pending: true
regulations:
  - GDPR Art. 28
  - GDPR Art. 32
  - GDPR Art. 33
  - GDPR Art. 44-49
---

# GreenPut Data Processing Addendum — GDPR Art. 28 (DRAFT — LAWYER REVIEW PENDING)

> **NOTICE:** This template is a non-binding engineering draft carrying `lawyer_review_pending: true`. Counsel must review and approve all terms before execution.

## 1. Subject Matter, Duration, Nature and Purpose

Processing covers consumer lead inquiry routing, consent verification, booking confirmation, and compliance record-keeping as described in GreenPut's Record of Processing Activities (`docs/compliance/ropa.json`).

## 2. Processor Obligations (GDPR Art. 28(3))

- **Documented instructions:** Process personal data only on documented instructions from the Controller.
- **Confidentiality:** Ensure persons authorized to process personal data have committed themselves to confidentiality.
- **Security (Art. 32):** Implement appropriate technical and organizational measures (TLS in transit, encryption at rest, least-privilege access, audit logging).
- **Subprocessors (Art. 28(2)):** Maintain a versioned subprocessor list (`docs/compliance/subprocessors.json`) and provide at least 30 days' advance notice of additions or replacements so the other party may object.
- **Data subject rights:** Assist with GDPR Art. 15–22 requests (access, export, erasure, restriction, objection).
- **Personal data breach (Art. 33):** Notify without undue delay upon becoming aware of a personal data breach.
- **Deletion or return:** Delete or return all personal data upon termination, except where retention is required by law (e.g., TCPA 4-year consent-proof stubs).
- **Audits:** Make available all information necessary to demonstrate compliance with Art. 28.

## 3. International Transfers (Art. 44–49)

Cross-border transfers rely on applicable transfer mechanisms (Standard Contractual Clauses / Data Privacy Framework) executed with each listed vendor subprocessor.
