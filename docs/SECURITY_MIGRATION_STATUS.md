# Telegram / browser SEND_NOTIFICATION — security migration status

Source of truth for closed Waves. Do not re-run FINAL PASS / CLOSED live probes without a concrete reason (regression, NEEDS RE-VERIFY, or a new Wave that changes that subsystem).

Last updated: 2026-09-17 after **FINAL GENERIC CLEANUP FINAL PASS / CLOSED**. Waves 1–4A2 stay FINAL PASS / CLOSED. Media Phase 2A/2B stay FINAL PASS. Wave 4B1 stays FINAL PASS / CLOSED. Wave 4B2 stays FINAL PASS / CLOSED. Wave 4C1 stays FINAL PASS / CLOSED (not NEEDS RE-VERIFY). Wave 4C2 stays FINAL PASS / CLOSED (not NEEDS RE-VERIFY). Wave 4D stays FINAL PASS / CLOSED.

Live production at last Telegram-wave verify:

- SHA: `e092eac` (UI includes FINAL GENERIC CLEANUP; 4D moderation semantics unchanged)
- bundle: `index-CtEQbA8g.js` (client graph already omitted dead helpers; hash unchanged)
- deploy: [35240203565](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35240203565)

That SHA and bundle are the 2026-09-17 wave snapshot, not the current UI release. Later deploys, including `bedb644cf165bac6f6dbe63933817289ac1f05b1`, did not expand Telegram payloads. Current production evidence is in [`docs/PRELAUNCH_AUDIT_STATUS.md`](PRELAUNCH_AUDIT_STATUS.md).

Remaining generic browser `SEND_NOTIFICATION`:

- **0**

Remaining generic product callers:

- **0**

`SEND_NOTIFICATION` remains INTERNAL service_role-only transport for existing narrow Edges. User-JWT authorization is removed.

---

## Closed Waves

| Wave | Status | Commit | Production SHA | Deploy |
|---|---|---|---|---|
| Containment (webhook secret / isolate handler) | CLOSED | `0fe5c47`, `921e876`, `95ce607` | superseded by later SHA | prior Deploy UI |
| 1 chat | CLOSED | `f975b1c` | superseded | prior Deploy UI |
| 2 support | CLOSED | `0260435` | superseded | prior Deploy UI |
| 3A files / comments / decisions | FINAL PASS | `aa5a163` | superseded | prior Deploy UI |
| 3B questionnaire / stage | FINAL PASS | `e28b6b4` + `8cade15` + `80c3f4e` | `80c3f4e` at 3B verify; now live under `7431a51` | [35175654488](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35175654488) (payload fix) |
| 4A1 project assignment | FINAL PASS | `2de1516` | superseded live SHA `7431a51`; 4A1 semantics unchanged | [35178934499](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35178934499) |
| 4A2 registration | FINAL PASS | `7431a51` | `7431a51` | [35181296391](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35181296391) |
| 4B1 deletion request FILED/RESOLVED | FINAL PASS / CLOSED | `af47fbc` | `af47fbc` at 4B1 verify; now live under `1874d65` | [35199405403](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35199405403) |
| 4B2 self account deletion | FINAL PASS / CLOSED | `1874d65` | `1874d65` at 4B2 verify; now live under `337e5aa` | [35209423675](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35209423675) |
| 4C1 studio create / invites | FINAL PASS / CLOSED | `337e5aa` | `337e5aa` at 4C1 verify; now live under `fb25290` | [35224263382](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35224263382) |
| 4C2 studio deletion lifecycle | FINAL PASS / CLOSED | `b72e991` | `fb25290` at 4C2 verify; now live under `811106f` | [35230560521](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35230560521) |
| 4D chat moderation | FINAL PASS / CLOSED | `811106f` | `811106f` at 4D verify; now live under `e092eac` | [35233731749](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35233731749) |
| FINAL GENERIC CLEANUP | FINAL PASS / CLOSED | `9504298` + `4682c35` + `e092eac` | `e092eac` | [35240203565](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35240203565) |

4A2 did not change 4A1 assignment semantics (`notify-project-assigned`, `assignment_notify_version`, recipient resolution). 4A1 stays FINAL PASS (not NEEDS RE-VERIFY). Chat/support/file/questionnaire/stage stay CLOSED / FINAL PASS. Wave 4B1 does not change those semantics. Wave 4B2 does not change 4B1 FILED/RESOLVED semantics. Media 2A/2B stay FINAL PASS (not NEEDS RE-VERIFY). Wave 4C1 does not change 4A2 registration semantics (`notify-registration`, snapshot targets, REGISTER-only). 4A2 stays FINAL PASS (not NEEDS RE-VERIFY). Wave 4C1 does not change Wave 4B2 self-delete semantics. Wave 4C2 does not change 4C1 create/invite marker/RPC/Edge semantics. 4C1 stays FINAL PASS (not NEEDS RE-VERIFY). Wave 4D does not change 4C2 deletion semantics, Wave 1 chat notify, or Wave 2 support notify. 4C2 stays FINAL PASS (not NEEDS RE-VERIFY). FINAL GENERIC CLEANUP does not change Wave 1/2 payload contracts or Wave 4D moderation Edge `{ message_id }` / `CHAT_MODERATION_ALERT`. 4D stays FINAL PASS (not NEEDS RE-VERIFY).

---

## WAVE 4A2 — FINAL PASS

Architecture:

