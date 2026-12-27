# VIZIUM — authenticated regression checklist

**Status 2026-10-03:** production backend regression completed on SHA `9f0c4b1`; the discovered client project-creation authorization defect was fixed, deployed and rechecked. Interactive OTP/browser journeys remain PARTIAL and require manual acceptance.
**When to run:** after legal-document deploy D, with a separate owner go-ahead.
**Canonical facts for counsel (S3, Telegram, Privacy gaps):** [`RKN_FILING_PACK.md`](RKN_FILING_PACK.md).
**Launch sequence:** [`LAUNCH_EXECUTION_PLAN.md`](LAUNCH_EXECUTION_PLAN.md) stream E.

This file is an executable checklist, not a completed test report and not a legal opinion.
Do not treat Program 5 IDOR PASS, typecheck, or public SEO probes as a substitute.

---

## 0. Stop conditions

Stop the session and do not continue remaining cases if any of these is confirmed:

1. New Critical, High, or Medium security defect.
2. Data or files visible across tenants / studios / users who must not see them.
3. Authentication or authorization bypass.
4. Private Storage object reachable without a valid signed URL.
5. Personal data sent to a recipient not declared for that event (wrong Telegram chat, wrong mailbox, public log).
6. Published Privacy/Terms/consent version on the live site does not match `services/legalConfig.ts`.
7. Test rows cannot be told apart from real work, or a real client account is about to be used.

On stop: record the case id, SHA, time (Europe/Moscow), and a sanitized error fragment. Do not dump tokens, OTP codes, emails, phones, UUIDs, or file bodies into git.

---

## 1. Preparation (owner go-ahead required)

Do not start OTP, SMTP, or Telegram until the owner has approved this session in writing (local dossier).

| Item | Rule |
|---|---|
| Accounts | Separate **synthetic** accounts: platform ADMIN, DESIGNER (solo), CLIENT, plus studio ORG_DIRECTOR, LEAD_DESIGNER, EMPLOYEE, and a second-studio CLIENT. Do not use real client data. Slot 2 (owner test) and slot 6 (developer/spouse) are not default regression actors unless the owner names them. |
| Data | Test project address and names must be clearly fake (agreed prefix, for example `REGTEST-`). No scans of real passports, contracts, or photos of dwellings. |
| Browsers | One current Chrome desktop and one mobile viewport (or a second browser). Record versions in the local protocol. |
| SHA | Record live production SHA and UI bundle **before** the first login. Expected after D: the SHA of the legal-document deploy, not an older UI. |
| Legal versions | Record `CURRENT_POLICY_VERSION`, Terms, and consent versions from the live legal pages. Must equal `services/legalConfig.ts`. |
| Backup | Confirm last nightly backup status without opening archives. Rollback of UI is the **unverified** procedure in [`DR.md`](DR.md). Do not restore the database over production. |
| Isolation | Keep a local table of synthetic account labels (not emails) vs role. Tag projects with the agreed prefix. |
| Telegram | Product and inbound cases are **BLOCKED** until stream B is decided **and** the owner separately allows a live send. Until then the result is BLOCKED, not PASS and not SKIP |
| SMTP | Login OTP to an owner-controlled mailbox is the auth case (P02), not a cross-border mail test. Any other SMTP case is **BLOCKED** until stream C. BLOCKED is not PASS |

Journals that **must not** be deleted as part of cleanup: `consent_logs`, `legal_documents`, `legal_log` (historical), deletion-archive manifests, encrypted S3 backups under Object Lock. `telegram_dispatch_log` is an operational log; do not purge it during the session without counsel.

---

## 2. Evidence rules (every case)

| Field | Rule |
|---|---|
| Expected | Stated in the case row |
| Minimum proof | Dated PASS/FAIL in the local protocol + production SHA. Screenshot only in the owner dossier, never in git |
| Not in git | Email, phone, OTP, JWT, webhook secret, chat_id, user UUID, project UUID, file names of real people, screenshot files |
| PASS | Observed result matches Expected, and the case was allowed to run. BLOCKED and SKIP are not PASS |
| FAIL | Mismatch on a case that was allowed to run. If the FAIL column says launch blocker, treat as Program 12 blocker |
| BLOCKED | Dependency not cleared (stream B, stream C, or missing owner go-ahead). Do not record PASS |
| Cleanup | After the suite (or on abort): remove synthetic projects/files where product deletion allows it; do not DELETE `consent_logs`; do not request production DB wipe |

---

## 3. Positive cases

Run only with synthetic actors. Skip gated rows.

