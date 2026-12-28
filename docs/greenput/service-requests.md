# HiPower service requests

The synthetic journey starts at `admin.hipowerinc.com/services`. The public site stays on its coming-soon page. This is an opt-in rehearsal with the mapped primary owner and an independently verified customer link. It does not enroll new users.

1. Review a published service and answer its qualifying questions. A qualified estimate links to a specific revision at `account.hipowerinc.com`. The link contains no answers or contact details. HiPower checks a separate host session before displaying the review.
2. Review the quote policy in **Your account**. Grant only first name and verified email. Confirm the answers and request-specific contact permission separately. A grant alone creates no request.
3. Choose a time, review it in the business time zone and confirm it. A time is not held during review. The booking rechecks the approved service, schedule, capacity, account, grant and consent before committing. A replaced offer requires new answers and a fresh decision. The prior receipt keeps its withdrawal control.
4. Compare the short reference on the receipt with the [operator schedule](job-schedule.md). Withdrawal stops request-specific contact and further online booking. It leaves a booked visit and existing business records intact.

## Independent controls

The switches below require the string `true` and are absent by default. This change configures none of them.

| Control | Additional scope |
| --- | --- |
| `HIPOWER_ESTIMATES_ENABLED` | Current workspace and approved publication mapping in `HIPOWER_SERVICE_RELEASES` |
| `HIPOWER_REQUESTS_ENABLED` | Verified linked account on the separate HiPower origin. New intake also needs an active domain, eligible estimate, current contractor terms, mapped operator and matching `HIPOWER_REQUEST_POLICY` |
| `HIPOWER_WORK_RECEIPT_ENABLED` | Recorded work and any supported invoice comparison for the exact job |
| `HIPOWER_PAYMENT_HISTORY_ENABLED` | Recorded job payments for the linked customer without processor identifiers or payment actions |
| `HIPOWER_REQUEST_SUMMARY_ENABLED` | A link and count under the connected business on the reviewed GreenPut account. Both account permissions and HiPower requests must be available |

The summary counts eligible requests without an appointment across history pages. It sends neither a referrer nor a session to HiPower. The GreenPut account API does not include the summary. Missing authority or an unavailable store suppresses it.

The offline tests use independent in-memory stores and synthetic authenticated sessions. They do not establish passkey enrollment, hosted readiness or live payment status. The booking requires the service and request schemas including migrations 052 and 059. Adding source and testing local schema compatibility does not apply a remote migration.