- Internal table `registration_notify_targets` (no email / name / phone / Telegram text)
- `profiles` AFTER INSERT snapshot (SECURITY DEFINER, SQL-only, no Telegram/HTTP)
- Eligible roles: `CLIENT`, `DESIGNER` only (AFTER INSERT sees sanitized role from BEFORE INSERT `protect_profile_insert_role`)
- One `REGISTRATION_ADMIN` target per profile (admin broadcast via existing sentinel `00000000-0000-0000-0000-000000000001`)
- `DESIGNER_CLIENT_JOINED` targets only for CLIENT: one per matching project at INSERT time
  - match A: `projects.client_id = NEW.id`
  - match B: `client_id IS NULL` AND normalized email match
  - explicit `client_id` to another user does not fall back to email
- No historical backfill; re-run migration does not INSERT existing profiles
- One browser-facing Edge: `notify-registration`, payload exact `{}`
- Legitimate callers: `CLIENT` or `DESIGNER`; joined is an internal sub-event, not a separate browser command
- Auth REGISTER calls `requestRegistrationTelegramNotify()` after profile ensure, including Auth vs App insert race
- LOGIN does not call the endpoint
- Removed browser helpers: `notifyRegistration`, `notifyDesignerClientJoined`

Migration: `supabase/migrations/20260917140000_registration_notify.sql`

MIGRATION RE-RUN SAFE = YES

Functional commit: `7431a51` Move registration Telegram notifications server-side

Push range: `2de1516..7431a51` (docs ledger `2e34952` + 4A2)

### Live verification (no send, no mutations)

PASS:

- deploy success; selftest `WAVE4A2_REGISTRATION_NOTIFY_SELFTEST_OK`
- Edge sync `ok notify-registration`
- UI bundle `index-DntKbNoG.js`
- old helpers `notifyRegistration` = 0, `notifyDesignerClientJoined` = 0
- `notify-registration` = 1
- extra role|user_id|email|designer_id|message / array / null → 400 `invalid_payload`
- `{}` no JWT → 401 `unauthorized`
- authenticated historical CLIENT `{}` → 409 `no_notifiable_registration` (not 403)
- table live; RLS on; 0 browser policies; no GRANT to anon/authenticated
- AFTER INSERT trigger live
- historical profiles were not backfilled (all existing profiles have 0 targets)
- target aggregate: total = 0 (no `REGISTRATION_ADMIN` / `DESIGNER_CLIENT_JOINED` rows)
- Telegram sends = 0
- SMTP sends = 0
- DB mutations during verification = 0
- 409 is returned before claim/send; no target row and no `telegram_dispatch_log` row from this probe

### NOT RUN

- actual new-registration happy path — intentionally not creating an account

This NOT RUN item does not block 4A2 FINAL PASS.

---

## WAVE 4B1 — Deletion request lifecycle — FINAL PASS / CLOSED

Scope: `notifyDeletionRequestFiled` / `notifyDeletionRequestResolved` only. **Not** `notifyAccountDeletion` / `terminate_own_account` (Wave 4B2).

Architecture:

- Two browser-facing Edges, payload exact `{ deletion_request_id }`
- `notify-deletion-request-filed`: actor = `requester_id` AND platform DESIGNER AND `request_kind` in `designer_client|designer_project` AND `status=pending`. Dead `self` path → 403 (no new Telegram behavior).
- Recipients: admin sentinel `00000000-0000-0000-0000-000000000001` + `user_id` when it differs from requester (same as previous designer UI).
- `notify-deletion-request-resolved`: platform ADMIN only; DB status must be `approved` or `rejected` (pending → 409 `no_notifiable_resolution`). Recipients: admin sentinel + `user_id` + `requester_id` (skip null/dup).
- Title/body from DB kind/status + optional `projects.name` (or archive `display_name` after project delete). **`deletion_requests.reason` is not included** (privacy/minimization).
- Idempotency: `DELETION_REQUEST_FILED` / `DELETION_REQUEST_RESOLVED_APPROVED` / `DELETION_REQUEST_RESOLVED_REJECTED`, `entity_id=request.id`
- Terminal status lock: pending → approved XOR rejected; same-status updates allowed; no approved↔rejected or back to pending
- Approve order: archive/delete success → status `approved` → fire-and-forget resolved notify (Edge never sees pending)
- Reject order: status `rejected` → fire-and-forget notify
- Historical seed: existing request ids SENT for FILED (admin + applicable target) and terminal RESOLVED_* (admin + stored user/requester uuids). `ON CONFLICT DO NOTHING`. No Telegram during seed.

Migration: `supabase/migrations/20260918120000_deletion_request_notify.sql`

MIGRATION RE-RUN SAFE = YES

Selftest: `scripts/wave4b1-deletion-request-notify-selftest.sql` (TEMP + rollback)

Functional commit: `af47fbc` Move deletion request Telegram notifications server-side

Push range: `437a50b..af47fbc` (docs `0016ed5` + `86e9a2f` + 4B1)

Removed browser helpers: `notifyDeletionRequestFiled`, `notifyDeletionRequestResolved`

### Live verification (no send, no mutations)

PASS:

- deploy success; checkout / frontend build / legal fingerprint / UI publish
- migration `20260918120000_deletion_request_notify.sql` applied
- selftest `WAVE4B1_DELETION_REQUEST_NOTIFY_SELFTEST_OK`
- trigger `deletion_requests_protect_status` BEFORE UPDATE live; function allows pending→approved/rejected and same-status; blocks terminal flips / back to pending
- Edge sync `ok notify-deletion-request-filed` and `ok notify-deletion-request-resolved`
- live bundle `index-xLgb37g6.js`; source helpers `notifyDeletionRequestFiled` = 0, `notifyDeletionRequestResolved` = 0; live bundle Edge names = 1 each
- deployed Edges do not read `deletion_requests.reason`
- FILED: no JWT → 401; `{}` / extra `reason` / bad uuid → 400; unknown uuid + authorized JWT → 404
- RESOLVED: no JWT → 401; `{}` / extra `approved` / bad uuid → 400; non-admin JWT → 403; unknown uuid + admin JWT → 404
- production `deletion_requests` count = 0, so seed aggregates are 0/0/0/0 (FILED admin / FILED user / RESOLVED_APPROVED / RESOLVED_REJECTED); equals request count; re-run `ON CONFLICT DO NOTHING` cannot increase
- Telegram sends caused by verification = 0
- SMTP not used
- business DB mutations caused by verification = 0 (`deletion_requests` 0, archives 0, dispatch sent/pending counts unchanged)