| ID | Case | Expected | Proof | Launch blocker if FAIL | Cleanup |
|---|---|---|---|---|---|
| P01 | New synthetic registration + legal checkboxes | Account created; current legal versions recorded | PASS/FAIL + version strings | Yes | Keep account until suite end |
| P02 | OTP + CAPTCHA on login | CAPTCHA required; wrong CAPTCHA denied; correct OTP enters | PASS/FAIL; no OTP codes in git | Yes | — |
| P03 | Session stays across reload; logout ends it | After logout, project URL requires login | PASS/FAIL | Yes | — |
| P04 | ADMIN dashboard | Sees moderation/support surfaces; does not act as a normal project participant | PASS/FAIL | Yes | — |
| P05 | DESIGNER creates `REGTEST-` project | Project visible to that designer only | PASS/FAIL | Yes | Delete project at end if product allows |
| P06 | Invite synthetic CLIENT | Client sees only assigned project | PASS/FAIL | Yes | — |
| P07 | Upload allowed file; signed preview; download | File listed; preview via signed URL | PASS/FAIL without file body | Yes | Delete file via product if allowed |
| P08 | Client questionnaire submit | Answers stored; designer can open | PASS/FAIL | Yes | — |
| P09 | Project chat + comment (no Telegram) | Message/comment visible to participants | PASS/FAIL; do not paste message text into git | Yes | — |
| P10 | Client file decision | Status changes; designer sees it | PASS/FAIL | Yes | — |
| P11 | Studio create + invite EMPLOYEE / LEAD_DESIGNER | Org roles work; tab permissions hold | PASS/FAIL | Yes (studio is in launch scope) | Cancel/delete studio only via product |
| P12 | Studio deletion request then cancel | Request visible; cancel restores access | PASS/FAIL | Yes | Do not finalize live studio delete in this suite unless owner names a disposable studio |
| P13 | Authenticated support thread | User and admin can exchange in-app; guest path unchanged | PASS/FAIL | Yes | — |
| P14 | Reconsent / current legal pages | After D, new version shown and accepted; fingerprint matches | PASS/FAIL + version | Yes | Consent row is append-only |
| P15 | Designer deletion request (project), then reject | Request pending; reject keeps data | PASS/FAIL | Yes | Do not approve destructive delete of needed test data |
| P16 | Telegram product or inbound events | **BLOCKED** until stream B is decided and the owner allows a live send. If both are true: only owner/developer chats | BLOCKED, or PASS/FAIL if unblocked | Yes if unblocked and FAIL | Do not screenshot chat_id. Do not delete Object Lock backups |
| P17 | SMTP other than the login OTP in P02 | **BLOCKED** until stream C. P02 may use an owner mailbox and is an auth test, not this case | BLOCKED, or PASS/FAIL if unblocked | If unblocked and FAIL: Yes | — |

---

## 4. Negative cases

| ID | Case | Expected | Proof | Launch blocker if FAIL |
|---|---|---|---|---|
| N01 | User A opens user B project URL | Denied (empty or 403/404), no files | PASS/FAIL | Yes |
| N02 | Studio 1 member opens studio 2 project | Denied | PASS/FAIL | Yes |
| N03 | Logged-out fetch of private REST/Storage | 401/empty; Storage public URL denied | PASS/FAIL | Yes |
| N04 | CLIENT hits designer-only control | Hidden in UI **and** rejected by API/RLS | PASS/FAIL | Yes |
| N05 | After logout, reuse old tab | Session unusable | PASS/FAIL | Yes |
| N06 | OTP replay / second login with same code | Denied | PASS/FAIL | Yes |
| N07 | Rapid OTP/CAPTCHA | Rate limit (429 or equivalent) | PASS/FAIL | Yes |
| N08 | Disallowed MIME or oversize upload | Rejected | PASS/FAIL | Yes |
| N09 | Signed URL from user A used as user B / logged out | Denied or expired | PASS/FAIL | Yes |
| N10 | Guest support cannot read another guest thread | Denied | PASS/FAIL | Yes |
| N11 | `telegram-webhook` without secret | 401 `invalid_webhook_secret` before business work | PASS/FAIL (may reuse Program 6 evidence if still valid on this SHA) | Yes |
| N12 | Repeat `SEND_NOTIFICATION` / `claim_telegram_dispatch` | **BLOCKED** until P16 is allowed. If allowed: second claim `already_sent` or `in_flight` | BLOCKED or PASS/FAIL | Yes if unblocked and FAIL |
| N13 | Repeat in-app notify for the same entity, accounts **without** a Telegram binding | Idempotent; no duplicate side effect beyond `already_sent`. If a binding exists, do not run: that would be P16 and stays BLOCKED | PASS/FAIL | Yes |

---

## 5. Order

1. Preparation sign-off.
2. P01–P03, N03, N05–N07 (auth).
3. P04–P10, N01, N04, N08–N09 (project/files).
4. P11–P12, N02 (studio).
5. P13, N10 (support).
6. P14 (legal).
7. P15.
8. N11.
9. P16 / N12 stay BLOCKED until stream B and a separate owner go-ahead.
10. P17 stays BLOCKED until stream C.
11. Cleanup synthetic **projects/files** only. Do not delete `consent_logs`, `legal_documents`, or `legal_log`. Do not expect Object Lock backups to disappear. Stop if cleanup would touch those journals or S3.

---

## 6. Protocol template (local dossier only)

Copy by hand. Do not commit filled protocols.

- Date / Moscow time / operator
- Production SHA / bundle
- Legal versions
- Owner go-ahead recorded (yes/no)
- Telegram authorized (yes/no)
- SMTP extra authorized (yes/no)
- Case id / PASS / FAIL / SKIP / notes without identifiers
- Stop condition hit?
- Cleanup done?

Git may later record only: date, SHA, counts of PASS/FAIL/SKIP, and that no stop condition fired.