### NOT RUN

- FILED historical `already_sent` — no existing deletion request rows
- RESOLVED historical `already_sent` — no terminal request rows
- RESOLVED pending → 409 — no pending request rows
- happy-path file/approve/reject — intentionally not creating or resolving a request

These NOT RUN items do not block 4B1 FINAL PASS.

Self-account deletion is Wave 4B2 below (FINAL PASS / CLOSED). Studio and moderation remain generic.

---

## WAVE 4B2 — Self account deletion — FINAL PASS / CLOSED

Scope: ProfileModal self-delete, `terminateOwnAccount`, `terminate_own_account`, Edge `terminate-own-account`, `ACCOUNT_DELETION` Telegram. **Not** Wave 4B1, studio, moderation, legal/RKN, media. Admin `delete_user_securely` semantics unchanged except shared private cleanup helper.

Architecture:

- Browser: local confirmation `УДАЛИТЬ` → `purgeUserStorage` (unchanged best-effort) → Edge `{ confirmation: "УДАЛИТЬ" }` → on HTTP 200 logout
- Browser does **not** send role / userId / recipient / title / message / reason / event type
- `notifyAccountDeletion` removed
- Edge authenticates JWT via `admin.auth.getUser` (same as other notify Edges), loads `profiles.id, role` only
- Allowed roles: `CLIENT` | `DESIGNER` | `ADMIN`
- Service-role client: `account_deletion_notify_targets` insert/load (`ON CONFLICT` unique `actor_user_id`, no role overwrite)
- User-scoped client (incoming Authorization JWT + anon key): `terminate_own_account_with_notify_target(p_confirmation, p_notify_target_id)`
- Wrapper verifies `auth.uid()` owns `target.actor_user_id`, confirmation exact, `completed_at IS NULL`, then in **one transaction**: audit insert, best-effort `deletion_requests`, `delete_user_internal(uid)`, `UPDATE completed_at = now()`
- Target has **no FK** to profiles/auth.users, so `completed_at` survives hard delete
- Telegram **after** RPC commit, non-blocking: `ACCOUNT_DELETION` / `entity_id = target.id` / admin sentinel `00000000-0000-0000-0000-000000000001`
- Server copy only: category `DELETION`, title `Удаление аккаунта`, message `Запрос на удаление аккаунта.` + `Роль: {Клиент|Дизайнер|Администратор}`
- claimAndSend `sent` / `already_sent` / `failed` all return deletion success
- `delete_user_securely` keeps ADMIN session guard; both wrappers call private `delete_user_internal` (files, unreferenced deletion_requests, support_messages, messages, profiles, auth.users). A deletion_request already referenced by `deletion_archives` is detached and kept, so archive history is not rewritten
- EXECUTE on `delete_user_internal` revoked from `public`/`anon`/`authenticated` and granted to `service_role`
- EXECUTE on deprecated `terminate_own_account(text)` revoked from `public`/`anon`/`authenticated` so PostgREST cannot bypass the target/dispatch architecture
- Storage purge remains browser-side (known caveat: purge can succeed while account delete fails)
- Accepted residual: RPC may commit and the HTTP response may be lost; UI can show timeout although the account was deleted. No retry token.

Migration: `supabase/migrations/20260918140000_account_deletion_notify.sql`

MIGRATION RE-RUN SAFE = YES

Functional commit: `1874d65` Move self account deletion to secure server flow

Push range: `af47fbc..1874d65` (docs `759d291` + 4B2)

Removed browser helper: `notifyAccountDeletion`

### Live verification (no send, no account delete)

PASS:

- deploy success; checkout / frontend build / legal fingerprint (`Отпечаток документов совпадает`) / UI publish
- migration `20260918140000_account_deletion_notify.sql` applied
- selftest `WAVE4B2_ACCOUNT_DELETION_SELFTEST_OK` on production `supabase-db` (TEMP + rollback; live helper/trigger/grant checks; no `auth.users` mutation; no Telegram)
- Edge sync `ok terminate-own-account`
- live bundle `index-D30LPYHU.js`; `notifyAccountDeletion` = 0, `notifyDeletionRequestFiled` = 0, `notifyDeletionRequestResolved` = 0; `terminate-own-account` = 1
- no JWT + `{ confirmation: "УДАЛИТЬ" }` → 401 `unauthorized` (confirmation checked, then missing JWT; no snapshot)
- `{}` / extra `role` / extra `userId` / extra `message` / wrong confirmation / empty confirmation → 400 `invalid_payload`
- confirmation is validated **before** Authorization / target insert, so a wrong confirmation cannot create a target even with a JWT
- production selftest: RLS on; no anon/authenticated table GRANT; `delete_user_internal` and old `terminate_own_account` have no client EXECUTE; wrapper EXECUTE is authenticated-only; ADMIN guard still in `delete_user_securely`; six-step internal cleanup; protect trigger blocks DELETE / actor-role rewrite / completed retag; public target count unchanged after the test transaction
- Telegram sends caused by verification = 0
- SMTP not used
- valid `УДАЛИТЬ` with a real account was not sent

### NOT RUN

- Authenticated wrong-confirmation HTTP with a live user JWT — production browser had no session. Same 400 branch as unauthenticated wrong confirmation (payload before JWT). Post-deploy SQL aggregates were not re-read because VPS SSH was closed after deploy.
- Post-deploy interactive `psql` dump of function bodies — covered by deploy-time production selftest instead
- Post-delete JWT retry / `already_deleted` — requires a real deleted auth user
- Happy-path real hard-delete with valid `УДАЛИТЬ`

These NOT RUN items do not block 4B2 FINAL PASS. Ledger must keep saying real hard-delete happy path NOT RUN.

Studio and moderation remain generic. Do not mark them migrated.

---

## WAVE 4A1 — FINAL PASS

- Edge: `notify-project-assigned`, payload exact `{ project_id }`
- Auth: project `designer_id` or platform ADMIN (same as `invite-client`)
- Recipient: `client_id` if set, else normalized `client_email` → profile; client only; self-skip
- Gate: `projects.assignment_notify_version > 0`; historical rows stay 0
- Event: `PROJECT_ASSIGNED_V{n}` / `entity_id = project.id`
- SMTP `invite-client` unchanged and independent
- Removed from browser: `notifyRegisteredClientByEmail`, `notifyProjectAssigned`, profile-by-email Telegram routing

### Live verification (no send, no mutations)

PASS:

- migration + trigger live; selftest `WAVE4A1_ASSIGNMENT_TRIGGER_SELFTEST_OK`
- Edge sync `ok notify-project-assigned`
- UI bundle `index-DfU6h9wn.js`; old assignment helper strings = 0
- `{}` / extra email|userId|message / bad uuid → 400 `invalid_payload`
- valid payload, no JWT → 401
- DESIGNER `/auth/v1/user` → 200
- unknown UUID → 404 `not_found`
- accessible project `assignment_notify_version = 0` → 409 `no_notifiable_assignment`; version unchanged after
- Telegram sends = 0
- SMTP sends = 0
- DB mutations = 0

### NOT RUN

- CLIENT / wrong-actor 403 — no safe existing CLIENT JWT
- authorized `already_sent` 200 — no existing `PROJECT_ASSIGNED_V*` SENT row for a current version (and `telegram_dispatch_log` is not client-readable)
- FILE wrong-actor (Wave 3A leftover) — production had no suitable custom/client-file rows; not a 4A1 defect

These NOT RUN items do not block 4A1 FINAL PASS.

---

## Media performance fixes

Not a security Wave. Closed Waves 1–4A2 stay FINAL PASS / CLOSED (no NEEDS RE-VERIFY).

**Phase 2A (production verify 2026-09-17)**

- Commit: `370ad82` Cache project media signed URLs in session
- Deploy: [35186120532](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35186120532) success (build + UI publish)
- Production SHA: `370ad82`
- Live bundle: `index-CiVnm9zA.js`
- Session signed URL cache: in-memory `bucket/path`, TTL 3600s, 5 min refresh buffer, in-flight dedupe
- Auth-boundary clear: `SIGNED_OUT` / `TOKEN_REFRESH_ERROR` / user id change via `subscribeToAuthChanges` + `clearStoredAuthSession`; epoch guard on late in-flight writes
- Network tab-return (VISUALIZATIONS): no new `createSignedUrl`; no new object GET; same signed URL fingerprint; previews already complete
- Viewer reopen: no new sign; no new object GET; 3024×4032 image displayed immediately (HTTP/memory reuse)
- DRAWINGS: no files in the tested project; opening empty DRAWINGS and returning did not add sign requests. Same cache module as VISUALIZATIONS.
- visibilitychange: leave/return browser tab → 0 new sign requests
- First-load still original objects (representative frame 3024×4032 PNG). Cross-origin Resource Timing hid byte sizes; first img resource ~1.9s. Repeat-load transferred size: 0 new storage GETs (not 304).

**Phase 2B (FINAL PASS 2026-09-17)**

- Functional commit: `437a50b` Add thumbnails for project media previews
- Deploy: [35190301055](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35190301055) success
- Production SHA: `437a50b`
- Live bundle: `index-Bea-P8dU.js`
- Real intended VISUALIZATIONS upload via normal UI (no dummy file, no F5)
- Returned card had thumbnail immediately (`thumbnailStoragePath` present)
- Same files row: `thumbnail_storage_path` set; `approval_status` still pending; `approval_status_version` 0 (thumbnail update did not bump it)
- Storage: original + thumbs/ object both exist
- Source JPEG 1200×1400 (~520 KB) → WebP thumb 600×700 (~43 KB), long edge 700, smaller than original, no upscale
- Grid/filmstrip requested thumbnail object; viewer full-size used original 1200×1400
- Viewer close→reopen: no new sign, no original redownload (Phase 2A cache)
- VISUALIZATIONS → DRAWINGS → VISUALIZATIONS: no new thumbnail sign/redownload
- Wave 3A: one legitimate `notify-files-uploaded` for the original upload batch; thumbnail-specific Telegram intents = 0
- New objects Cache-Control `max-age=31536000` (original + thumb)
- No historical backfill; approval/comments/deletion not exercised
- Wave 3A remains CLOSED (no NEEDS RE-VERIFY)
- Status: FINAL PASS

---

## WAVE 4C1 — Studio create / invites — FINAL PASS / CLOSED

Scope: `notifyStudioCreated` / `notifyStudioInviteSent` / `notifyStudioInviteAccepted` only. **Not** studio deletion (Wave 4C2).

Architecture:

- Server-marked `activity_logs.details.telegram_event_version = 1` on **new** mutations only. Historical logs are not backfilled and cannot notify (equivalent of version=0). Authenticated INSERT cannot set the marker (RLS WITH CHECK `COALESCE(details->>'telegram_event_version','') = ''`). SECURITY DEFINER RPCs/triggers mint markers. No client UPDATE/DELETE on `activity_logs`.
- Dispatch identity: `activity_logs.id`. Resend writes a new `SEND_ORG_INVITE` row. One marked `CREATE_ORGANIZATION` per org (`activity_logs_marked_create_org_uidx`). One marked `ACCEPT_INVITE` per invite.
- Invite send/resend: RPC only. Direct authenticated INSERT/UPDATE on `invites` is revoked. DELETE (revoke) and column SELECT remain. Browser keeps the raw token and sends only `token_hash`.
- Accept: BEFORE INSERT trigger consumes invite/membership; AFTER INSERT trigger writes the marked event after `profiles.id` exists. RPC `accept_invite` writes the same helper. Unique index + `unique_violation` reuse = one marked event.
- Accept Telegram recipient and studio name are snapshotted at mutation time (`telegram_recipient_user_id`, `studio_name`). Edge does not re-derive current director/name. Null recipient (no director at accept) skips send forever.
- SEND/CREATE recipients are `activity_logs.user_id` (inviter / creator). SEND also snapshots `studio_name` + `role` so retry works after invite revoke.
- Three Edges:
  - `notify-studio-created` exact `{ organization_id }`
  - `notify-studio-invite-sent` exact `{ event_id }`
  - `notify-studio-invite-accepted` exact `{}` (latest 20 marked events for `auth.uid()`)
- No admin sentinel. No browser userId, studioName, role, email, or message.
- Registration: `requestStudioInviteAcceptedTelegramNotify()` is an independent fire-and-forget `{}` next to Wave 4A2 `requestRegistrationTelegramNotify()` on REGISTER. Wave 4A2 payload, snapshot table, eligible roles, and LOGIN skip are unchanged (not NEEDS RE-VERIFY).
- Telegram failure does not roll back create / invite / accept.
- Wave 4C2 helpers and deletion RPCs are unchanged.

Migration: `supabase/migrations/20260918160000_studio_create_invite_notify.sql`

MIGRATION RE-RUN SAFE = YES

Selftest: `scripts/wave4c1-studio-notify-selftest.sql` (TEMP + rollback)

Functional commit: `337e5aa` Move studio create and invite Telegram notifications server-side

Push range: `1874d65..337e5aa` (docs `b9875c6` + 4C1)

Removed browser helpers: `notifyStudioCreated`, `notifyStudioInviteSent`, `notifyStudioInviteAccepted`

### Live verification (no send, no studio/invite/account mutations)

PASS:

- deploy [35224263382](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35224263382) success; checkout / frontend build / legal fingerprint (`Отпечаток документов совпадает`) / UI publish
- migration `20260918160000_studio_create_invite_notify.sql` applied
- selftest `WAVE4C1_STUDIO_NOTIFY_SELFTEST_OK` on production `supabase-db` (TEMP + rollback; no real business mutation; no Telegram)
- production selftest: `activity_logs_insert` WITH CHECK rejects client-forged `telegram_event_version`; authenticated cannot UPDATE `activity_logs`; authenticated cannot INSERT/UPDATE `invites`; DELETE (revoke) remains; BEFORE `profiles_apply_pending_invite` consumes only; AFTER `profiles_record_accept_invite_notify` writes the marked event; CREATE/ACCEPT marked uniqueness indexes live; accept helper snapshots recipient + studio name and reuses on `unique_violation`; send RPC is `auth.uid()` + studio snapshot; 4C2 `request_organization_deletion` / `finalize_organization_deletion` bodies unmarked; public org/invite/activity/dispatch/profile counts unchanged after ROLLBACK
- Edge sync `ok notify-studio-created` / `ok notify-studio-invite-sent` / `ok notify-studio-invite-accepted`
- live SHA `337e5aa`; bundle `index-QN5r_CWv.js`
- source + live bundle: `notifyStudioCreated` = 0, `notifyStudioInviteSent` = 0, `notifyStudioInviteAccepted` = 0; Edge names present; 4C2 copy `Заявка на удаление студии` / `Удаление студии отменено` / `Студия удалена` still in live bundle
- CREATED: no JWT → 401 `unauthorized`; `{}` / extra keys / malformed uuid → 400 `invalid_payload`
- INVITE_SENT: no JWT → 401 `unauthorized`; `{}` / extra keys / malformed uuid → 400 `invalid_payload`
- INVITE_ACCEPTED: no JWT → 401 `unauthorized`; extra keys / array / null → 400 `invalid_payload`
- Auth REGISTER still calls `requestRegistrationTelegramNotify()` only inside REGISTER; LOGIN does not; `requestStudioInviteAcceptedTelegramNotify()` is the independent `{}` call on REGISTER, App first-profile insert, and AcceptInvitePage
- historical unmarked events remain non-notifiable (`telegram_event_version = 1` required)
- Telegram sends caused by verification = 0
- business DB mutations caused by verification = 0

### NOT RUN

- Authenticated Edge probes (unknown org 404, unmarked org 409 `no_notifiable_creation`, unknown event 404, invite.id as `event_id`, accepted `{}` → 200 `processed=0`) — VPS SSH closed after deploy; no safe live JWT minted
- Post-deploy interactive `psql` dump of policies/function bodies — covered by deploy-time production selftest instead
- STUDIO_CREATED happy path
- INVITE_SENT / RESEND happy path
- INVITE_ACCEPTED happy path

These NOT RUN items do not block 4C1 FINAL PASS.

Studio deletion (4C2) implemented in-repo, not deployed. Moderation remains generic. Do not mark them migrated.

---

## WAVE 4C2 — Studio deletion lifecycle — FINAL PASS / CLOSED

Scope: `notifyStudioDeletionRequested` / `notifyStudioDeletionCancelled` / `notifyStudioDeleted` only. **Not** 4C1 create/invite, 4B1/4B2, moderation.

Architecture:

- Marked `activity_logs` (`telegram_event_version = 1`) minted only inside SECURITY DEFINER RPCs. Authenticated INSERT still cannot forge the marker (4C1 WITH CHECK). Historical request/cancel logs stay unmarked and non-notifiable. No mass SENT seed.
- REQUEST: `REQUEST_ORG_DELETE` row only on unscheduled→scheduled. Event identity = `activity_logs.id`. Recipient snapshot = requesting director. Snapshots: `studio_name`, `scheduled_at`, `telegram_recipient_user_id`. Repeat while already scheduled: no new log, `notification_event_id` null.
- CANCEL: `CANCEL_ORG_DELETE` row only on scheduled→unscheduled. Same snapshot (no scheduled_at). Repeat while unscheduled: no log, no Telegram. (Previously the RPC always wrote a cancel log and the UI always notified.)
- FINALIZE: insert marked `FINALIZE_ORG_DELETE` **before** `DELETE organizations` in the same transaction. `organization_id ON DELETE SET NULL` + explicit NULL. Actor `user_id` survives (profile is not deleted). Unique partial index `activity_logs_marked_finalize_org_uidx`. `SELECT ... FOR UPDATE` then re-check due; second concurrent caller sees row gone → `deleted=false`.
- Finalize authorization **unchanged**: any `is_org_member` (RPC). UI remains director-oriented. Telegram recipient = actual finalizing actor (option A). Not silently tightened to ORG_DIRECTOR.
- Direct `organizations.deletion_*` UPDATE is already blocked by `organizations_protect_deletion` unless `vizium.allow_org_delete=on`. Authenticated `DELETE` on `organizations` is revoked; finalize is RPC-only. Name editing (`UPDATE`) unchanged.
- Edges: `notify-studio-deletion-requested` / `notify-studio-deletion-cancelled` / `notify-studio-deleted`, payload exact `{ event_id }`. Auth JWT; marked action; `event.user_id = auth.uid()`; recipient/name/date from snapshot. Deleted Edge does not load `organizations`.
- UI: notify only when RPC returns `notification_event_id`. `EmployeesPanel.load()` auto-finalize uses the same notify path as manual finalize (silent path removed).
- Telegram after RPC commit, fire-and-forget. Failure does not roll back schedule/cancel/delete. `claimAndSend` idempotent.
- Removed browser helpers: `notifyStudioDeletionRequested`, `notifyStudioDeletionCancelled`, `notifyStudioDeleted`. All six `notifyStudio*` lifecycle helpers = 0.

Migration: `supabase/migrations/20260918180000_studio_deletion_notify.sql`

MIGRATION RE-RUN SAFE = YES

Selftest: `scripts/wave4c2-studio-deletion-selftest.sql` (TEMP + rollback)

Functional commit: `b72e991` Move studio deletion Telegram notifications server-side

Follow-up: `ea1f334` Revoke direct organization DELETE so studio deletion stays RPC-only (first Deploy UI `35230177811` failed 4C2 selftest because production `authenticated` still had table DELETE)

Push range: `337e5aa..fb25290` (docs `7ca48ba` + 4C2 + revoke + ledger note `fb25290`)

### Live verification (no send, no schedule/cancel/delete)

PASS:

- deploy [35230560521](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35230560521) success after fail-fast on `35230177811`; checkout / frontend build / legal fingerprint (`Отпечаток документов совпадает`) / UI publish
- migration `20260918180000_studio_deletion_notify.sql` applied
- selftest `WAVE4C1_STUDIO_NOTIFY_SELFTEST_OK` and `WAVE4C2_STUDIO_DELETION_SELFTEST_OK` on production `supabase-db` (TEMP + rollback)
- production 4C2 selftest: marker forge blocked; deletion-column UPDATE blocked without `vizium.allow_org_delete`; authenticated cannot DELETE organizations; CREATE/ACCEPT 4C1 indexes intact; request→cancel→request distinct marked events; scheduled_at + recipient snapshots stable; one marked FINALIZE; event + studio_name survive simulated org delete; duplicate marked FINALIZE unique_violation; public counts unchanged after ROLLBACK
- Edge sync `ok notify-studio-deletion-requested` / `ok notify-studio-deletion-cancelled` / `ok notify-studio-deleted`
- live SHA `fb25290`; bundle `index-EQL_xLZE.js`
- source + live bundle: all six `notifyStudio*` lifecycle helpers = 0; Edge names present; moderation copy still in bundle
- REQUESTED / CANCELLED / DELETED: no JWT → 401 `unauthorized`; `{}` / extra keys / malformed uuid → 400 `invalid_payload`
- `EmployeesPanel.load()` and manual finalize both call `requestStudioDeletedTelegramNotify(event_id)` when `deleted=true`
- historical unmarked events remain non-notifiable (`telegram_event_version = 1` required)
- Telegram sends caused by verification = 0
- business DB mutations caused by verification = 0

### NOT RUN

- Authenticated Edge probes (unknown 404, unmarked 409, wrong actor 403) — no safe live JWT minted
- Post-deploy interactive `psql` dump of RPC bodies — covered by deploy-time production selftest + applied migration
- STUDIO_DELETION_REQUESTED happy path
- STUDIO_DELETION_CANCELLED happy path
- STUDIO_DELETED happy path

These NOT RUN items do not block 4C2 FINAL PASS.

---

## WAVE 4D — FINAL PASS / CLOSED

Architecture:

- SQL detection unchanged: BEFORE `scan_chat_text` → `flagged_categories`; AFTER inserts `moderation_alerts`
- New alerts: `telegram_event_version = 1`; historical rows stay `0` (no backfill, no date cutoff)
- `telegram_queued` is legacy/non-authoritative (new alerts insert `false`; column `boolean NOT NULL DEFAULT false`); receipt is `telegram_dispatch_log`
- pg_net generic HTTP removed: live `queue_moderation_telegram` **ABSENT**
- Narrow Edge `notify-chat-moderation` `{ message_id }` processes **all** version=1 alerts for that message (bound 50, `created_at,id` ASC), entity = `moderation_alerts.id`, recipient = admin sentinel `00000000-0000-0000-0000-000000000001`
- Actor: project `sender_id`; support user `user_id`; support admin = platform ADMIN; guest-support invokes with service_role only for guest support rows (`guest_id` + `sender_type=user`)
- Browser fallback `emitChatModerationIfNeeded` / generic `SEND_NOTIFICATION` for moderation removed; fire-and-forget `requestChatModerationTelegramNotify(message.id)`
- Telegram payload minimized: no excerpt / message text / FIO / email / phone; cabinet link for project only
- Repeat title «Модерация чата — повтор» server-side from ≥3 alerts / 24h for actor (display only)
- `guest-support` «Новое обращение с сайта» generic `SEND_NOTIFICATION` **unchanged at 4D close**; addressed later by FINAL GENERIC CLEANUP (implemented, not deployed)
- Dead `telegramNotify.ts` helpers **untouched at 4D close**; addressed later by FINAL GENERIC CLEANUP (implemented, not deployed)

Do not claim generic `SEND_NOTIFICATION` fully eliminated.

Functional commit: `811106f` Move chat moderation Telegram notifications server-side

Push range: `fb25290..811106f` (`40ae5d2` 4C2 docs close + 4D)

Selftest: `scripts/wave4d-moderation-notify-selftest.sql` (TEMP + rollback) — `WAVE4D_MODERATION_NOTIFY_SELFTEST_OK` on production `supabase-db`

### Live verification (no send, no flagged chat)

PASS:

- deploy [35233731749](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35233731749) success; checkout / frontend build / legal fingerprint (`Отпечаток документов совпадает`) / UI publish
- migration `20260919120000_chat_moderation_notify.sql` applied
- live `after_chat_moderation_notify`: `scan_chat_text` + INSERT `moderation_alerts` with `false, 1`; no `net.http_post` / `SEND_NOTIFICATION` / JWT / `queue_moderation_telegram`
- live `queue_moderation_telegram` = ABSENT; active moderation function JWT/HTTP refs = 0
- `telegram_event_version integer NOT NULL DEFAULT 0`; historical rows remain version 0
- `authenticated`/`anon`/`PUBLIC`: INSERT/UPDATE/DELETE denied; SELECT RLS `moderation_alerts_admin_read` = `is_platform_admin()`
- Edge sync `ok notify-chat-moderation` / `ok guest-support`; deployed Edge payload `{ message_id }`, bound 50, `CHAT_MODERATION_ALERT` / alert.id / admin sentinel
- guest-support still sends «Новое обращение с сайта» then fire-and-forget `{ message_id }`
- live SHA `811106f`; bundle `index-CtEQbA8g.js`
- source + live bundle: `emitChatModerationIfNeeded` = 0; live bundle `SEND_NOTIFICATION` = 0; `notify-chat-moderation` invoke present
- no JWT → 401 `unauthorized`; `{}` / extra keys / malformed uuid → 400 `invalid_payload`
- Telegram sends caused by verification = 0
- business DB mutations caused by verification = 0

### NOT RUN

- Authenticated Edge probes (unknown 404, foreign 403, version0 409, clean processed=0) — no safe live JWT minted
- PROJECT / SUPPORT user / SUPPORT admin / GUEST moderation happy paths

These NOT RUN items do not block 4D FINAL PASS.

---

## FINAL GENERIC CLEANUP — FINAL PASS / CLOSED

Approved architecture: OPTION A. Keep `SEND_NOTIFICATION` as INTERNAL service_role-only transport for existing narrow Edges. Do not rename the verb. Do not rewrite CLOSED narrow Edges. Wave 1/2 Telegram message-body semantics unchanged. Inbound Telegram webhook behavior unchanged.

Architecture:

- Guest site notice is a durable entity event: `GUEST_SUPPORT_MESSAGE` / `support_messages.id` / admin sentinel `00000000-0000-0000-0000-000000000001`. Not Wave 2 `SUPPORT_MESSAGE`.
- Historical gate: `support_messages.guest_notice_version integer NOT NULL DEFAULT 0`. Historical and cabinet/admin rows stay 0. New `guest-support` inserts set `1` server-side. No backfill. No date cutoff. Version is eligibility only, not a send receipt.
- Client forge protection: BEFORE INSERT/UPDATE trigger `protect_support_guest_notice_version` zeros the column for `authenticated`/`anon` and for non-guest-origin rows; UPDATE always freezes the stored value. Column-level REVOKE of INSERT/UPDATE(`guest_notice_version`) from PUBLIC/anon/authenticated. Table-level support INSERT/UPDATE for cabinet flows is preserved. Trusted guest-origin INSERT (service_role / `supabase_admin`) may store 1.
- `guest-support` action=send: insert `guest_notice_version=1`, then in-process `claimAndSendTelegram` (no extra public Edge, no browser generic call). Eligibility: returned row version must be 1.
- Telegram payload minimized: title «Новое обращение с сайта»; body «Роль: Посетитель»; optional «Есть вложение». No guest message text, contact_info, email, FIO, phone, attachment URL, or arbitrary HTML.
- Guest insert succeeds independently of Telegram (caught / fire-and-forget). Does not roll back the support row, alter Wave 4D moderation, or expose Telegram errors to the guest.
- Same guest row may also mint `CHAT_MODERATION_ALERT` / `moderation_alerts.id` via existing `notify-chat-moderation` invoke. Separate event types. Do not merge claims.
- Idempotency: existing `telegram_dispatch_log` claim. Repeat → `already_sent`.
- `telegram-webhook` `authenticateSendNotification`: service_role only (`secretsEqual(token, SUPABASE_SERVICE_ROLE_KEY)`). `auth.getUser` branch removed. Missing auth / random bearer → live 401. `dispatchSendNotification` retained for trusted callers.
- Dead browser helpers removed from `services/telegramNotify.ts`. `triggerTelegramNotification` removed from `dataService.ts` (0 callers). Remaining telegramNotify exports: `isEmailContact`, `normalizeTelegramHandle`.
- Dormant `telegram-bot` unauthenticated `SEND_NOTIFICATION` branch returns 404 `unsupported`. Function still copied by Deploy UI. `/start` unchanged.
- Internal narrow transport retained: `sendAppNotification` / `claimAndSendTelegram`; `notify-chat-message`; `notify-support-message`; other existing narrow Edges. Product/browser generic callers = 0. User-JWT generic authorization = impossible.

Migration: `supabase/migrations/20260919140000_final_generic_cleanup.sql`

MIGRATION RE-RUN SAFE = YES

Selftest: `scripts/wave-final-generic-cleanup-selftest.sql` (TEMP + rollback) plus `scripts/wave-final-generic-cleanup-static.py`

Functional commit: `9504298` Close generic Telegram notification surface

Follow-ups (do not amend): `4682c35` Fix Deploy UI YAML for generic cleanup static checks; `e092eac` Skip non-UTF8 sources in generic cleanup static check

Push range: `811106f..e092eac` (docs `9f9c4c5` + cleanup + two deploy-workflow fixes)

### Live verification (no send, no guest message)

PASS:

- deploy [35240203565](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35240203565) success after fail-fast on `35239534719` (invalid workflow YAML from inline Python) and `35239980115` (static UTF-8 scan); checkout / frontend build / legal fingerprint (`Отпечаток документов совпадает`) / UI publish
- migration `20260919140000_final_generic_cleanup.sql` applied on production `supabase-db`
- selftest `WAVE_FINAL_GENERIC_CLEANUP_SELFTEST_OK` on production `supabase-db` (TEMP + rollback): column integer NOT NULL DEFAULT 0; CHECK 0/1; historical-shaped default 0; trusted guest-origin can store 1; authenticated cannot forge 1; UPDATE freezes version; no historical backfill; moderation event remains separate; public support/dispatch counts unchanged
- static `FINAL_GENERIC_CLEANUP_STATIC_OK`
- Edge sync `ok guest-support` / `ok telegram-webhook` / `ok telegram-bot` / `ok notify-chat-moderation` / `ok notify-support-message` / `ok notify-chat-message`
- live SHA `e092eac`; bundle `index-CtEQbA8g.js`
- live bundle: `SEND_NOTIFICATION` = 0; `triggerTelegramNotification` = 0; dead helper names = 0; `notify-chat-moderation` and `guest-support` Edge names present
- live webhook A no Authorization → 401 `unauthorized`; B random bearer → 401 `unauthorized`
- Telegram sends caused by verification = 0
- business DB mutations caused by verification = 0 (deploy SQL selftest rollback does not count)

### NOT RUN

- Interactive post-deploy `psql` dump of trigger/privileges — SSH to VPS reset (fail2ban-style); covered by deploy-time production selftest instead
- Probe C (already-available well-formed user JWT) — no safe live JWT minted; not created. Architecture: `getUser` removed, so a user JWT cannot pass `secretsEqual(token, SUPABASE_SERVICE_ROLE_KEY)`
- Guest happy-path Telegram (no real guest support message)

These NOT RUN items do not block FINAL GENERIC CLEANUP FINAL PASS.

Target security state:

1. Product-facing generic Telegram API = GONE
2. Browser arbitrary title/message Telegram path = GONE
3. Authenticated user JWT generic `SEND_NOTIFICATION` = DENIED
4. Guest-support generic call = GONE
5. Dead helper chain = GONE
6. telegram-bot unauth generic branch = DISABLED
7. Internal service_role `SEND_NOTIFICATION` = RETAINED intentionally
8. Inbound Telegram webhook = RETAINED
9. Narrow server-side event model = current product architecture

Generic product API remaining work = NONE

---

## Remaining work

**None for generic product `SEND_NOTIFICATION`.**

Do not re-open Waves 1–4D from this cleanup unless a later change regresses those Edges.

---

## How to use this file

1. Read this document at the start of a security-migration task.
2. Do not repeat CLOSED / FINAL PASS production matrices unless the new change touches that Wave or it is marked NEEDS RE-VERIFY.
3. After finishing a Wave: update status, commit, production SHA, deploy run, live verification, NOT RUN, remaining work.
4. If a change affects a previously CLOSED Wave, mark it NEEDS RE-VERIFY here.
