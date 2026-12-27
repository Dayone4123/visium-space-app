# Обновление 07.10.2026 — аудит серверной защиты развёрнут и проверен

Подробный отчёт: [docs/ops/SECURITY_AUDIT_2026-10-06.md](ops/SECURITY_AUDIT_2026-10-06.md). Исправления проверки файлов, журнала согласований и RLS проектов развёрнуты штатным workflow. Production SHA `ba95adc38a4d817ed982ab1aa2968e00fa6503fb`; release-каталог совпадает. Изолированное восстановление резервной копии, SQL-проверки, DAST 116/116 и итоговый `PROGRAM10_HEALTH_OK` прошли.

Live-сценарий на отдельных администраторе, двух дизайнерах и двух клиентах подтвердил изоляцию чужих проектов, запрет повышения роли и подмены участника, потерю доступа к проекту, файлам, чату и анкете после исключения, а также прекращение Realtime-событий. До исключения доставка Realtime подтверждена. Все синтетические аккаунты и проекты очищены; контрольный остаток равен нулю. Подтверждённых способов взлома или компрометации не обнаружено. Остаточные риски и ограничения перечислены в подробном отчёте.

# VIZIUM PRE-LAUNCH MASTER AUDIT

Single source of truth for pre-launch audit scope, programs, findings and the GO / NO-GO gate.

This file is an **inventory and status ledger**. Creating it changed no code, no migrations, no
configuration and no live state. Nothing in this document may be treated as a completed check
unless its `evidence` line says so. Nothing here is a legal claim or a compliance determination.

**Launch gate (owner policy 2026-09-22): LEGAL / RKN COMPLIANCE.** `STRICT_RU_INFRA` is retained
as an infrastructure inventory only. Foreign operational dependencies are **not** standalone
launch blockers unless an actual personal-data flow or other concrete Russian-law requirement
is identified.

Companion documents:

- [`docs/SECURITY_MIGRATION_STATUS.md`](SECURITY_MIGRATION_STATUS.md) — Telegram / browser
  `SEND_NOTIFICATION` program. Closed; not re-opened here.
- [`docs/ops/RKN_FILING_PACK.md`](ops/RKN_FILING_PACK.md) — Article 22 **form-only** draft + supporting dossier. Draft only; **not submitted**.
- [`docs/ops/RKN_ART22_FORM_GUIDE.md`](ops/RKN_ART22_FORM_GUIDE.md) — field-by-field portal map prepared 2026-09-30 and corrected 2026-10-01.
- [`docs/ops/TELEGRAM_ART12_INFO_REQUEST.md`](ops/TELEGRAM_ART12_INFO_REQUEST.md) — Art. 12 part 5 request sent to Telegram support 2026-09-30; response pending.
- [`docs/ops/LAUNCH_EXECUTION_PLAN.md`](ops/LAUNCH_EXECUTION_PLAN.md) — canonical launch execution plan for blockers A–E (2026-09-23).
- [`docs/PROJECT_MAP.md`](PROJECT_MAP.md) — architecture and navigation.
- [`docs/AUDIT_2026-09-09.md`](AUDIT_2026-09-09.md) — earlier audit history.

---

## CURRENT PRODUCTION

### First-party public-site analytics — 2026-10-03

Production SHA `01f719550dcf52b5a793764f5e5cb7a286790cc3` is deployed by the regular
workflow; runner result **Succeeded**. The landing page now records Moscow-day aggregates for
page openings and `Начать работу` clicks through `record_public_site_event`. The table
`public_site_daily_stats` contains only `visit_date`, two counters and `updated_at`; it has no
visitor/event rows, IP address, user-agent, referrer, cookie value, visitor ID or session ID.

Production evidence: RLS enabled; browser roles have no table `SELECT`; the anonymous REST read
returned `401`; a valid anonymous RPC call returned `204`; an unsupported event returned `400`.
The accepted probe created exactly one aggregate landing view. The deployment transaction
self-test also checked both counters and rolled back. Privacy Policy `v2.0_2026-10-03` is present
in the append-only legal registry with SHA-256 prefix `6edf25c0c1f7`, and the live UI bundle
contains its aggregate-statistics disclosure. The deployed MAX webhook contains the admin-only
`stats:open` path and `/stats` command; one linked ADMIN profile exists. MAX delivery itself was
not invoked by automation, to avoid sending an unsolicited external message.

The metric is deliberately **page openings, not unique visitors**. Reloads and automated traffic
can increase it; exact unregistered unique-person counting would require a visitor identifier that
this implementation intentionally does not create. This limitation is shown in the bot output.


### Финальный регресс — 2026-10-03 (production backend завершён)

Решения оператора для этого запуска: уведомление по статье 22 отправлено через портал, но ещё
не получило официальный итоговый статус; Telegram оставлен только как добровольная ссылка на
чат поддержки без автоматической передачи данных из ВИЗИУМ; Яндекс 360 принят оператором как
почтовый канал и не считается самостоятельным блокером запуска.

Исходный production SHA `a99df14`: production-сборка и typecheck прошли, совпали отпечатки
юридических документов. Прошли статические проверки Edge, авторизации, Storage, CSP, паузы
Telegram, MAX, удаления, SEO и persistence. На production: 11 healthy-контейнеров, 0 unhealthy,
0 failed systemd units; сайт отвечает 200, REST без ключа — 401, `TELEGRAM_OUTBOUND=off`,
секреты MAX присутствуют. Программа 9 прошла полностью; Edge negative probes: 113/113,
rate-limit probes: 7/7; приватный Storage: 13/13. Транзакционные тесты RLS подтвердили
изоляцию клиентов, дизайнеров, администратора и двух студий для проектов, файлов, чата, анкет
и поддержки. Все девять транзакционных тестов уведомлений прошли. Резервная копия от
03.10.2026 завершилась успешно и загружена в основной S3 с Object Lock.

Регресс выявил серверный дефект: аутентифицированный CLIENT мог вручную создать проект,
передав собственный UUID как `designer_id`. Новый тест воспроизвёл дефект на прежней схеме.
Миграция `20261003220000_require_designer_project_create.sql` добавила проверку роли DESIGNER
в restrictive RLS policy и trigger. Исправление сначала прошло в откатываемой production-
транзакции, затем было развёрнуто штатным workflow в SHA
`9f0c4b14daec6727765f59d5428fe2ae9fcc9645`. После развёртывания Program 5 прошёл,
Edge negative probes повторно прошли 113/113, приватный Storage — 13/13, Program 9 — полностью.
Release-каталог указанного SHA опубликован. Найденный блокер **закрыт на production**.

Два старых вспомогательных SQL-файла (`project-deletion-archive-guard-selftest.sql` и
`project-cover-deletion-selftest.sql`) нельзя запускать отдельно на текущей схеме: они создают
`profiles` без соответствующих `auth.users` и падают на внешнем ключе. Актуальные
`project-deletion-deploy-selftest.sql` и Edge deletion probes прошли. Это ограничение тестовых
скриптов, а не подтверждённый дефект удаления.

Итог этого сеанса: **TECHNICAL BACKEND GO** для SHA `9f0c4b1`. Интерактивные OTP/CAPTCHA,
визуальные браузерные маршруты и мобильный viewport не переисполнялись автоматикой в этом
сеансе из-за отказа browser runtime Codex; они остаются отдельным ручным приёмочным слоем.
Официальный статус уведомления РКН остаётся внешним административным ожиданием и не
подменяется техническим результатом регресса.

### Telegram paused; in-app notifications prepared — 2026-10-01

Owner decision changed from KEEP to PAUSE. Production `TELEGRAM_OUTBOUND` was changed from `on`
to `off`; the Edge Functions container was recreated and verified running with the exact value
`off`. The existing fail-safe gate therefore blocks Telegram Bot API calls and inbound bot
processing. Existing profile bindings and historical dispatch rows were retained for reversibility.

The active product UI no longer offers Telegram linking, bot support, Telegram contact links or
the onboarding nudge. A Russian-hosted `app_notifications` table, RLS, realtime bell UI and
server-side event persistence are prepared locally. Messenger delivery is now downstream of the
in-app event record, so a messenger outage cannot remove the cabinet notification. The migration,
Edge changes and UI are not production-deployed at the time of this record.

Legal drafts were advanced to Privacy/Terms `v1.6_2026-10-02` and personal-data consent
`v1.2_2026-10-02`; they state that external messenger delivery is disabled and no cross-border
transfer is performed by the current service. Generated fingerprints and append-only legal
document migration match these texts. MAX migration requirements are recorded in
[`docs/ops/MAX_MIGRATION_PLAN.md`](ops/MAX_MIGRATION_PLAN.md).

Owner confirmed that the Article 22 notification was submitted through the RKN portal on
2026-10-01 with processing start 02.10.2026. Receipt/registration number has not been recorded in
this repository. Because the submitted form described Telegram/cross-border processing, the
operator must assess and, where required, file a change notification after the final MAX data
flow and recipient role are confirmed.

---

### Article 22 and legal-text preparation — 2026-10-01

No production change was made in this step. The Article 22 portal guide was reconciled with the
actual VIZIUM data model and the current Telegram handler. The processing method was corrected to
**mixed** because support, moderation, data-subject requests and deletion decisions include direct
human participation. The guide no longer tells the owner to select the subject category asserting
an existing consent to cross-border transfer: the current product does not record a separate
consent with that specific subject. The global cross-border-transfer field remains **yes** because
Telegram Bot API is active.

Privacy/Terms `v1.5_2026-10-01` and personal-data consent `v1.1_2026-10-01` are prepared locally,
with a generated append-only `legal_documents` migration and matching SHA-256 fingerprints. The
texts now describe the minimized Telegram payload instead of the superseded name/email/message
payload. Existing users will be routed through the established re-consent gate after these versions
are published. `npm run build`, the fingerprint check and `git diff --check` passed. These versions
are **not deployed** and the migration is **not applied**; production remains on the versions shown
in the 2026-09-30 record below. Counsel review and the Article 22/Article 12 filings remain open.

The production read-only workflow `RKN earliest PD timestamp` was run successfully on 2026-10-01
([run 36858938835](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/36858938835)).
It returned only relation names and aggregate `MIN(created_at)` values, without names, email
addresses, telephone numbers or user identifiers. The earliest values were `public.profiles`
`2026-01-02 14:51:41.186241+00` and `auth.users` `2026-01-02 14:51:41.187881+00`. On 2026-10-01
the owner confirmed that all pre-launch records are synthetic test data that do not identify real
individuals and that processing of real users' personal data begins with the service launch on
**02.10.2026**. The Article 22 guide therefore uses 02.10.2026. This date relies on the owner's
factual confirmation about the contents of the earlier test records; retain that confirmation in
the operator dossier.

Timeweb's current official documentation provides a self-service server-location certificate for
Russian IP addresses. It contains the selected server IP and its actual physical placement address
and explicitly identifies Roskomnadzor registration as a use case. The Article 22 guide now directs
the owner to generate that certificate in **Balance and payments → Documents** for `186.246.9.139`
and copy the address from it instead of selecting one from Timeweb's general Moscow DC list.

The Article 22 guide also now includes the active Timeweb Object Storage backup as database
location No. 2. Production backup configuration uses endpoint `s3.twcstorage.ru` and region
`ru-1`; Timeweb maps `ru-1` to SPB-3 and publishes SPB-3 as Dataline, ul. Zhukova 43,
St Petersburg. The bucket holds encrypted but operator-recoverable PostgreSQL and Storage backup
archives, so the conservative filing treatment is to disclose this second Russian storage
location instead of relying on encryption to omit it.

Two Timeweb server-location certificates dated 2026-10-01 were read locally and were not copied
into the repository. The certificate for production IP `186.246.9.139` confirms `117545, Moscow,
ul. Podolskikh Kursantov, 15B`; the Article 22 guide now uses that exact address. The other
certificate is for a separate server `185.84.163.45` at `630510, Novosibirsk Region, d.p.
Kudryashovskiy, ul. Svetlaya, 21`. It is not the S3 endpoint, no VIZIUM DNS name or source
configuration points to it, and the owner confirmed on 2026-10-01 that VIZIUM does not use this
IP. It is therefore excluded from the Article 22 database-location blocks.

The live portal questions clarified two form-specific details on 2026-10-01. The cryptography
selector requests a certified Russian SKZI class (KS1/KS2/KS3/KV/KA), manufacturer and serial
number. VIZIUM uses TLS and OpenSSL but has no such certified SKZI, so the guide now selects
"not used" in that selector while retaining TLS/OpenSSL in the narrative security controls. For
each non-owned facility, the guide now supplies the official storage provider details: LLC
TIMEWEB.CLOUD, OGRN 1227800052215, INN 7810945525, registered address in Innopolis. IP addresses
are evidence only and are removed from the portal address values.

### Final re-audit — 2026-09-30

The current launch verdict remains **NO-GO**. A dated re-audit is recorded in
[`FINAL_AUDIT_2026-09-30.md`](FINAL_AUDIT_2026-09-30.md).

**Telegram owner decision and production state — 2026-09-30.** The owner instructed that Telegram
notifications be re-enabled with operational metadata and without message/comment bodies or actor
identity. Production now has exact `TELEGRAM_OUTBOUND=on`; the minimized Edge handler was published
before activation, the container is healthy, and the webhook was registered and verified. Outbound
notices may contain a fixed event title, project name, up to five file names, a section label and the
generic cabinet URL. Email addresses, Russian phone patterns, `@username` and `t.me` handles are
masked centrally. Project UUIDs, deep links, names/roles of actors, comment/chat bodies and inbound
Telegram content are not sent. `/menu` contains only the generic cabinet link; arbitrary inbound
messages are redirected to support in the cabinet and are not forwarded to administrators. Binding
stores the required `telegram_chat_id` but no longer collects Telegram username/id or replaces the
profile name. This is a technical minimization record, not a finding that Telegram carries no
personal data: `chat_id` and context capable of indirectly identifying a person keep blocker B open.
The owner sent the Article 12 part 5 information request on 2026-09-30 through Telegram
bot/developer support and the official web support form. No response is recorded yet; the next
response check is 2026-10-07. Sending the request does not complete Article 12. The procedure
described below remains incomplete.

**F-AUTH-DRIFT-001 / MEDIUM was closed on production 2026-09-30.** The mail-template installer now
requires and applies `docker-compose.auth-hardening.yml` whenever it recreates `auth`, then asserts
all expected settings. Production `COMPOSE_FILE` now includes that overlay. Only `supabase-auth`
was recreated; it returned healthy, all nine expected environment values were confirmed, Program 7
passed 7/7 and Program 9 passed. Database and Storage containers were not restarted. The separate
authenticated regression E remains open.

The controlled reboot was completed on 2026-09-30. `reboot-required` cleared, systemd reported zero
failed units, all 13 containers returned, and the Auth hardening persisted. Post-reboot Programs 6,
7, 8, 9 and 11 passed (107/107, 7/7, 13/13, full header suite, and 116/116 respectively). Legal/RKN
blockers A–D and authenticated regression E remain open. Latest release directory is
`8da743fdc2185ccdeab6a583ee19ed7bde32abf5`; live UI assets are `index-g-V4Hhbg.js` and
`index-CYqIBPZ7.css`. No new confirmed Critical/High vulnerability was found in this pass.

Later on 2026-09-30 the owner supplied a document dated 2026-09-23 that proposes resolutions for
A–D. The document describes itself as an AI-agent draft and explicitly requires review and signature
by a practising lawyer, so A–D remain open. It is accepted as implementation input only. The
earlier interim Telegram pause was superseded later the same day by the owner's explicit
minimized-notification decision recorded above. Production S3 lifecycle was changed from 30/30 to current-version 25 days,
noncurrent-version 1 day and a separate expired-delete-marker rule; Object Lock COMPLIANCE 14 days
remains. Before application, 49 versions existed, the oldest was 23 days and none was immediately
eligible under the new threshold. The original lifecycle JSON is retained on the VPS.
The monthly read-only retention audit is enabled for 04:00 Europe/Moscow on day 2; its first manual
run completed successfully and logged only lifecycle state and aggregate version ages.

| Field | Value |
|---|---|
| SHA | `8da743fdc2185ccdeab6a583ee19ed7bde32abf5` (latest production release directory; matches `origin/main`). |
| bundle | `index-g-V4Hhbg.js` / `index-CYqIBPZ7.css`. Live read 2026-09-30. |
| deploy evidence | Release directory + live assets + healthy containers verified read-only. The workflow run URL was not resolved in this pass. Earlier deploy URLs below remain historical evidence for their specific controls. |
| baseline date | 2026-09-30 |

Historical 2026-09-26 note: Program 12 SEO commits `851e37d` / `0ab3676` were **not** amendments
of `367906f` / `94f18f2` / `0e1dd31`. The previously recorded untracked files are no longer
present; the worktree was clean before the 2026-09-30 audit-report edits.

### Private avatars and features panel — confirmed 2026-09-25

Production SHA `bedb644cf165bac6f6dbe63933817289ac1f05b1`.
[Deploy UI to VPS #36076868055](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/36076868055)
finished **success** on the first attempt. Checkout was that SHA. The homepage, `index-BmYZoyuV.js`,
`index-pFqXloIF.css` and `https://vizium-space.ru/email-logo.png` each returned 200 (`email-logo.png`
is `image/png`). `supabase-auth`, `supabase-db` and `supabase-edge-functions` were healthy.
`/auth/v1/health` and `/rest/v1/` returned 401 without a key.

`avatars.public = false`. The limit is 5 MiB (5242880 bytes). The live MIME allow-list is JPEG, PNG
and WebP. Anonymous HEAD of the known service canary and of one existing user object, both through
the public Storage endpoint, returned 400. Nine objects remained. None were deleted. Profile rows
were not bulk-rewritten: stored object-path avatars stayed 0. The owner and a platform admin read
an avatar through a 120-second signed URL from the authenticated Storage API. That URL is kept in
memory and is not written to the profile. Other roles do not call Storage and see initials. A new
upload stores an object path. A legacy public or signed URL is used only to extract that path.
An external value is not loaded and shows initials. The product mark is
`https://vizium-space.ru/email-logo.png`. Live GoTrue confirmation, recovery and magic-link
templates all use `otp.html` with that mark. Live `invite-client` uses the same mark. Neither
depends on a public `avatars` object.

Program 8 for avatars is **CLOSED / LIVE VERIFIED**. The first Deploy B stopped fail-closed after
the private migration because its self-test issued a direct SQL `DELETE`. The bucket was not
returned to public, and `storage.protect_delete()` was not weakened. The corrected self-test checks
the authorization predicate and expects that direct SQL `DELETE` to be refused. That refusal is not
a Storage API delete. The corrected workflow completed its `ROLLBACK`, Program 8 and the anonymous
canary. The UI deploy above applied the same migration again; it stayed idempotent, and Program 8
and the canary passed again.

Authenticated avatar upload and the owner/admin UI smoke were **not run**. They remain in the final
authenticated regression. That is a limit of the proof, not remaining anonymous exposure.
Authenticated modal smoke is **NOT RUN**.

The features panel uses one vertical scroll container. The background is locked while it is open,
and scroll position and focus are restored on close. The touch regression on nested fields is
fixed. «Как это работает?» and «Помощь» are pill buttons with a 44 px hit area. Checked mobile,
tablet and desktop widths had no horizontal scroll.

Programs 1–11 stay **CLOSED**. Program 12 stays **NO-GO**. This deploy does not close Articles 22
and 12, SMTP classification, stream D, or authenticated regression. The Telegram payload was not
expanded. Administrative project deletion is recorded below as **CLOSED / LIVE VERIFIED** and is not the remaining launch gate.

### Welcome screen — confirmed 2026-09-24

Production SHA `06ce015c9fcc03a27c29e39d934c9af459d2dac9`.
[Deploy UI to VPS #35934252400](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35934252400)
finished **success**. Checkout used that SHA. Legal fingerprint matched. Programs 7, 9, 11 and 12
passed. The Telegram registrar offline self-test passed. The production registrar read webhook
state and did not call `setWebhook`. SQL self-tests and Edge sync passed. `supabase-edge-functions`
stayed running/healthy. The API gateway returned 401 without a key. The homepage returned 200 and
served `index-DkjQHmMV.js` and `index-CITd_yON.css`.

Unauthenticated ordinary visit shows welcome. The existing auth form opens from the button.
A project deep link opens auth and keeps the redirect. An invite route keeps the token and was
not accepted. All five legal links are available without login. Public brand is «Пространство
ВИЗИУМ» / «ВИЗИУМ». No new trackers or external runtime hosts appeared. No OTP was sent and no
business data was created. Programs 1–11 were not reopened. Program 12 remains **NO-GO**.

`Vizium Space` in two consent texts and `Vizium Space registry` in the PDF certificate stay in
stream D. Fix them only with a new legal-document version and the matching backend change. The
welcome deploy did not edit those texts.

### Welcome header and short auth footer — confirmed 2026-09-24

Production SHA `b38e23a985951990a4336cd64e9cbfd670202b26`.
[Deploy UI to VPS #35936891806](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35936891806)
finished **success**. Checkout `git log -1` was that SHA. The runner line `forced update` was a
shallow fetch from `06ce015` onto this SHA, not a force-push. The build passed. The legal
fingerprint matched. Programs 7, 9, 11 and 12 passed. The Telegram registrar offline self-test
passed. The production registrar only checked the webhook and did not call `setWebhook`. SQL
showed only the previous NOTICE lines that objects already exist. No new confirmed technical
regression. `supabase-edge-functions` stayed running/healthy. The API gateway returned 401
without a key. The homepage, `index-D_8nYYIS.js` and `index-CiEg5Nm0.css` each returned 200.

An unauthenticated visit shows the start screen. The public name is «Пространство ВИЗИУМ».
The header contains only «Как это работает?» and «Поддержка». Sign-in opens from
«Войти или зарегистрироваться». Auth and registration have no «К описанию сервиса». A project
deep link keeps its address. Registration consents start unchecked, and marketing consent stays
optional. All five legal documents open without login. The welcome footer has the full legal
set. The auth and registration footer is the short set; consent links remain beside the
registration checkboxes. Mobile has no horizontal scroll, and the main button and legal links
are not covered. No OTP was sent and no account or business data was created.

Programs 1–11 stay **CLOSED**. This deploy does not reopen them. Program 12 stays **NO-GO**.
The publication does not close Articles 22 and 12, SMTP classification, stream D, or
authenticated regression. The differing operator email inside the versioned consent texts,
`Vizium Space`, and `Vizium Space registry` stay in stream D. This deploy did not edit legal
texts or Edge Functions. Fix those only with a new document version, a new fingerprint, a
reconsent decision, and a separate backend check.

Earlier registrar deploy `d300c9dfb6f8a082fb0fb389d3045642962f3f95` /
[Deploy UI to VPS #35844871086](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35844871086)
remains the evidence for the offline self-test step. Its bundle was `index-CqFVpmSW.js` /
`index-wPlvq3qs.css`.

### Mobile header and cookie clearance — confirmed 2026-09-24

Production SHA `015539deb2b8ac2eed744445b0689a9a1ed0f6ae`.
[Deploy UI to VPS #35971840070](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35971840070)
finished **success**. Checkout `git log -1` was that SHA. The runner line `forced update` was a
shallow fetch onto this SHA, not a force-push. The build passed. The legal fingerprint matched.
Programs 7, 9, 11 and 12 passed. The Telegram registrar offline self-test passed. The production
registrar did not call `setWebhook`. SQL showed no new errors. `supabase-edge-functions` stayed
running/healthy. The API gateway returned 401 without a key. The homepage, `index-Cxi7hSrq.js`
and `index-CY5zGd6t.css` each returned 200. No new external addresses, analytics, or trackers
were found.

The UI follow-up is complete and live verified. At 320 and 390 the header buttons sit to the
right of the mark, one under the other. From 768 px they share one row. Cookie UI sits below
the cards and legal links. At 390×568 the main action, footer, legal links, and cookie settings
stay reachable. All five legal routes open without login. The public name is «Пространство
ВИЗИУМ». No public Latin `VIZIUM` appeared on the checked screens.

Programs 1–11 stay **CLOSED**. This deploy does not reopen them. Program 12 stays **NO-GO**.
The publication does not close Articles 22 and 12, SMTP classification, stream D, or
authenticated regression. The differing operator email inside the versioned consents,
`Vizium Space`, and `Vizium Space registry` remain stream D for a later legal-document version.
This deploy did not edit those texts.

### Telegram webhook registrar — confirmed 2026-09-23

This note confirms only the deploy registrar fix. It does not close Telegram, Article 12, or
Program 12. Programs 1–11 were not reopened. Program 12 remains **NO-GO**.

Published registrar commit `62cf06b70c24ec5c4cc37a3d337f574360ebe252`.
[Deploy UI to VPS #35842657441](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35842657441)
finished **success**. The registrar exited 0 after one check. The webhook URL matched and the
queue was empty. `last_error_date` `2026-09-15T07:26:47Z` was classified as a historical
delivery error older than 24 hours. There were no retries for that historical error, no
`setWebhook` call, and no GitHub warning. The log did not contain the bot token, the webhook
secret, or the raw Telegram error text. After deploy the public homepage returned 200, the
API gateway returned the expected 401 without a key, and `supabase-edge-functions` stayed
running/healthy. No Telegram messages and no business data were created.

The offline self-test is now a required deploy step. Workflow commit
`d300c9dfb6f8a082fb0fb389d3045642962f3f95`.
[Deploy UI to VPS #35844871086](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35844871086)
finished **success**. The step runs immediately after checkout and before the build and other
production actions. It printed `Telegram webhook self-test passed`. The production registrar
ran only after that success, performed one state read, and exited 0. The log line `attempt 1/4`
is that single executed attempt, not four calls. `2026-09-15T07:26:47Z` was again classified as
a historical delivery error older than 24 hours. There was no `setWebhook` call, no warning, and
no secret leak. After deploy the homepage returned 200, the API gateway returned 401 without a
key, and Edge Functions stayed running/healthy. Programs 1–11 remain CLOSED. Program 12 remains
**NO-GO**. This does not close Telegram Article 12 or Program 12.

---

## LAUNCH STATUS

**NO-GO**

**Launch gate:** LEGAL / RKN COMPLIANCE (not `STRICT_RU_INFRA`).

Reason: Article 22 notification is **CONFIRMED NOT FILED**. Telegram is **KEEP** (owner 2026-09-22);
Article 12 for Telegram is **not** completed. SMTP / foreign-mailbox Article 12 status is
**LEGAL DETERMINATION REQUIRED**. Legal documents need a new version after these facts
(text not changed in this pass). Authenticated manual regression is incomplete (`F-LAUNCH-006`).
Administrative project deletion is **CLOSED / LIVE VERIFIED** (2026-09-26). `deleteUser` and studio
deletion are not part of that closure. Launch remains **NO-GO** until LEGAL / RKN items A–E.
Active CRITICAL = **0**. Active HIGH = **0**. Programs 1–11 remain **FINAL PASS / CLOSED**.
Program 8 avatars are **CLOSED / LIVE VERIFIED**. Program 12 remains **NO-GO**.
Primary IS location is owner-confirmed **MSK-1, Moscow, RF** (`186.246.9.139`). Timeweb S3
backups remain Russian (St Petersburg). No RKN compliance is claimed. Conditional GO is not GO.

GitHub, GitHub Actions, npmjs, Docker Hub, Let's Encrypt, Timeweb DNS and Zabbix are **not**
standalone launch blockers. No user personal-data flow into those services was established.

---

## STRICT_RU_INFRA — OWNER INFRASTRUCTURE INVENTORY (NOT THE LAUNCH GATE)

**Policy id:** `STRICT_RU_INFRA`  
**Launch-gate status:** **SUPERSEDED 2026-09-22.** Owner policy for GO / NO-GO is now
**LEGAL / RKN COMPLIANCE**. This section remains as a provider inventory. Foreign hosting of
CI/registries/DNS/monitoring/TLS issuance is **not** a launch blocker unless a legally relevant
personal-data flow or other concrete 152-ФЗ requirement is identified.

**Inventory status:** recorded; not used as `STRICT_RU_INFRA VERIFIED = PASS/FAIL` for launch.

### Policy statement

Owner requirement is explicit:

> **Final production architecture must not depend on foreign-hosted infrastructure for
> production operation unless the owner explicitly changes this policy later.**

This is **stricter than merely checking personal-data localization**. It is an owner
infrastructure policy. This ledger does **not** make legal claims under 152-ФЗ or any other
statute. Legal review remains a separate program (`F-LAUNCH-007`).

Default: **no exception.** Any later exception must be an explicit owner policy exception,
visible in this ledger, naming the dependency and the decision owner. Silence is not an
exception.

### Audit scope

Every production operational dependency is in scope, including:

- application hosting
- PostgreSQL
- Supabase services
- Storage
- backups
- replicas
- logs
- monitoring
- analytics
- SMTP / email
- DNS
- CDN
- CAPTCHA
- error tracking
- CI/CD
- CI logs / artifacts
- source / deployment infrastructure used operationally
- container registries
- package / build infrastructure where it creates a runtime dependency
- external APIs
- Telegram
- Git hosting

### Host-inherited geography

Anything hosted on the application's own VPS / domain **inherits the VPS geography** until that
geography is verified with evidence.

Examples: self-hosted fonts; static assets; own CAPTCHA; frontend; Edge Functions; database;
Storage if colocated.

If host country is `UNKNOWN`:

- status must **not** be `APPROVED — RUSSIA`
- status is `REVIEW REQUIRED — INHERITS HOST LOCATION`

`APPROVED — RUSSIA` is used only when evidence confirms Russian hosting geography. A self-hosted
or colocated fact is not that evidence.

### GOOGLE ANALYTICS — PROHIBITED

Explicit project decision, unchanged:

- Google Analytics = **PROHIBITED**
- Google Tag Manager with Google telemetry = **PROHIBITED**
- Firebase Analytics = **PROHIBITED**

Analytics remains **NOT SELECTED**. Yandex Metrica is **not** auto-approved. Any future analytics
must pass a provider / data-flow audit first.

Provider audit criteria: legal entity; data centre geography; actual storage geography;
processing geography; subprocessors; cookies and `localStorage` usage; IP and user identifiers;
event payload contents; retention; export capability; cross-border transfers; consent
requirements.

### Telegram — two separate questions

| Question | Status |
|---|---|
| TELEGRAM TECHNICAL SECURITY | ALREADY VERIFIED / CLOSED — see [`SECURITY_MIGRATION_STATUS.md`](SECURITY_MIGRATION_STATUS.md). Do not reopen technical Waves. |
| TELEGRAM EXTERNAL INFRA / DATA FLOW | **LAUNCH BLOCKER** under LEGAL / RKN — `F-LAUNCH-010` / Art. 12. Owner decision **KEEP**. |

Under LEGAL / RKN COMPLIANCE, Telegram is a launch blocker **because it is an actual
foreign personal-data recipient**. Owner decision 2026-09-22: **KEEP**. Do not propose
REMOVE/REPLACE unless the owner later changes this. KEEP requires a separate Article 12
notification. Direct Bot API counterpart is Telegram Messenger Inc. (Bot Developer Terms).
**Do not treat BVI/UAE group-company sharing in Telegram Privacy §8.2 as this operator’s
destination countries.** Inc. jurisdiction, postal address, Bot API storage/processing
countries, applicable foreign law, and ч. 5 contacts remain **UNVERIFIED**. Product notices:
title + cabinet link. Inbound bot support text remains. Technical Waves remain CLOSED.

### GitHub / GitHub Actions

Classification: **REVIEW REQUIRED (inventory)**. This is **not** a vulnerability and **not** a
LEGAL / RKN launch blocker (no user personal-data flow established).

Recorded separately (do not collapse):

| Surface | Current fact | Classification |
|---|---|---|
| GitHub repository hosting | source of record | REVIEW REQUIRED (inventory) |
| Actions control plane | GitHub-hosted orchestration | REVIEW REQUIRED (inventory) |
| Actions secrets | stored on GitHub | REVIEW REQUIRED (inventory) |
| Self-hosted runner | jobs execute on self-hosted Linux runner | **APPROVED — RUSSIA** (execution on MSK-1). This does **not** by itself make the whole CI infrastructure Russian. |
| CI logs | step output stored on GitHub | REVIEW REQUIRED (inventory) |
| Artifacts / cache | none found in workflows | REVIEW REQUIRED — currently unused |
| Deployment transport | GitHub → runner → VPS | REVIEW REQUIRED (inventory) |

No KEEP / REPLACE / MIGRATE decision is required for GO under LEGAL / RKN COMPLIANCE.

### Known foreign-infrastructure exposure in the current repository

| Path | Carries production user data? | Current state |
|---|---|---|
| `supabase/functions/backup-to-gdrive/` → Google Drive | designed to; would have carried backups | **REMOVED** Program 10 (`F-OPS-003` CLOSED). Directory deleted; deploy no longer syncs; live volume deleted. HTTP POST returns 500 (missing worker). |
| Telegram Bot API | PD after minimization: chat_id; event title; cabinet URL/project UUID; inbound bot text+media; `/menu` project names; bind/inbound role (see `RKN_FILING_PACK.md`) | active — TELEGRAM = **KEEP**. EXTERNAL INFRA / DATA FLOW = LAUNCH BLOCKER (`F-LAUNCH-010`). **Article 12 recipient.** |
| GitHub / GitHub Actions | source, secrets, control plane, CI logs, deploy transport | inventory only — **not** a launch blocker (no user PD flow). `F-OPS-004` retained as ops finding |
| Build-time registries (npm, Docker Hub, `deno.land`, `esm.sh`) | no user content | REVIEW — `F-SUPPLY-004`; in scope where they create a runtime dependency |
| DNS, registrar, TLS issuer | no user content; metadata only | DNS operator Timeweb (NS names, DC still REVIEW REQUIRED); TLS issuer Let's Encrypt (`C=US` on cert); registrar TIMEWEB-RU **APPROVED — RUSSIA** |

---

## PROVIDER / DATA-FLOW REGISTER

Status values: `APPROVED — RUSSIA` · `REVIEW REQUIRED` · `REVIEW REQUIRED — INHERITS HOST LOCATION` ·
`REVIEW REQUIRED / LAUNCH BLOCKER` · `FOREIGN — REMOVE/REPLACE` ·
`REMOVED / NOT CURRENT PRODUCTION DEPENDENCY` · `NOT SELECTED` · `NOT APPLICABLE` · `UNKNOWN`

**Country is never guessed.** `UNKNOWN` remains `UNKNOWN` until verified against provider
documentation, contracts or console evidence. A comment in a repository script is a lead, not
proof of geography.

**Host-inherited rule.** Colocated services inherit VPS geography. While that geography is
`UNKNOWN`, they are `REVIEW REQUIRED — INHERITS HOST LOCATION`, never `APPROVED — RUSSIA`.
Owner confirmation **2026-09-22**: this VM is Timeweb Cloud **MSK-1, Moscow, Russian Federation**
(`186.246.9.139`). Host-inherited application rows are therefore `APPROVED — RUSSIA`. GitHub
control-plane rows are **not** host-inherited.

This register is derived from repository content, live DNS/TLS/WHOIS, official provider
documentation dated **2026-09-19**, and owner VPS-AZ confirmation **2026-09-22**.
`APPROVED — RUSSIA` count in this snapshot: **10**
(VPS MSK-1; frontend; PostgreSQL; Supabase services; Storage; fonts/static; CAPTCHA;
self-hosted runner execution; Timeweb Cloud Object Storage S3; registrar TIMEWEB-RU).

| Provider / component | Purpose | Data sent | Contains PD? | Contains user content? | Storage country | Processing country | Legal entity / jurisdiction | Subprocessors known? | Cross-border transfer? | Production dependency? | Current status | Evidence | Decision |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| VPS / hosting provider | runs the entire production stack | everything | yes | yes | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | Timeweb Cloud — ООО «ТАЙМВЭБ.КЛАУД», ИНН 7810945525, Innopolis (official offer https://timeweb.cloud/legal checked 2026-09-19). **Legal entity ≠ VM AZ.** | no | no | yes | **APPROVED — RUSSIA** | OWNER CONFIRMATION 2026-09-22: Timeweb Cloud **MSK-1**, Moscow, Russian Federation, IP `186.246.9.139`, hostname `msk-1-vm-10cu`. Official AZ table still lists AMS/FRA as *possible* Timeweb zones; **this VM** is confirmed MSK-1. Use this location on the Article 22 form. | none for geography; still a Timeweb processor |
| Frontend SPA / own origin | application UI | session traffic | yes | yes | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | follows VPS | n/a | no | yes | **APPROVED — RUSSIA** | inherits owner-confirmed MSK-1 host | colocated |
| PostgreSQL (`supabase-db` container) | primary database | all application data | yes | yes | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | follows VPS | n/a | no | yes | **APPROVED — RUSSIA** | SOURCE REVIEW: `deploy-ui.yml` runs `docker exec supabase-db psql`. LIVE VPS 2026-09-18 Program 2E: `supabase-db` has **no** host PortBindings. Public TCP 5432/6543 was **Supavisor** (`supabase-pooler`), not this container. Inherits MSK-1. | colocated; Article 22 database location |
| Supabase self-hosted services (GoTrue, PostgREST, Realtime, Edge Functions, proxy, Studio) | application platform | all application traffic | yes | yes | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | self-hosted, no vendor processing | n/a | no (self-hosted) | yes | **APPROVED — RUSSIA** | SOURCE REVIEW: compose overlays, `/root/supabase/docker` paths. Inherits MSK-1. | colocated |
| Supabase Storage buckets (`project-files`, `chat-attachments`, `avatars`, `consent-logs`) | production object storage | uploaded files, chat attachments, avatars, consent certificates | yes | yes | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | self-hosted | n/a | no | yes | **APPROVED — RUSSIA** | SOURCE REVIEW: `services/storagePaths.ts:4–9`. Inherits MSK-1. | colocated |
| Fonts and static assets | UI typography and images | none outbound | no | no | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | follows VPS | n/a | no | yes | **APPROVED — RUSSIA** | SOURCE REVIEW: `public/fonts/`, `public/brief-styles/`; no third-party font or image origin in production code. Inherits MSK-1. | self-hosted on proven RF host |
| CAPTCHA (`otp-captcha`) | OTP abuse control | arithmetic challenge, no third party | no | no | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | self-implemented | n/a | no | yes | **APPROVED — RUSSIA** | SOURCE REVIEW: `supabase/functions/otp-captcha/`. Inherits MSK-1. | own implementation |
| Backup object storage (`S3_ENDPOINT` / `S3_BUCKET`) | encrypted backup destination | full DB dump + Storage archive | yes | yes | Russia — St Petersburg | Russia — St Petersburg | Timeweb Cloud | no | no for this service (S3 not offered outside RF) | yes | **APPROVED — RUSSIA** | Official FAQ https://timeweb.cloud/services/s3-storage (2026-09-19): «Для хранилища S3 мы используем дата-центры России — пока это только Санкт-Петербург.» AZ matrix same date: S3 ✅ only SPB-1/2/3/4; ❌ MSK-1, AMS-1, FRA-1, BUF-2. Production endpoint `s3.twcstorage.ru`; Object Lock COMPLIANCE 14d; AES-256-CBC ciphertext. Proves **this product’s** geography (S3 cannot be ordered outside RF). Does **not** prove VPS AZ. | keep; do not delete the only off-host backup |
| Backup replica (`REPLICA_S3_ENDPOINT`) | optional second copy | same as backup | yes | yes | UNKNOWN if ever configured | UNKNOWN | UNKNOWN | no | UNKNOWN | optional | UNKNOWN | SOURCE REVIEW: `.github/scripts/validate-backup-env.py:21–22`. Stale `vps-install-dr.sh` comment mentioned Yandex; that is **not** active provider evidence | confirm whether configured at all; if yes, verify geography. Owner attestation: Yandex Object Storage is not current production |
| SMTP provider | OTP mail, invitations | recipient address, OTP code, invitation HTML (designer name, project name) | yes | partly (invitation text) | OWNER CONFIRMED 2026-09-23: Яндекс 360 для бизнеса, tariff «Минимальный» | OWNER CONFIRMED 2026-09-23: Яндекс 360 для бизнеса, tariff «Минимальный» | MX `mx.yandex.net` (live 2026-09-19). Yandex 360 official (https://yandex.ru/support/yandex-360/business/admin/ru/security/personal-data, 2026-09-19) states 360 data is stored in DCs in Russia. **Owner 2026-09-23: product is «Яндекс 360 для бизнеса», tariff «Минимальный», license model, contract exists. The Yandex legal entity on the contract is not established in this note. This is not a finding of no further international delivery.** Privacy 5.6 claims Yandex in RF. | no | **SMTP CROSS-BORDER = LEGAL DETERMINATION REQUIRED.** Do not mark Art. 12 NO from sender nationality. Recipients may use Gmail/Outlook. | yes | REVIEW REQUIRED / LAUNCH BLOCKER (legal determination) | LIVE DNS 2026-09-19: apex MX 10 `mx.yandex.net`. Read-only 2026-09-23: submission host `smtp.yandex.ru` port 587 STARTTLS; status `PROVIDER AND PRODUCT CONFIRMED; CONTRACT EXISTS; LEGAL SMTP CLASSIFICATION PENDING COUNSEL`. OTP must not be broken. Foreign mailbox delivery is a counsel question, not a geography inference from MX or from the submission host. | owner + counsel: SMTP product panel + Art. 12 foreign-mailbox determination |
| Telegram Bot API (`api.telegram.org`, optional `TELEGRAM_API_BASE` proxy) | admin and user notifications; inbound bot support | after minimization: chat_id; event title; cabinet URL/project UUID; inbound bot text+media; `/menu` project names; bind/inbound role | yes | **yes** (inbound bot content; not product-notice bodies) | **UNVERIFIED** (Bot API storage country) | **UNVERIFIED** | Direct counterpart: Telegram Messenger Inc. (https://telegram.org/tos/bot-developers). Privacy §8.2 group companies (BVI / Dubai) = Telegram onward sharing, **not** proven operator destinations | group sharing disclosed, not operator destinations | **yes — actual PD cross-border to Telegram Messenger Inc. via Bot API** | yes | REVIEW REQUIRED / LAUNCH BLOCKER | SOURCE REVIEW 2026-09-22: owner **KEEP**. Destination countries **UNVERIFIED**. Do not file BVI/UAE by inference. Art. 12 ч. 4 п. 1 = Art. 22 **notification** date/number, not register entry. ч. 10 vs ч. 11 after destinations are verified. Request letter prepared, not sent. | KEEP. Obtain ч. 5 from Telegram. Do not remove. |
| Google Drive backup (`backup-to-gdrive`) | legacy cross-border backup | would have carried full backups | n/a | n/a | n/a | n/a | n/a | n/a | no | **no** | **REMOVED / NOT CURRENT PRODUCTION DEPENDENCY** | Program 10: Git directory deleted; `deploy-ui.yml` stops sync and `rm -rf` leftover volume; live dir ABSENT | `F-OPS-003` CLOSED. Do not reintroduce. |
| Google OAuth token endpoint (`oauth2.googleapis.com`) | was auth for the above | n/a | n/a | n/a | n/a | n/a | n/a | n/a | no | **no** | **REMOVED / NOT CURRENT PRODUCTION DEPENDENCY** | removed with `F-OPS-003` | no remaining Google OAuth production path |
| Yandex Object Storage (historical) | former object storage / s3cmd | n/a — not used in current production | n/a | n/a | n/a | n/a | n/a | n/a | no | **no** | **REMOVED / NOT CURRENT PRODUCTION DEPENDENCY** | OWNER CONFIRMATION 2026-09-18: old Yandex Object Storage fully removed; old Yandex Cloud infrastructure removed; associated access keys revoked/removed; no replacement key created; current architecture does not use Yandex Object Storage. Source: `0baea3a` removed product support. Stale comment in `scripts/vps-install-dr.sh` is a cleanup candidate, not active evidence | not `APPROVED — RUSSIA`. Historical plaintext of a revoked key remains in git (`F-SUPPLY-005` CONTAINED / SCANNER VERIFIED) |
| GitHub repository hosting | source of record | source code, issues, metadata | no user PD established | no | foreign | foreign | foreign | no | yes (code and metadata) | yes for delivery | REVIEW REQUIRED (inventory; **not** a launch blocker) | SOURCE REVIEW: remote `github.com/nikitakozlovskiy49-cmd/vizium-space` | `F-OPS-004`. No user PD flow. Not a LEGAL/RKN GO blocker. |
| GitHub Actions control plane | workflow orchestration | job metadata | no user PD established | no | foreign | foreign | foreign | no | yes | yes for delivery | REVIEW REQUIRED (inventory; **not** a launch blocker) | SOURCE REVIEW: `.github/workflows/` | not an Art. 12 recipient |
| GitHub Actions secrets | CI secret storage | secret names and values on GitHub | operator secrets | no | foreign | foreign | foreign | no | yes | yes for delivery | REVIEW REQUIRED (inventory; **not** a launch blocker) | SOURCE REVIEW: e.g. `S3_ENDPOINT` / `S3_BUCKET` in `backup-systemd-setup.yml:33–34` | `F-OPS-004` ops finding; not user PD |
| Self-hosted Actions runner | job execution | checkout, build, deploy, backup jobs | no user PD established in workflow context | no | Russia — Moscow (MSK-1) | Russia — Moscow (MSK-1) | follows runner host (same VPS) | n/a | no for execution host | yes for delivery | **APPROVED — RUSSIA** (execution host only) | SOURCE REVIEW: all five workflows `runs-on: [self-hosted, linux]`; `/opt/actions-runner` on this VPS. Inherits MSK-1. **Does not** make GitHub control plane / logs / secrets Russian. | execution on own Linux runner ≠ Russian CI control plane |
| GitHub Actions CI logs | workflow log retention | step stdout/stderr | no user PD established | no | foreign | foreign | foreign | no | yes | yes for delivery | REVIEW REQUIRED (inventory; **not** a launch blocker) | SOURCE REVIEW: no artefact upload; step text still lands in GitHub-hosted logs | `F-OPS-004` |
| GitHub Actions artifacts / cache | build cache and uploaded artefacts | none currently | no | no | n/a | n/a | n/a | n/a | none found | currently unused | REVIEW REQUIRED | SOURCE REVIEW: only `actions/checkout`, pinned by commit SHA; no `upload-artifact`, `download-artifact` or `actions/cache` | inventory only; classify if ever used; not a GO condition |
| Deployment transport | GitHub → runner → VPS | source checkout, built assets, Edge sync | no user PD established | no | mixed — GitHub + runner + VPS | mixed | mixed | no | yes (control plane) | yes | REVIEW REQUIRED (inventory; **not** a launch blocker) | SOURCE REVIEW: `deploy-ui.yml` | `F-OPS-004` |
| GitFlic (source mirror) | secondary source mirror | source code only | no | no | UNKNOWN | UNKNOWN | UNKNOWN | no | UNKNOWN | optional | REVIEW REQUIRED | SOURCE REVIEW: `scripts/vizium-gitflic-mirror.sh`, skips unless `GITFLIC_SSH_URL` is set | confirm whether enabled and verify geography |
| DNS provider | name resolution for `vizium-space.ru`, `api.vizium-space.ru` | query metadata | no | no | UNKNOWN | UNKNOWN | Timeweb DNS (`ns1/ns2.timeweb.ru`, `ns3/ns4.timeweb.org`); Timeweb Cloud also operates AMS/FRA | no | UNKNOWN | yes | REVIEW REQUIRED (inventory; **not** a launch blocker) | LIVE DNS 2026-09-19 Google DNS: NS ns1/ns2.timeweb.ru, ns3/ns4.timeweb.org. TCI WHOIS same NS. Query metadata is not a user-PD Art. 12 flow. | none for LEGAL/RKN GO |
| Domain registrar | domain registration | registrant data | operator data, not user PD | no | Russia (ccTLD registrar function) | Russia (accredited .RU registrar) | TIMEWEB-RU / “TimeWeb.Domains” LLC (TCI WHOIS 2026-09-19) | n/a | no | yes | **APPROVED — RUSSIA** | Official TCI WHOIS https://tcinet.ru/whois/?domain=vizium-space.ru&action=yes (2026-09-19): `registrar: TIMEWEB-RU`, `org: “TimeWeb.Domains” LLC`, created 2026-01-19, paid-till 2027-01-19. Proves accredited .RU registrar identity. Does **not** prove physical DC of the registrar control panel. | none |
| TLS certificate issuer | HTTPS certificates | hostnames | no | no | n/a (public cert metadata) | ACME / Let's Encrypt — cert `C=US` | Let's Encrypt (US non-profit) | n/a | ACME validation | yes | REVIEW REQUIRED (inventory; **not** a launch blocker) | LIVE TLS Program 3 + Program 12: issuer Let's Encrypt `C=US`. Hostnames only; not a user-PD recipient. Do not break Caddy automatic HTTPS. | `F-LAUNCH-011` demoted from GO blocker |
| Monitoring / APM | Timeweb Zabbix agent + local health timer | host metrics to Timeweb Zabbix servers | no application PD established in agent config | no | UNKNOWN | UNKNOWN | Timeweb Cloud IPs `92.53.116.12/111/119`; country UNKNOWN | no | UNKNOWN | yes (panel graphs) | REVIEW REQUIRED (inventory; **not** a launch blocker) | LIVE Program 10: `zabbix-agent-timeweb`; `Server=` those IPs; DenyKey set. No application PD established in agent config. | none for LEGAL/RKN GO |
| Analytics | — | — | — | — | — | — | — | — | — | none | **NOT SELECTED** (final) | Program 12: no GA/GTM/Firebase/Sentry/Hotjar/Google Fonts runtime. Launch with analytics **disabled**. Yandex Metrica not selected. | do not add a provider before a provider / data-flow audit |
| Error / crash tracking | — | — | — | — | — | — | — | — | — | none found | NOT APPLICABLE | SOURCE REVIEW: no Sentry or equivalent in repo | if added later, must pass a provider / data-flow audit first |
| CDN | — | — | — | — | — | — | — | — | — | none found | NOT APPLICABLE | SOURCE REVIEW: no third-party CDN; static assets served from own origin (see fonts / frontend rows) | own-origin assets inherit MSK-1 (APPROVED — RUSSIA via fonts/frontend rows) |
| File-hash threat intelligence (`FILE_TIP_URL`) | optional upload reputation check | SHA-256 of uploaded file | no (hash only) | no | UNKNOWN | UNKNOWN | UNKNOWN | no | UNKNOWN | optional, not configured | UNKNOWN | SOURCE REVIEW: `supabase/functions/file-hash-tip/`; earlier audit recorded the variable as absent in production | confirm it stays unset, or verify geography before enabling |
| npm registry | each Deploy UI `npm ci` | none outbound | no | no | foreign | foreign | npmjs.org | n/a | yes (operational deploy) | yes | REVIEW REQUIRED (inventory; **not** a launch blocker) | `deploy-ui.yml` runs `npm ci` + `npm audit` against `registry.npmjs.org`. No user PD. | `F-LAUNCH-012` demoted from GO blocker |
| Docker Hub (`node:20-bookworm`, `alpine:3.20`) | deploy job containers | none outbound | no | no | foreign | foreign | Docker Inc | n/a | yes (operational deploy) | yes | REVIEW REQUIRED (inventory; **not** a launch blocker) | Deploy UI pulls `alpine:3.20` and `node:20-bookworm`. No user PD. | `F-LAUNCH-012` demoted from GO blocker |
| `deno.land` / `esm.sh` | Deno module imports in Edge functions | none outbound | no | no | foreign | foreign | foreign | n/a | commented only after Program 10 | no remaining runtime fetch from those hosts in live functions | REVIEW REQUIRED | SOURCE REVIEW: former `backup-to-gdrive` imports **removed**; `telegram-bot/index.ts` import commented | `F-SUPPLY-004` residual comments; not a live Google Drive path |
| Yandex Maps (outbound link) | user clicks through to a map of the project address | project address in the URL the user opens | yes, if the user clicks | no | third-party site | third party | separate operator | n/a | user-initiated navigation | no | REVIEW REQUIRED | SOURCE REVIEW: `components/ProjectOverview.tsx:308` | not auto-approved because the operator is Russian-facing; decide whether an address-bearing outbound link needs a notice |
| `t.me` deep links | Telegram bot linking and contact | link target only | no | no | third party | third party | foreign | n/a | user-initiated navigation | yes | REVIEW REQUIRED / LAUNCH BLOCKER | SOURCE REVIEW: `Auth.tsx:514`, `telegram-link/index.ts:37`, `DocumentationCenter.tsx:1127` | assess with `F-LAUNCH-010`; no technical Telegram change now |
| `picsum.photos`, `images.unsplash.com` | historical mock data | none | no | no | foreign | foreign | foreign | n/a | none | no — dead code | NOT APPLICABLE | SOURCE REVIEW: only in `services/mockData.ts`, which has zero importers | confirm during cleanup; do not ship |

### STRICT_RU_INFRA classification counts (this snapshot)

Counts are ledger classifications, not vulnerability counts. Country cells that remain
`UNKNOWN` are counted even when the row is host-inherited.

| Class | Count |
|---|---|
| `APPROVED — RUSSIA` | **10** — VPS MSK-1 Moscow; frontend; PostgreSQL; Supabase services; Storage; fonts/static; CAPTCHA; self-hosted runner execution; Timeweb Cloud S3 (St Petersburg); registrar TIMEWEB-RU |
| `UNKNOWN` (row status) | **2** — optional backup replica (unused); optional `FILE_TIP_URL` (unset) |
| `REVIEW REQUIRED — INHERITS HOST LOCATION` | **0** — host geography confirmed MSK-1 |
| `REVIEW REQUIRED / LAUNCH BLOCKER` | **2** — Telegram Bot API; `t.me` (same Art. 12 question). SMTP is a **legal disposition** blocker until the mail product is proven, not because MX is “foreign by default” |
| `REVIEW REQUIRED` (other) | **4** — GitFlic (optional unused); artifacts/cache unused; `deno.land`/`esm.sh` residual comments; Yandex Maps outbound link |
| `FOREIGN — REMOVE/REPLACE` | **0** — Google Drive backup and Google OAuth **REMOVED** (`F-OPS-003` CLOSED) |
| `REMOVED / NOT CURRENT PRODUCTION DEPENDENCY` | **3** — historical Yandex Object Storage; `backup-to-gdrive`; Google OAuth |
| `NOT SELECTED` | **1** — analytics (final launch decision: none) |
| `NOT APPLICABLE` | **3** — error tracking, CDN (none found), picsum/unsplash dead code |

**Provider geography UNKNOWN (operational production dependency = yes):** still **>0** (DNS NS DC, Zabbix server, SMTP product).

Hard-policy **launch** dependencies under LEGAL / RKN: Art. 22 unfiled; Telegram if PD continues;
SMTP disposition; legal-document versions; authenticated regression. GitHub control plane;
Let's Encrypt; npmjs; Docker Hub; Timeweb DNS NS; Zabbix are inventory, not GO blockers.

VPS; frontend; PostgreSQL; Supabase services; Storage; fonts/static; CAPTCHA; backup S3; self-hosted runner execution; registrar — **APPROVED — RUSSIA**. SMTP product; DNS NS; Zabbix server — still unproven.

TLS issuer Let's Encrypt shows `C=US` on the live certificate; that is issuer jurisdiction
evidence, not proof of where application data is stored.

**Provider geography UNKNOWN (optional / unused):** **3** — backup replica; GitFlic; `FILE_TIP_URL`.

**Known foreign operational dependencies (not UNKNOWN, still blockers or remove/replace):**
Telegram Bot API; `t.me`; GitHub repository hosting; Actions control plane; Actions secrets;
CI logs; deployment transport. Google Drive backup **REMOVED**. npm / Docker Hub remain
delivery/build dependencies (`F-SUPPLY-004`).

GO under **LEGAL / RKN COMPLIANCE** does not require every foreign operational dependency to be
Russian. It requires the Article 22 / Article 12 / document / SMTP / regression items in
LAUNCH STATUS.

---

## RUSSIA DATA FLOW MAP

**Status: PARTIAL** — own-host flows inherit owner-confirmed MSK-1 (Moscow, RF). Telegram remains
foreign PD. SMTP is RF-claimed, product unproven. Full retention inventory remains incomplete.

| # | Flow | Data categories | PD? | Source | Destination | Country | Purpose | Retention | Review state |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Registration / OTP | email, OTP code, captcha answer, IP at consent time | yes | browser | GoTrue + `otp-captcha` + SMTP | Moscow RF (app); SMTP product unproven | account creation | UNKNOWN | PARTIAL — host proven; SMTP product open |
| 2 | Consent recording | consent flags, document version and hash, IP, generated PDF | yes | browser → `generate-legal-docs` | `consent_logs`, `consent-logs` bucket | Moscow, RF | legal proof of consent | ≥3 years (Privacy 7.5) | PARTIAL |
| 3 | Profile | name, phone, city, education, bio, avatar | yes | browser | `profiles`, `avatars` bucket | Moscow, RF | account profile | account lifetime | PARTIAL |
| 4 | Project | address, area, description, client email, participants | yes | browser | `projects` | Moscow, RF | project delivery | project/account lifetime | PARTIAL |
| 5 | File upload | file bytes, file name, SHA-256, uploader id | yes (content may contain PD) | browser | `project-files` bucket + `files` | Moscow, RF | project materials | project lifetime | PARTIAL |
| 6 | Signed URL issuance | object path, expiry | indirect | Edge / client SDK | browser | Moscow, RF (issuer) | temporary file access | short-lived by design | PARTIAL |
| 7 | Project chat | message text, attachments, sender id | yes | browser | `messages`, `chat-attachments` | Moscow, RF | collaboration | UNKNOWN | PARTIAL |
| 8 | Support (authenticated) | message text, attachments, user id | yes | browser | `support_messages` | Moscow, RF | support | UNKNOWN | PARTIAL |
| 9 | Guest support | message text, optional contact detail, attachments, guest session id | yes | anonymous browser | `guest-support` → `support_messages`, `chat-attachments` | Moscow, RF | pre-sales support | session default 30 days; message retention UNKNOWN | PARTIAL |
| 10 | Chat moderation alert | matched category, actor id, alert id | yes (identifiers) | DB trigger → `notify-chat-moderation` | `moderation_alerts` → Telegram | partly foreign | content moderation | UNKNOWN | Art. 12 KEEP (title-only Telegram) |
| 11 | Telegram notification | chat_id; event title; cabinet URL; inbound bot text+media; `/menu` names; bind/inbound role | yes | Edge (service_role) + inbound webhook | `api.telegram.org` | foreign; destination countries **UNVERIFIED** (BVI / UAE group sharing is not a proven operator destination) | notify participants / inbound support | Telegram-side not controlled | **KEEP**. `F-LAUNCH-010` + Art. 12 pack. Do not remove. |
| 12 | SMTP email | recipient address, OTP or invitation body (designer name, project name) | yes | GoTrue / `invite-client` | Yandex SMTP | RF claimed; product unproven | account and invitation mail | provider-side UNKNOWN | **SMTP CROSS-BORDER = LEGAL DETERMINATION REQUIRED** (foreign recipient mailboxes) |
| 13 | Analytics | none today | n/a | n/a | n/a | n/a | n/a | n/a | SATISFIED — none |
| 14 | Application and platform logs | error codes; possible identifiers | UNKNOWN | Edge, DB, proxy, host | host log sinks (MSK-1) + Timeweb Zabbix metrics | logs: Moscow RF; Zabbix server UNKNOWN | diagnostics | Docker json + logrotate 50M×3; journald 500M/14d | Zabbix geography still open |
| 15 | Backups | full DB dump + Storage archive, encrypted | yes | VPS | local `/var/backups/vizium` (MSK-1) + Timeweb S3 (`s3.twcstorage.ru`, SPB) | Russia | disaster recovery | 6 local generations; S3 Object Lock COMPLIANCE 14d | Program 10 restore PASS; geography PASS for these destinations |
| 16 | CI/CD | source code, workflow logs, job metadata, secrets | no user PD established | GitHub → self-hosted runner → VPS | GitHub control plane + own VPS MSK-1 | partly foreign | build and deploy | GitHub-side UNKNOWN | `F-OPS-004`. **Not an Art. 12 PD recipient.** KEEP / REPLACE / MIGRATE is not required for GO |

Cross-border PD: **flow 11 = yes (Telegram)**; flow 12 = SMTP / foreign-mailbox **LEGAL DETERMINATION REQUIRED**; flow 16 = not user PD. Under LEGAL / RKN COMPLIANCE, flow 11 is a launch blocker until the Article 12 procedure for Telegram KEEP is complete. Flow 16 is inventory, not a GO blocker.

---

## OPEN FINDINGS COUNTS

Severity is **security severity**. Launch/SEO/accessibility/performance items carry a separate
`launch blocker` flag so that a low-security item can still block release.

| Severity | Open |
|---|---|
| CRITICAL | 0 |
| HIGH | 0 |
| MEDIUM | 0 open (accepted residuals: `F-VPS-003`, `F-ABUSE-002`; `F-SUPPLY-001` is INFO) |
| LOW | accepted residuals only (`F-AUTH-001`, `F-WEB-002`, `F-WEB-004`) |
| INFO | `F-SUPPLY-001` (react-router advisories, not reachable) |
| **Total severity-bearing open vulns** | **0 CRITICAL / 0 HIGH** |

Separately tracked, **not** counted as vulnerabilities:

| Class | Count |
|---|---|
| REQUIRED VERIFICATION still blocking GO | 5 — `F-LAUNCH-007` Art. 22 **CONFIRMED NOT FILED**; Telegram Art. 12 KEEP procedure (`F-LAUNCH-010`); SMTP / foreign-mailbox legal determination; legal-document new version; `F-LAUNCH-006` authenticated regression |

Launch blockers under **LEGAL / RKN COMPLIANCE**: **A** Article 22 not filed; **B** Telegram KEEP — Article 12 procedure incomplete (destinations UNVERIFIED); **C** SMTP / foreign-mailbox legal determination required; **D** legal documents require a new version; **E** authenticated manual regression incomplete. **Not** launch blockers: GitHub, GitHub Actions, npmjs, Docker Hub, Let's Encrypt, Timeweb DNS, Zabbix (no user PD flow established). VPS/DB/Storage geography **CLOSED** as MSK-1 Moscow. S3 backups **CLOSED** as RF / St Petersburg. SEO `F-LAUNCH-001/002/004` **CLOSED**. No RKN compliance is claimed. Telegram is not proposed for removal.

`F-SUPPLY-005` is HIGH historical / **CONTAINED / SCANNER VERIFIED** and is **not** counted as
open HIGH. Historical plaintext remains in git. `F-SUPPLY-003` is **CLOSED**.
`F-SUPPLY-006` is **FIXED / DEPLOYED / VERIFIED**. `F-SUPPLY-008` is HIGH historical/local
**CONTAINED / CLOSED**. Program 1 is **FINAL PASS / CLOSED**. Program 2 perimeter is
**FINAL PASS / CLOSED**. Program 3 host/container/TLS is **FINAL PASS / CLOSED**. Program 4
database RLS/grants/RPC is **FINAL PASS / CLOSED**. Program 5 authorization/IDOR is
**FINAL PASS / CLOSED**. Program 6 Edge/API security is **FINAL PASS / CLOSED**. Program 7
auth/abuse/DoS is **FINAL PASS / CLOSED**. Program 8 Storage is **FINAL PASS / CLOSED**.
Program 9 CSP/browser is **FINAL PASS / CLOSED**. Program 10 ops/backup/DR is
**FINAL PASS / CLOSED**. Active
confirmed HIGH = 0. `LAUNCH STATUS` remains **NO-GO** (LEGAL / RKN COMPLIANCE gate).
Administrative project deletion is **CLOSED / LIVE VERIFIED** and is not that gate.

<a id="administrative-project-deletion"></a>

### Administrative project deletion — CLOSED / LIVE VERIFIED

The defect was a bucket-scoped Storage copy: it wrote `jobs/...` inside the source bucket.
`execute-project-deletion` now copies with an explicit `destinationBucket` of `deletion-archive`.
`project_deletion_archive_destination_ok` requires a real object there before archive finish,
database commit, and cleanup completion. Commit is refused without that full destination set.
The same commit inserts the archive row and sets `archive_id` in the update that moves the job
to source cleanup; Edge starts source cleanup only from that status. `finish_cleanup` accepts
only the cleanup status, or a job that is already `completed`, rechecks the destination objects,
and marks that archive `COMPLETED` before the job becomes `completed`.

This does not close `deleteUser`, `archiveAndExecuteDeletion` for a user, or studio deletion.
Program 8 does not close this item. It is not a Telegram issue.

Evidence recorded 2026-09-26, with no new deletion, repair, deploy, or other production mutation:

- Corrective deploy [36189333203](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/36189333203) succeeded on `b15f0a9f5539060d9205f80f96061aa53be54f7f`. It applied `20260925143000_project_deletion_jobs.sql` and `20260925180000_project_deletion_archive_guard.sql`, reported `PROJECT_DELETION_DEPLOY_SELFTEST_OK`, synced `execute-project-deletion`, and reported `PROJECT_DELETION_PROBES_NO_NEW_JOB`. Those probes include rejection of unknown fields. The published bundle is `index-DIcdNtrO.js`. Commits after that SHA through `e8054c60703086c328853744d82feee02a3e6938` do not change the Edge function, the guard, or the client deletion contract. A live read of that bundle found no service-role key and no `jobs/` path.
- The first synthetic archive was repaired by Program 10 discover [36211207563](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/36211207563) and apply [36211309426](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/36211309426): one completed job, one `COMPLETED` archive, two destination copies, zero strays, zero source originals, and no database writes.
- The second synthetic project, read back without a new mutation: one job, `completed`, items/copied/cleaned 2/2/2, empty error code, one archive `COMPLETED` (`admin_project`), two new destination copies, the previous two repaired copies unchanged, zero source objects, zero strays, zero project rows, and no second job or archive. One authenticated continue stayed `completed` with the same counters and no new copy, job, or archive. After reload the project is absent. The UI shows two completed operations and none in progress. No real project or personal data was used. One owner-initiated OTP email opened the manual admin session. Automated OTP: 0. Application SMTP scenarios: 0. Telegram messages: 0.

Limits that do not reopen the defect:

- `LIVE REQUEST BODY CAPTURE: NOT RECORDED`. The begin contract is verified together by the client sending only `project_id`, the bundle check above, Edge rejection of unknown fields, the negative probes, exactly one job from the double confirmation, and two items built by the server from database rows.
- `LIVE TRANSIENT STORAGE FAULT: NOT INJECTED`. Retry remains verified by Edge, SQL, and concurrency tests.
- `deletion-archive` retention is not decided here. It remains a question for counsel.
- Existing archive, job, and audit evidence is kept.
- Program 12 remains **NO-GO**.

`STRICT_RU_INFRA` is **not** the launch gate (owner policy 2026-09-22). GitHub / npm / Docker Hub /
Let's Encrypt / DNS / Zabbix remain inventory rows, not vulnerabilities and not GO blockers.

---

## STATUS ENUM

`NOT STARTED` · `PRE-AUDIT` · `FINDINGS` · `NEEDS FIX` · `IMPLEMENTED / NOT DEPLOYED` ·
`DEPLOYED / VERIFY PENDING` · `FINAL PASS / CLOSED` · `ACCEPTED RISK` · `NOT APPLICABLE` ·
`BLOCKED` · `BLOCKED ON OWNER VERIFICATION` · `CONTAINED / SCANNER VERIFICATION PENDING` ·
`CONTAINED / SCANNER VERIFIED` · `CONTAINED / CLOSED` ·
`FIXED / LIVE VERIFIED / CLOSED` · `MERGED / CLOSED` · `MITIGATED / LIVE VERIFIED / CLOSED` ·
`REVIEW REQUIRED` · `REVIEW REQUIRED / LAUNCH BLOCKER` ·
`REVIEW REQUIRED — INHERITS HOST LOCATION`

Provider-register classifications additionally include: `APPROVED — RUSSIA` ·
`FOREIGN — REMOVE/REPLACE` · `REMOVED / NOT CURRENT PRODUCTION DEPENDENCY` · `NOT SELECTED` ·
`UNKNOWN`. `APPROVED — RUSSIA` requires evidenced host geography. Owner-policy launch blockers
are **not** vulnerabilities.

## SEVERITY

`CRITICAL` · `HIGH` · `MEDIUM` · `LOW` · `INFO`

## EVIDENCE TYPES

`SOURCE REVIEW` · `LIVE READ-ONLY` · `NEGATIVE PROBE` · `SQL SELFTEST` · `SCANNER` · `MANUAL` ·
`RESTORE TEST` · `NOT RUN`

A scanner hit is a **suspicion**, not a confirmed vulnerability. Promotion to a confirmed finding
requires a second evidence type.

---

## ALREADY VERIFIED / CLOSED

Recorded in [`docs/SECURITY_MIGRATION_STATUS.md`](SECURITY_MIGRATION_STATUS.md). Detailed
history is **not duplicated here**.

| Program | Status | Production SHA at close |
|---|---|---|
| Containment (webhook secret / handler isolation) | ALREADY VERIFIED / CLOSED | superseded |
| Wave 1 chat notifications | ALREADY VERIFIED / CLOSED | superseded |
| Wave 2 support notifications | ALREADY VERIFIED / CLOSED | superseded |
| Wave 3A files / comments / decisions | ALREADY VERIFIED / CLOSED | superseded |
| Wave 3B questionnaire / stage | ALREADY VERIFIED / CLOSED | superseded |
| Wave 4A1 project assignment | ALREADY VERIFIED / CLOSED | superseded |
| Wave 4A2 registration | ALREADY VERIFIED / CLOSED | `7431a51` |
| Wave 4B1 deletion request FILED / RESOLVED | ALREADY VERIFIED / CLOSED | `af47fbc` |
| Wave 4B2 self account deletion | ALREADY VERIFIED / CLOSED | `1874d65` |
| Wave 4C1 studio create / invites | ALREADY VERIFIED / CLOSED | `337e5aa` |
| Wave 4C2 studio deletion lifecycle | ALREADY VERIFIED / CLOSED | `fb25290` |
| Wave 4D chat moderation | ALREADY VERIFIED / CLOSED | `811106f` |
| FINAL GENERIC CLEANUP | ALREADY VERIFIED / CLOSED | `e092eac` |
| Media Phase 2A / 2B | ALREADY VERIFIED / CLOSED | per ledger |

**Do not repeat these programs without one of:**

1. an architecture change touching that subsystem,
2. a demonstrated regression,
3. new evidence that conflicts with the recorded close.

Closed outcomes carried into this audit as baseline facts: product/browser generic
`SEND_NOTIFICATION` callers = 0; `SEND_NOTIFICATION` is service_role-only internal transport;
user-JWT generic authorization removed; `telegram-bot` unauthenticated branch disabled; inbound
Telegram webhook secret verification retained.

**Scope boundary for Telegram.** The closed programs cover notification **technical security**
only and remain ALREADY VERIFIED / CLOSED. They carry no finding about **external infrastructure
or data flow**, which is tracked separately as `F-LAUNCH-010` and is **REVIEW REQUIRED /
LAUNCH BLOCKER** under LEGAL / RKN COMPLIANCE. Recording that open question does not reopen, weaken
or re-verify any closed Wave. No technical Telegram changes are implied.

---

## FINDING ID MODEL

Prefixes: `F-SUPPLY-###` `F-EXT-###` `F-VPS-###` `F-DB-###` `F-AUTH-###` `F-EDGE-###`
`F-ABUSE-###` `F-STORAGE-###` `F-WEB-###` `F-OPS-###` `F-SCAN-###` `F-LAUNCH-###`

Each finding records: ID, severity, status, evidence, affected surface, description, impact,
recommended verification, fix status, deploy, final verify.

---

## PROGRAM 0 — Architecture / Baseline / Inventory

**Status:** PRE-AUDIT · **Evidence:** SOURCE REVIEW

### REPO-CONFIRMED

| Surface | Value |
|---|---|
| Frontend | React 18.2, TypeScript 5.8, Vite 6, Tailwind CSS 4 |
| Router | `react-router-dom` 6.30.6, `HashRouter`; project tab via `?tab=` inside the hash |
| Entry | `index.html` → `index.tsx` → `App.tsx`, StrictMode on |
| Live code location | repo root, `components/`, `services/`, `data/` (no `src/` tree) |
| Auth model | Supabase Auth, email OTP primary, PKCE flow, `detectSessionInUrl: false` |
| Session storage | `window.sessionStorage` with one-time migration of legacy `localStorage` tokens (`services/supabase.ts:21–47`) |
| Secondary auth | invite flow with password (`components/employees/AcceptInvitePage.tsx`) |
| Platform roles | `UserRole` = `CLIENT`, `DESIGNER`, `ADMIN` (`types.ts:2–6`) |
| Organization roles | `OrgRole` = `ORG_DIRECTOR`, `LEAD_DESIGNER`, `EMPLOYEE`, `CLIENT` (`types.ts:9–14`) |
| Permission model | `services/orgPermissions.ts`, `components/employees/PermissionMatrix.tsx` |
| Service modules | 32 files in `services/` |
| Migrations | 53 files in `supabase/migrations/` |
| Edge functions | 32 directories in `supabase/functions/` |
| Views | none created in migrations (`CREATE VIEW` / `security_invoker` = 0 matches) |
| `SECURITY DEFINER` | present across 29 migration files; `search_path` pinned for `public`/`storage` definers by `20260908010000_session_guard_and_runtime_lock.sql:5–28` |
| Storage buckets (code) | `project-files`, `avatars`, `chat-attachments`, `consent-logs` (`services/storagePaths.ts:4–9`) |
| Deploy pipeline | `.github/workflows/deploy-ui.yml` on self-hosted Linux runner: build → SQL migrations → legal registry → Edge sync → ClamAV stop → infra hardening → UI publish → Telegram webhook registration |
| Other workflows | `apply-rls-lock.yml`, `db-backup.yml`, `backup-systemd-setup.yml`, `apply-clamav.yml` |
| Compose overlays in repo | `auth-hardening`, `runtime-hardening`, `infra-hardening`, `invite-smtp`, `telegram-egress`, `templates`, `clamav` |
| Reverse proxy config in repo | `deploy/caddy-security-headers.caddy` (tracked); `deploy/nginx-auth-ratelimit.conf` (**untracked**) |
| AI/LLM code | `services/geminiService.ts` returns the constant `"AI functionality disabled."`; no provider SDK, no network call |

### Application tables created in migrations

`profiles`, `projects`, `files`, `messages`, `support_messages`, `project_questionnaires`,
`file_comments`, `organizations`, `invites`, `activity_logs`, `deletion_requests`,
`deletion_archives`, `consent_logs`, `consent_status_events`, `legal_documents`,
`admin_audit_log`, `knowledge_helpful`, `virus_scan_jobs`, `otp_captcha_challenges`,
`otp_send_log`, `telegram_link_tokens`, `guest_support_sessions`, `chat_moderation_needles`,
`moderation_alerts`, `telegram_dispatch_log`, `registration_notify_targets`,
`account_deletion_notify_targets`, `abuse_rate_buckets`.

`legal_log` is historical and must not be treated as the current consent registry.

### Browser-callable RPC observed in code

`create_organization`, `send_organization_invite`, `resend_organization_invite`,
`preview_invite`, `accept_invite`, `request_organization_deletion`,
`cancel_organization_deletion`, `finalize_organization_deletion`, `revoke_marketing_consent`,
`block_user`, `delete_user_securely`, `mark_own_support_admin_messages_read`,
`get_designer_chats_summary`.

### Edge functions (31)

`otp-captcha`, `file-hash-tip`, `generate-legal-docs`, `consent-certificate`, `guest-support`,
`telegram-link`, `approve-file-deletion`, `invite-client`, `telegram-webhook`, `telegram-bot`,
`notify-chat-message`, `notify-support-message`,
`notify-files-uploaded`, `notify-file-comment`, `notify-file-decision`,
`notify-questionnaire-ready`, `notify-questionnaire-file`, `notify-questionnaire-done`,
`notify-project-stage`, `notify-project-assigned`, `notify-registration`,
`notify-deletion-request-filed`, `notify-deletion-request-resolved`, `terminate-own-account`,
`notify-studio-created`, `notify-studio-invite-sent`, `notify-studio-invite-accepted`,
`notify-studio-deletion-requested`, `notify-studio-deletion-cancelled`, `notify-studio-deleted`,
`notify-chat-moderation`.

### External providers referenced in repo

Supabase API `api.vizium-space.ru`; site `vizium-space.ru`; SMTP for invitations and auth mail;
Telegram Bot API (optional `TELEGRAM_API_BASE` proxy); optional file-hash threat-intel endpoint
(`FILE_TIP_URL`, absent from production env per earlier audit); S3-compatible backup storage;
GitFlic source mirror.

### Telegram architecture (closed program, recorded for context)

Narrow server-side event model: browser posts only an entity id to a dedicated Edge function;
the function authorizes, resolves recipients server-side, claims idempotency in
`telegram_dispatch_log`, then calls `telegram-webhook` `SEND_NOTIFICATION` with service_role.
Inbound Telegram updates require `X-Telegram-Bot-Api-Secret-Token`. Account linking uses
one-time hashed tokens (`telegram_link_tokens`, `consume_telegram_link_token`).

### LIVE VERIFY REQUIRED

Repo content does not prove production state. The following must be read from the running system
before any GO decision:

1. Actual RLS enablement and policy bodies per table; grants for `anon`, `authenticated`,
   `PUBLIC`; default privileges.
2. Actual `SECURITY DEFINER` function inventory and `search_path` on each.
3. Actual Storage bucket visibility and policies; signed-URL expiry behaviour.
4. Actual open ports, firewall rules, Docker port publishing, container versions.
5. Actual TLS configuration and live security headers.
6. Actual reverse-proxy configuration, including whether any rate-limit config is loaded.
7. Actual Edge function environment variables present/absent.
8. Actual webhook registration and Telegram egress path.
9. Actual backup artefacts, schedules and restorability.
10. DNS records, mail authentication (SPF/DKIM/DMARC), subdomain inventory.

---

## PROGRAM 1 — Secrets / Git History / Dependencies / Supply Chain

**Status:** FINAL PASS / CLOSED
**Evidence:** SOURCE REVIEW, SCANNER (npm audit, Gitleaks 8.30.1, TruffleHog 3.97.5,
OSV-Scanner 2.6.0, Trivy 0.74.0), OWNER GLOBAL SIGNOUT, LOCAL CLEANUP, INDEPENDENT RESCAN,
PRODUCTION DEPLOY
**Date:** 2026-09-18 · functional commit `aa53860` · push `e092eac..aa53860` ·
deploy [35300776577](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35300776577)
· production SHA `aa53860` · bundle `index-CF3a-Pai.js`

Program 1 is **FINAL PASS / CLOSED**. Application source did not change in the functional
commit; live JS hash moved from `index-CtEQbA8g.js` to `index-CF3a-Pai.js` on the Docker
rebuild. No business-live probes; production DB mutations from this verify: **0**.
`LAUNCH STATUS` remains **NO-GO**. Closing Program 1 does not mean overall launch GO.

Limitations / transfers (kept explicit): Semgrep native **NOT RUN / TOOL BLOCKED** on Windows
(equivalent SOURCE REVIEW performed); production container image scan **DONE in Program 3**
(Trivy 0.74.0, running image IDs, `--disable-telemetry`; triage recorded under `F-VPS-003`);
historical revoked Yandex plaintext remains in git (`F-SUPPLY-005`); git history rewrite
**DEFERRED**; permanent CI secret scanning waits on approved RU CI (`F-OPS-004`);
`STRICT_RU_INFRA` provider decisions (including `registry.npmjs.org`) are not Program 1
vulnerabilities and stay tracked elsewhere. Do not reopen Program 1 for the npmjs geography item.

`F-SUPPLY-001` INFO NOT REACHABLE / NOT APPLICABLE. `F-SUPPLY-002` INFO transferred to
`STRICT_RU_INFRA` / provider normalization. `F-SUPPLY-003` CLOSED. `F-SUPPLY-004` TRANSFERRED
→ Program 3 / infra. `F-SUPPLY-005` HIGH historical CONTAINED / SCANNER VERIFIED / RESOLVED.
`F-SUPPLY-006` FIXED / DEPLOYED / VERIFIED. `F-SUPPLY-007` INFO secret-risk clean.
`F-SUPPLY-008` HIGH historical/local CONTAINED / CLOSED. Active Program 1 CRITICAL = 0, HIGH = 0.

### Scanner / tool coverage

| Tool | Version / path | Mode | Result |
|---|---|---|---|
| Gitleaks | 8.30.1 · `%TEMP%\vizium-program1b\gitleaks\gitleaks.exe` · SHA-256 `d29144de…c4e` (release `checksums.txt`) | `dir --redact --max-archive-depth 1` (working tree); `git --redact --log-opts=--all` (276 commits); separate `dir dist`. Config: temp TOML `useDefault=true`, path allowlist only for `node_modules` / `.git` / `dist` — **no secret allowlist**. Fully local. | Program 1D current-tree: 7 JWT, **all PUBLIC ANON** (`.env.local`, two SQL `anon_key` literals, two helper scripts, two local dist archives). History still shows `F-SUPPLY-005` (expected). No authenticated session dumps. |
| TruffleHog | 3.97.5 · `%TEMP%\vizium-program1b\trufflehog\trufflehog.exe` · SHA-256 `ebd7dfa0…fc68` | `git file://C:/Users/operator/vizium-space --no-verification --no-update --trust-local-git-config --results=verified,unverified,unknown,filtered_unverified`. Filesystem same flags, `archive-max-depth` 1–2. **No live credential verification. No Yandex contact.** | RUN. Git history: 4471 chunks / 5.18 MiB, **0** secrets (detector miss on Yandex static keys and well-known anon JWT). Filesystem: 14 unverified hits, all `node_modules` FALSE POSITIVE (`Box`, `URI`, `GitHubOauth2`, `Eraser`). Dist + `s3cmd.zip`: 0. Disagreement with Gitleaks classified below. |
| OSV-Scanner | 2.6.0 · `%TEMP%\vizium-program1b\bin\osv-scanner.exe` · SHA-256 `e0ed7644…54d6` | `scan source -L package-lock.json --format json`. Queried public OSV API with **package names/versions only** (AUDIT TOOLING, not a production dependency). Lockfile not modified. | PASS with findings = `F-SUPPLY-001` only. 213 packages. `GHSA-wrjc-x8rr-h8h6` / `GHSA-337j-9hxr-rhxg` on `react-router@6.30.6`. No additional CVE. |
| Semgrep | — | TOOL BLOCKED. Official install is Python `pip` / Docker / Homebrew. GitHub releases do not publish a pinned Windows `.exe` + checksum. Host Python is a Microsoft Store stub; no WSL; no Docker. No `curl\|bash`, no unreviewed image. | **NOT RUN — TOOL BLOCKED.** Equivalent: SOURCE REVIEW of eval / `new Function` / `dangerouslySetInnerHTML` / `innerHTML` / `child_process` / SQL concatenation / `window.open` / weak-crypto-adjacent `Math.random` / compose/GHA privilege. No confirmed HIGH SAST issue. |
| Trivy | 0.74.0 · `%TEMP%\vizium-program1b\trivy\trivy.exe` · SHA-256 `94c40e06…0842` | `fs --scanners vuln,secret,misconfig --skip-dirs node_modules,dist,.git`. Vuln DB from `mirror.gcr.io/aquasec/trivy-db:2` + checks bundle (AUDIT TOOLING). `--disable-telemetry` was used on config scans; the first fs scan omitted it (anonymous Aqua usage possible; no source upload). Cache: `%TEMP%\vizium-program1b\trivy-cache`. | Program 1D secret `--disable-telemetry`: public anon JWT only (`.env.local`, SQL `anon_key`, helper scripts, local/consent-pack dist). **No** authenticated session or password dumps. Raw JSON deleted. Vulns still 2 MEDIUM = `F-SUPPLY-001`. |
| Trivy image | 0.74.0 | Program 1: repo tags only, Docker CLI absent. Program 3: **DONE** on live running image IDs on the VPS (no pull-latest-to-scan, checksum-verified Linux binary, `--disable-telemetry`). | **Program 3 SCANNER + TRIAGE.** See `F-VPS-003`. |
| `npm audit --audit-level=high --registry=https://registry.npmjs.org` | npm (Program 1A) | read-only | RUN. critical 0, high 0, moderate 2, low 0. Same two GHSA as OSV/Trivy. See `F-SUPPLY-001`. |

**Acquisition (all AUDIT TOOLING, not production dependencies):** official GitHub release assets, pinned versions, SHA-256 verified against vendor `checksums.txt` / `SHA256SUMS` before extract. TruffleHog `.tar.gz` extracted with a local Node `zlib`+ustar reader because `tar.exe` is absent. Tools stay in `%TEMP%\vizium-program1b`. Reports with possible secret snippets stay in `%TEMP%\vizium-program1b\reports` and **must not be committed**.

### Program 1B — deduplicated scanner matrix

| Finding ID | Scanner(s) | Manual | TP/FP | Current/history | Reachable | Severity | Status |
|---|---|---|---|---|---|---|---|
| F-SUPPLY-001 | npm audit, OSV, Trivy vuln | YES | advisory TP; exploit FP in this app | current lockfile | open redirect NOT REACHABLE; SSR deserialize NOT APPLICABLE | INFO | FINDINGS |
| F-SUPPLY-002 | (hygiene; scanners found no integrity mismatch) | YES | mixed registry is real | current | n/a | INFO | FINDINGS / transferred to STRICT_RU_INFRA |
| F-SUPPLY-003 | Gitleaks + TruffleHog now RUN | YES | verification item | n/a | n/a | n/a | **CLOSED** |
| F-SUPPLY-004 | Trivy config empty; SOURCE REVIEW | YES | foreign build sources | current | n/a | INFO / STRICT_RU_INFRA | **TRANSFERRED** to Program 3 / infra |
| F-SUPPLY-005 | Gitleaks history `generic-api-key`; TruffleHog miss | YES + owner revoke | TRUE POSITIVE REVOKED HISTORICAL | history only (`c0b1a69`…`76e6ae9`) | credential revoked; plaintext remains in git | HIGH historical | **CONTAINED / SCANNER VERIFIED** |
| F-SUPPLY-006 | SOURCE REVIEW + workflow edit + production deploy | YES | process gap closed | current workflow | n/a | INFO | **FIXED / DEPLOYED / VERIFIED** |
| F-SUPPLY-007 | Gitleaks archive depth 1; TruffleHog zip 0; zip name listing 0 credential files | YES | no secrets in archive | current tracked zip | n/a | INFO | FINDINGS (secrets: clean) |
| F-SUPPLY-008 | Gitleaks/Trivy + owner OTP logout + 1D rescan | YES | TRUE POSITIVE dumps; now contained | untracked dumps deleted | refresh revoked by global sign-out; access JWTs expired | HIGH historical/local | **CONTAINED / CLOSED** |
| Public anon JWT | Gitleaks, Trivy | YES | PUBLIC VALUE (self-hosted anon / well-known demo JWT class) | current + dist bundle + some migrations | public-by-design | INFO | not a secret |
| Historical `sb_publishable_*` in old `supabase.ts` / `s3Service.ts` | Gitleaks history `generic-api-key` | YES | PUBLIC publishable/anon-class key | history | public-by-design | INFO | folded into public JWT class; not a separate finding |
| TruffleHog node_modules Box/URI/GitHubOauth2/Eraser | TruffleHog fs | YES | FALSE POSITIVE | current `node_modules` | no | n/a | discarded |
| `dangerouslySetInnerHTML` static CSS | Semgrep-equivalent grep | YES | FALSE POSITIVE XSS | current | no user input into `__html` | n/a | discarded |

**History rewrite decision (F-SUPPLY-005):** **A — keep documented, baseline later.** Do not rewrite. Do not add an allowlist until CI design needs one. B (fingerprint allowlist) is optional later. C (rewrite) remains deferred and destructive.

**Secret-scanner disagreement:** Gitleaks detected the revoked Yandex static keys via `generic-api-key`. TruffleHog 3.97.5 git scan of the same history volume reported 0. Manual review of the historical blobs confirms the Gitleaks hits. Cause: Yandex `YCAJ…` static keys are not an AWS `AKIA` detector match; TruffleHog has no generic-entropy analogue in this run. **One finding, not two.** F-SUPPLY-005 remains the single record.

### Secret inventory (current tree)

PUBLIC BY DESIGN (not secrets): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon-role JWT),
`.env.example` empty placeholders, `scripts/backup.env.example` empty placeholders.

No **git-tracked** current-tree file contains a live service_role key, JWT signing secret, DB
password, SMTP password, Telegram bot token, webhook secret, S3 secret, GitHub/GitFlic token,
SSH/PEM, or Bearer literal. Edge functions read secrets from `Deno.env` / container env.
Backup secrets are documented as `/etc/vizium/backup.env` on the VPS (chmod 640, not in git).
Program 1D deleted the eight untracked `F-SUPPLY-008` dumps. Residual JWT hits are **PUBLIC
ANON** only.

`s3cmd.zip` is still tracked (vendor source of s3cmd 2.4.0). Zip listing contains **no** `.s3cfg`
or credential files (`F-SUPPLY-007`).

### Git history filename audit

| Pattern | Current tree | Deleted historical | Never tracked |
|---|---|---|---|
| `.env` / `.env.local` / `.env.*` | only `.env.example` (empty) | never with values | live `.env*` gitignored |
| `*.pem` `*.key` `*.p12` `*.pfx` `id_rsa` | none | none | never |
| `credentials*` | none | none | never |
| `secret*` as filename | none | none | never |
| `backup*` | scripts + `backup.env.example` | example file only | live `/etc/vizium/backup.env` not in git |
| `dump*` `*.sql.gz` | none | none | never |
| `*.tar` | none (gitignored) | none | never |
| `*.zip` | `s3cmd.zip` still tracked despite `*.zip` gitignore | extracted `s3cmd/` tree removed | other zips gitignored |
| `.s3cfg` | none; gitignored (`**/.s3cfg`) | **yes — `s3cmd/s3cmd-2.4.0/.s3cfg`** added `c0b1a69` 2026-03-12, deleted `76e6ae9` 2026-09-15 | — |

### VITE_* classification

| Variable | Class |
|---|---|
| `VITE_SUPABASE_URL` | SAFE PUBLIC CONFIG |
| `VITE_SUPABASE_ANON_KEY` | SAFE PUBLIC CONFIG (anon JWT only; `scripts/vps-frontend-anon-key.py` refuses any other role) |
| `VITE_ALLOW_PRODUCTION_BACKEND` | SAFE PUBLIC CONFIG (dev guard flag; not a credential) |

No secret may rely on `VITE_` confidentiality. No additional `VITE_*` names exist in `vite-env.d.ts`.

### Frontend bundle / source maps

Production `https://vizium-space.ru/assets/index-CtEQbA8g.js` (~1.7 MiB): one JWT, role `anon`;
no `service_role`, `SMTP_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`,
`AWS_SECRET_ACCESS_KEY`, `S3_SECRET_KEY`, `BEGIN PRIVATE KEY`, or `SUPABASE_SERVICE_ROLE_KEY`
string. No `sourceMappingURL` in that file. `vite.config.ts` does not enable `build.sourcemap`.
`https://vizium-space.ru/assets/index-CtEQbA8g.js.map` returns **200 HTML** (SPA fallback,
3265 bytes, `Content-Type: text/html`) — production does **not** serve a real source map.

### GitHub Actions secrets and runner

`secrets.*` references exist only in `.github/workflows/backup-systemd-setup.yml` job `run`
(`runs-on: [self-hosted, linux]`): `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`,
`S3_PREFIX`, `S3_REGION`. Purpose: write/validate VPS backup.env and S3 LIST. Values are passed
as job `env` into shell scripts. Scripts echo `PRESENT`/`MISSING`, not values; `gha_redact`
filters AWS-style keys. They are written to `/etc/vizium/backup.env` on the host (640
root:github-runner). Not copied into the browser build. No production user table dump in that
workflow. `db-backup.yml` explicitly uses VPS env only and says GitHub must not hold S3 keys —
inconsistent with `backup-systemd-setup.yml`, which **does** hold S3 keys in GitHub Secrets
(`F-OPS-004` already covers GitHub secret storage as infra policy).

No `upload-artifact`, `actions/cache`, `set -x`, or env dump of secret values found. Debug
logging of the whole environment is not enabled in YAML. Residual log risk if GitHub
Actions debug is later enabled: JWT compare vars in `deploy-ui.yml` and `printenv` of selected
GoTrue rate-limit keys in `apply-rls-lock.yml` (numeric config, not passwords).

Self-hosted runner (repo review only): no `pull_request` / `pull_request_target` triggers; no
fork-PR execution path; jobs run on `push` to `main` (path filters) or `workflow_dispatch`.
Dispatch input `phase` is a closed `choice` enum, compared in `if:`, not interpolated into a
shell command. Checkout uses `persist-credentials: false`. Untrusted-PR-on-self-hosted-runner
is **not demonstrated**. Remaining process risks (not scored as vulnerabilities): persistent
runner workspace; privileged docker chroot in `.github/scripts/gha-backup-lib.sh` for root
actions; anyone with GitHub write can `workflow_dispatch` code onto the VPS.

### Third-party Actions pinning

Only external action: `actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09` (comment `v5`),
in all five workflows. Owner `actions/checkout`. **Pinned full commit SHA.** No tag-only, no
branch, no local action.

### npm lockfile / packages

`package-lock.json` exists, `lockfileVersion` 3. Resolved hosts: 173 `registry.npmjs.org`, 40
`registry.npmmirror.com` (Tailwind 4.2.1 family in the sample). No git/url/http dependencies.
Install scripts: `core-js` (optional), `esbuild`, `fsevents` (darwin optional). Direct runtime:
`@supabase/supabase-js` 2.39.7, `jspdf` ^4.2.1, `lucide-react` 0.292.0, `pdfjs-dist` 4.10.38,
`react`/`react-dom` 18.2.0, `react-hot-toast` ^2.6.0, `react-router-dom` ^6.30.6,
`vite` ^6.3.5, `@vitejs/plugin-react` ^5.1.3 (listed under `dependencies` rather than
devDependencies — style only). No package was removed or upgraded.

Local `npm config get registry` = `https://registry.npmmirror.com`. CI Build frontend now runs
`npm audit --audit-level=high --registry=https://registry.npmjs.org` **without** `|| true`
(`F-SUPPLY-006` FIXED in repo; fail-closed if the audit endpoint/network is unavailable).

### Docker images in this repository (no pull)

| Image | Registry | Tag/digest | Use |
|---|---|---|---|
| `node:20-bookworm` | Docker Hub | floating tag, no digest | build-only (`deploy-ui.yml`) |
| `alpine:3.20` | Docker Hub | floating minor, no digest | build/ops (`deploy-ui.yml`, other workflows, `backup.sh`, privileged chroot) |
| `caddy:2-alpine` | Docker Hub | floating tag, no digest | mail template sidecar overlay |

Production Supabase stack images live on the VPS compose, not in this repo. Program 1B
Trivy **image** scan = NOT RUN / REQUIRES CONTROLLED PULL (no Docker CLI, no local cache).
Do not treat repo tags as live running versions.
`STRICT_RU_INFRA`: all three registries are REVIEW REQUIRED, not automatically vulnerabilities.

### Edge remote modules

| Import | Pinned? | Integrity? | Runtime fetch? | Used by |
|---|---|---|---|---|
| `npm:@supabase/supabase-js@2.39.7` | yes (exact) | no | Deno npm at deploy | most Edge functions |
| `npm:jspdf@4.2.1` | yes | no | Deno npm | `_shared/consentCertificate.ts` |
| `npm:nodemailer@6.9.16` | yes | no | Deno npm | `invite-client` |
| `https://deno.land/std@0.168.0/http/server.ts` | std version pinned | no | yes | `backup-to-gdrive/index.ts` |
| `https://esm.sh/@supabase/supabase-js@2` | **major only / floating** | no | yes | `backup-to-gdrive/index.ts`, `test_jwt.ts` |
| `https://deno.land/std@0.168.0/http/server.ts` | commented | n/a | no | `telegram-bot/index.ts` |

No `jsr.io` or raw GitHub imports found. External module hosts are `STRICT_RU_INFRA` REVIEW
REQUIRED (`F-SUPPLY-004`), distinct from an exploitable code bug.

### Backup / archive secret leakage (scripts only; backup not executed)

`scripts/backup.sh`: `umask 077`; encrypts pg_dump and Storage tar with AES-256-CBC / PBKDF2;
does **not** pack host `.env` or `backup.env` into the archive; filenames
`backup-${STAMP}.sql.enc` / `.storage.tar.gz.enc` do not embed secrets. The dump **does**
contain database contents (expected). CI scripts avoid printing secret values. `gha_redact`
covers AWS-style key ids, not historical Yandex static-key shapes (`F-SUPPLY-005` is contained;
current `backup.env` is Timeweb-shaped).

---

### F-SUPPLY-001 — `react-router` advisories (triaged)

- **severity:** INFO (advisories exist; not a demonstrated reachable vuln in this app)
- **status:** FINDINGS / ACCEPTED residual
- **review trigger:** next `react-router` major, or 2026-12-19, whichever first
- **decision owner:** engineering
- **confidence:** HIGH for classification
- **evidence:** SCANNER (`npm audit --audit-level=high --registry=https://registry.npmjs.org`;
  OSV-Scanner 2.6.0 lockfile; Trivy 0.74.0 fs vuln; 2026-09-18) + SOURCE REVIEW
- **affected surface:** `package.json` `react-router-dom ^6.30.6`; lockfile exact
  `react-router` / `react-router-dom` **6.30.6**; `@remix-run/router` 1.23.4
- **current / historical:** current
- **description:** npm reports two **moderate** findings, 0 critical, 0 high, 0 low. Fix available
  is semver-major `react-router-dom@7.18.4`. Not upgraded in this pass. OSV-Scanner 2.6.0 and
  Trivy 0.74.0 reported the **same two** advisories only (`GHSA-wrjc-x8rr-h8h6` /
  `CVE-2026-53669`, `GHSA-337j-9hxr-rhxg` / `CVE-2026-53666`). No additional lockfile CVE.
  OSV finding does **not** change exploitability.

  | Advisory | Range | Installed | Feature | VIZIUM | Class |
  |---|---|---|---|---|---|
  | `GHSA-wrjc-x8rr-h8h6` / CVE-2025-68470 bypass — open redirect via `\` in `<Link>` / `useNavigate` | `>=6.0.0 <7.18.0` | 6.30.6 | attacker-controlled `to` | `HashRouter` SPA. All `<Link to>` are static `/`, `/privacy`, `/terms`. `navigate()` uses literals, `/project/${uuid}` from own records, or `pathname?tab=`. No SSR. External `t.me` URL is built server-side in `telegram-link`, not via React Router. | **NOT REACHABLE** |
  | `GHSA-337j-9hxr-rhxg` — `deserializeErrors()` constructor injection during SSR hydration | `>=6.4.0 <7.18.0` | 6.30.6 | SSR hydration | No `createBrowserRouter` / `HydratedRouter` / `deserializeErrors`. Vite SPA + `HashRouter` only. | **NOT APPLICABLE** |
- **exploit/precondition:** not met in current architecture.
- **impact:** unpatched moderate advisories remain in the lockfile; they do not currently provide
  an open-redirect or SSR gadget here.
- **recommended remediation:** later major upgrade to `react-router-dom` ≥ 7.18.4 outside a
  freeze window; keep `HashRouter` deep links.
- **verification plan:** re-run official-registry `npm audit` after any router upgrade; re-check
  navigation call sites if `to={` ever becomes user-controlled.
- **fix status:** none · **deploy:** n/a · **final verify:** pending

### F-SUPPLY-002 — local npm client cannot run `audit`; lockfile mixed registries

- **severity:** INFO
- **status:** FINDINGS / transferred to `STRICT_RU_INFRA` / provider normalization
- **confidence:** HIGH
- **evidence:** SCANNER + SOURCE REVIEW
- **affected surface:** developer npm config; `package-lock.json` resolved URLs
- **current / historical:** current
- **description:** `npm config get registry` = `https://registry.npmmirror.com` (audit API
  `[NOT_IMPLEMENTED]`). Program 1 used `--registry=https://registry.npmjs.org` successfully
  locally and in Deploy UI. Lockfile mixes 173 npmjs.org and 40 npmmirror.com tarball URLs.
  Integrity hashes are present. Program 1B OSV and Trivy consumed this lockfile and reported
  **no SHA-512 integrity mismatch**. `registry.npmjs.org` remains **REVIEW REQUIRED** /
  infrastructure migration — **not** `APPROVED — RUSSIA`. Interim audit/deploy dependency only.
- **impact:** a bare `npm audit` on a developer machine can fail and be mistaken for a clean
  scan; mixed mirrors are a supply-chain integrity consideration (`STRICT_RU_INFRA` REVIEW
  REQUIRED, not a vuln by itself).
- **recommended remediation:** later decide a single resolved host under infra Programs. Do not
  rewrite the lockfile in Program 1. Do not reopen Program 1 for this policy item.
- **fix status:** none in Program 1 · **deploy:** n/a · **final verify:** transferred

### F-SUPPLY-003 — dedicated secret scanners still unavailable

- **severity:** n/a
- **status:** **CLOSED**
- **evidence:** SCANNER 2026-09-18 Program 1B. Gitleaks 8.30.1 working tree + full history
  (`--redact`). TruffleHog 3.97.5 git + filesystem (`--no-verification --no-update`).
  OSV-Scanner 2.6.0 lockfile. Trivy 0.74.0 filesystem. Semgrep TOOL BLOCKED with documented
  equivalent SOURCE REVIEW. Image scan NOT RUN (no Docker / no local cache).
- **affected surface:** git history, working tree, `package-lock.json`, dist bundle, `s3cmd.zip`
- **description:** original item was “scanners not run”. They have now run from pinned official
  Windows binaries with checksum verification. Gitleaks independently rediscovered
  `F-SUPPLY-005`. TruffleHog did not, which is a detector-coverage disagreement, not a missing
  scan. Absence of Semgrep is recorded under Program 1B tooling, not as an open secret-scanner
  gap.
- **recommended verification:** none for this ID. Residual work is `F-SUPPLY-005` history
  policy, `F-SUPPLY-008` local delete, and later CI design.
- **fix status:** n/a · **deploy:** n/a · **final verify:** done for this ID

### F-SUPPLY-004 — build-time / Edge dependency sources are foreign

- **severity:** INFO · **not a vulnerability** · `STRICT_RU_INFRA` REVIEW REQUIRED
- **status:** **TRANSFERRED** to `STRICT_RU_INFRA` / provider register (Program 3 image inventory **DONE**)
- **evidence:** SOURCE REVIEW + Program 3 LIVE image list
- **affected surface:** npmjs.org, npmmirror.com, Docker Hub, deno.land, esm.sh
- **description:** see inventories above. Floating tags: `node:20-bookworm`, `alpine:3.20`,
  `caddy:2` / `caddy:2-alpine`. Floating Edge import: `esm.sh/@supabase/supabase-js@2` — **REMOVE WITH
  `F-OPS-003`**. No production user data flows to these registries. This is
  infrastructure/build policy, not an exploitable code bug. Program 3 recorded exact running
  images and RepoDigests; registries remain **REVIEW REQUIRED**, not `APPROVED — RUSSIA`.
- **impact:** a substituted artefact could enter a future build; unpinned tags move.
- **recommended verification:** owner KEEP / REPLACE / MIGRATE for each registry; pin digests
  when a compatible refresh happens; `F-OPS-003` for `backup-to-gdrive`.
- **fix status:** transferred · **deploy:** n/a · **final verify:** remaining provider decision

### F-SUPPLY-005 — historical Yandex Object Storage keys in git history

- **severity:** HIGH historical
- **launch blocker:** no
- **status:** **HIGH / CONTAINED / SCANNER VERIFIED** — **RESOLVED for immediate security risk**
- **confidence:** HIGH
- **evidence:** SOURCE REVIEW + OWNER CONFIRMATION (2026-09-18) + SCANNER (Gitleaks 8.30.1
  `git --log-opts=--all --redact`, 2026-09-18). TruffleHog 3.97.5 did **not** flag the same
  blobs (detector miss). No live-secret probe. No Yandex API call. Values are not stored in
  this ledger.
- **owner attestation:**
  - old Yandex Object Storage was fully removed
  - old Yandex Cloud infrastructure was removed
  - associated access keys were removed/revoked
  - no replacement key was created
  - current VIZIUM architecture does not use Yandex Object Storage
- **current active references:** **0**
- **affected files:** deleted `s3cmd/s3cmd-2.4.0/.s3cfg` (history only). Current tree: absent.
  Companion deleted `setup-cors.mjs` (same commit). `s3cmd.zip` remains and does **not**
  contain `.s3cfg`. Gitleaks rule `generic-api-key` on `.s3cfg` lines 2–3 and `setup-cors.mjs`
  line 8 in commit `c0b1a69`.
- **current / historical:** credential **revoked/removed**. Historical plaintext remains **only
  in Git history** (`c0b1a69` … `76e6ae9`). Immediate credential risk is **contained**. Do
  **not** call the historical plaintext “gone”.
- **Program 1A current-usage check (2026-09-18):** active reference to the historical Yandex
  access key in the current tree, workflows, deploy scripts, VPS templates, backup scripts,
  Edge functions and docs = **0**. Remaining Yandex *strings* are unrelated (operator email,
  Maps outbound link) or a **stale comment** in `scripts/vps-install-dr.sh` about optional
  `REPLICA_S3_*` — cleanup candidate, not active provider evidence.
- **replacement key:** **NO.** Do not recreate. Do not reopen removed infrastructure.
- **git history policy:** **GIT HISTORY REWRITE = DEFERRED (option A).** Keep the scanner
  finding documented. Baseline/allowlist only when CI is designed. Do not rewrite automatically.
- **must not:** authenticate with the historical credential; call Yandex with it; print it;
  reopen removed Yandex Object Storage.
- **fix status:** tree cleaned 2026-09-15; owner revocation attested 2026-09-18; Gitleaks
  verified 2026-09-18 · **deploy:** n/a · **final verify:** history rewrite still deferred

### Program 1A — ignore protection, CI scanner design, supply hygiene (no scanner download)

**Ignore protection after 1A** (`.gitignore`): `.env*` with exception `.env.example`; `*.local`;
`**/.s3cfg` and `.s3cfg`; `*.pem` `*.p12` `*.pfx`; `id_rsa` `id_rsa.pub`; `**/.aws/credentials`;
`tmp-*`; `*.tar` `*.zip`; `*.sql.gz` `*.sql.enc`; `vizium-dist-*`.
Not ignored by name: `*.key` (too broad for source trees). Tracked exception: `s3cmd.zip` remains
in git despite `*.zip` (gitignore does not untrack).

**Secret-scan CI (design only, not implemented, no unreviewed binary):**

- Job: before `npm ci` / deploy on the self-hosted runner, scan the pushed tree and the
  `github.event.before...sha` range.
- Fail on likely live secrets (private keys, cloud access keys, `service_role`, Telegram bot
  tokens, `.s3cfg` bodies).
- Must **not** fail on the public-by-design anon JWT, empty `.env.example` placeholders, or a
  revoked historical credential **after** an explicit allowlist decision.
- Owner revoke for `F-SUPPLY-005` is confirmed. Gitleaks 8.30.1 classified the historical blob
  as `generic-api-key` (TRUE POSITIVE, revoked). **Still no scanner allowlist** — option A is
  to keep the finding documented until CI is designed. History rewrite remains DEFERRED.
- Tooling: prefer a pinned-by-SHA scanner action or a trusted already-present binary. Do not
  `curl|bash` an unreviewed installer. `F-SUPPLY-003` is CLOSED after Program 1B.

**`F-SUPPLY-006`:** Program 1C removed `{ npm audit --audit-level=high || true; }` from
`deploy-ui.yml` Build frontend. The job now runs
`npm audit --audit-level=high --registry=https://registry.npmjs.org` with **fail-closed**
behaviour: registry/audit/network failure fails the deploy job rather than counting as PASS.
Current advisories remain moderate-only (`F-SUPPLY-001`), so today's audit would still pass
when the registry is reachable. **Deployed and verified** on
[35300776577](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35300776577)
(`aa53860`).

**Mixed lockfile registries:** 173 `registry.npmjs.org` + 40 `registry.npmmirror.com` (Tailwind
4.2.1 family observed). Cause: local npm client registry is npmmirror, so later installs wrote
mirror `resolved` URLs. Integrity `sha512` hashes are present; `npm ci` verifies them and
downloads from each package's `resolved` URL, so **current `npm ci` (including Deploy UI) can
require npmmirror network access for those 40**. Foreign registry ≠ automatic vulnerability.
`STRICT_RU_INFRA` remains REVIEW REQUIRED. **Do not rewrite `package-lock.json` in this Wave.**
Later normalization: install with `registry.npmjs.org` only, review the resolved-URL diff,
then commit lockfile separately.

**Floating `esm.sh/@supabase/supabase-js@2`:** only `backup-to-gdrive` (+ `test_jwt.ts`).
Disposition: **REMOVE WITH FUNCTION** under `F-OPS-003` / `STRICT_RU_INFRA`. Do not pin a
dead/blocked flow. No implementation in 1A.

**Dead / archive candidates (not deleted):**

| Path | Class |
|---|---|
| `s3cmd.zip` | ARCHIVE / DEAD TOOLING (`F-SUPPLY-007`) |
| `supabase/functions/backup-to-gdrive/` | DEAD / REMOVE candidate (`F-OPS-003`) |
| `services/mockData.ts` | DEAD TOOLING (no importers) |
| `services/geminiService.ts` | PLACEHOLDER (returns disabled string) |
| `design-review/` | DEAD TOOLING (no production import) |

### F-SUPPLY-006 — Deploy UI swallows `npm audit` failure

- **severity:** INFO
- **status:** **FIXED / DEPLOYED / VERIFIED**
- **confidence:** HIGH
- **evidence:** SOURCE REVIEW of `.github/workflows/deploy-ui.yml` + production Deploy UI
  [35300776577](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35300776577)
  Build frontend log
- **affected files:** `.github/workflows/deploy-ui.yml`
- **current / historical:** current
- **description:** Build frontend previously ran `{ npm audit --audit-level=high || true; }`,
  so high/critical advisories could not fail deploy. Program 1C replaced that with
  `npm audit --audit-level=high --registry=https://registry.npmjs.org` (no `|| true`).
  Fail-closed: if npmjs registry or the audit API is unreachable or times out, the job
  fails. Moderate `F-SUPPLY-001` advisories stay ignored by `--audit-level=high`. No
  `npm audit fix`. No `react-router` upgrade.
- **impact:** future high/critical lockfile advisories will block Deploy UI when the audit
  endpoint works; a dead registry will also block (accepted).
- **fix status:** committed `aa53860` · **deploy:** [35300776577](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35300776577) success ·
  **final verify:** production log ran the fail-closed command; 2 moderate; job PASS at
  `--audit-level=high` (critical 0, high 0). Do not claim dependency vulnerability count = 0.

### F-SUPPLY-007 — tracked `s3cmd.zip` vendor archive

- **severity:** INFO
- **status:** FINDINGS
- **confidence:** HIGH
- **evidence:** SOURCE REVIEW + SCANNER (Gitleaks `dir --max-archive-depth 1`; TruffleHog
  filesystem of `s3cmd.zip`; zip entry-name listing: 41 files, 0 names matching
  `.s3cfg` / credential / `.pem` / `id_rsa` / `.key` / `secret`). Archive content was **not**
  executed.
- **affected files:** `s3cmd.zip` (blob `b28525a…`), added `c0b1a69`
- **description:** a zip of s3cmd 2.4.0 **source/tooling** remains tracked while `*.zip` is
  gitignored for new files. No credentials, `.s3cfg`, or private keys inside the zip. Unused
  by current backup path (`aws` CLI + Timeweb). Secret-risk for this archive is **clean**.
  Remaining issue is unused vendored code, not an active secret.
- **impact:** extra vendored foreign code in the source tree; not a demonstrated exploit.
- **recommended remediation:** later remove from git if unused. Not changed in this pass.
- **fix status:** none · **deploy:** n/a · **final verify:** scanner secret-clean 2026-09-18

### F-SUPPLY-008 — untracked local session dumps with refresh tokens

- **severity:** HIGH historical/local
- **launch blocker:** no
- **status:** **CONTAINED / CLOSED**
- **confidence:** HIGH
- **evidence:** OWNER GLOBAL SIGNOUT + LOCAL CLEANUP + INDEPENDENT RESCAN (2026-09-18).
  No emails, UUIDs, JWTs, refresh tokens or passwords stored here.
- **owner global sign-out:** CLIENT global logout confirmed. DESIGNER global logout confirmed.
  Fresh EMAIL OTP login + normal VIZIUM logout. Dumped tokens/passwords were **not** used.
  Installed `@supabase/gotrue-js@2.62.2` `signOut()` defaults to `scope: 'global'`;
  `authService.signOut()` does not override scope.
- **access JWTs:** all dumped authenticated access JWTs were already expired. JWT signing key
  was not rotated. Passwords were not rotated (production CLIENT/DESIGNER login is EMAIL OTP
  only).
- **local cleanup:** the 8 known gitignored dump files were deleted (not archived).
  `git log --all --full-history` empty; never tracked. Not a forensic secure erase.
- **Program 1D rescan:** Gitleaks `dir --redact` = 7 JWT hits, all **PUBLIC ANON**.
  TruffleHog filesystem `--no-verification --no-update` = node_modules FALSE POSITIVE only.
  Trivy secret `--disable-telemetry` = public anon JWT only (no session/password dumps).
  Residual ACTIVE/AUTH SECRET = 0. UNKNOWN = 0. `tmp-consent-pack` local dist = PUBLIC ANON /
  SAFE PUBLIC CONFIG (not deleted).
- **must not:** use dumped credentials; print them; reopen revocation without conflicting
  evidence; rewrite git history in this Wave.
- **fix status:** contained 2026-09-18 · **deploy:** n/a · **final verify:** done for this ID

### Program 1C — session containment / npm-audit gate

**Access JWT expiry:** all dumped authenticated access JWTs expired. JWT signing key was
**not** rotated. Production CLIENT/DESIGNER login is EMAIL OTP only; dumped password not
rotated.

**`.gitignore`:** Program 1A `tmp-*` already covers these dumps. No extra pattern added.
`*.json` blanket not used.

**Permanent secret scanner CI:** still not added as a GitHub Action (STRICT_RU_INFRA /
GitHub–GitFlic unresolved). Requirement transferred: a secret scan belongs on the eventual
approved RU CI path (`F-OPS-004`). Independent Program 1B scans remain the current baseline.

**Dead artefacts:** `s3cmd.zip` secret-clean (`F-SUPPLY-007`). `backup-to-gdrive` stays
`F-OPS-003`. `design-review` / `mockData` / `geminiService` hygiene, not Program 1 blockers.

**Semgrep:** still NOT RUN / TOOL BLOCKED on this Windows host. Equivalent SOURCE REVIEW
stands. Not unblocked via arbitrary Python/WSL/Docker.

**Image scan:** remains Program 3. No Docker Hub pull in this Wave.

**Program 1C proposed close:** superseded by Program 1D.

### Program 1D — session cleanup / rescan

Owner GLOBAL SIGNOUT recorded for CLIENT and DESIGNER (EMAIL OTP + normal VIZIUM logout;
dumped credentials unused). Eight dump files deleted; never committed. Gitleaks 8.30.1
`dir --redact`: 7 JWT, all PUBLIC ANON. TruffleHog 3.97.5 filesystem `--no-verification
--no-update`: node_modules FPs only. Trivy 0.74.0 secret `--disable-telemetry`: public anon
JWT only; raw JSON deleted. `tmp-consent-pack` dist = SAFE PUBLIC CONFIG. F-SUPPLY-008
**CONTAINED / CLOSED**.

### Program 1E — commit / push / deploy / final verify

Functional commit `aa53860` Harden pre-launch supply chain checks (workflow fail-closed npm
audit, Program 1A `.gitignore`, this ledger). Push `e092eac..aa53860` includes `367906f` and
`94f18f2` (not amended). Deploy UI [35300776577](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35300776577)
**success** on SHA `aa53860`. Checkout, `npm ci`, npm audit HIGH gate, typecheck/build, legal
fingerprint, migrations/selftest, Edge sync, UI publish: PASS. Production log command:
`npm audit --audit-level=high --registry=https://registry.npmjs.org` (no `|| true`). Result:
2 moderate; gate PASS (critical 0, high 0). Live bundle `index-CF3a-Pai.js`. Gitleaks
current-tree pre-commit: 7 JWT, all PUBLIC ANON; authenticated session secrets = 0. Business
DB mutations from this verify: 0. Program 1 **FINAL PASS / CLOSED**.

### Program 1B — CI recommendation (design only, not implemented)

Do **not** run all five scanners on every deploy.

**FAST EVERY PUSH** (self-hosted runner, after GitHub/GitFlic decision under `STRICT_RU_INFRA`):

- Gitleaks `dir` + `git` over the pushed range, `--redact`, fail on likely live secrets
- `npm audit --audit-level=high --registry=https://registry.npmjs.org` **without** `|| true`
  (closes `F-SUPPLY-006` process gap). Current moderate-only `F-SUPPLY-001` would still pass.
- Static assertions already in repo (anon-key role check, legal fingerprint) stay as-is

**SCHEDULED / RELEASE:**

- OSV-Scanner on `package-lock.json`
- Trivy `fs` vuln+secret+misconfig (Linux runner; `--disable-telemetry`)
- Semgrep local rules when a Linux/Python environment exists (not this Windows host)

**Not every push:** TruffleHog (heavy; missed `F-SUPPLY-005` here). Image scans of Docker Hub
tags only after a controlled pull policy.

CI provider remains subject to GitHub / GitFlic migration. Program 1C implemented only the
npm-audit fail-closed gate. Permanent secret-scanner CI waits for the approved RU CI path
(`F-OPS-004` / GitFlic decision). Do not add a foreign hosted scanner action while that
decision is open.

### Program 1B — compose / GHA privilege (candidates, not new HIGH)

Repo compose overlays (`supabase/docker-compose.*.yml`) are fragments (logging, auth env,
templates). Trivy config detected **0** Dockerfiles. Manual review: no `privileged:`, no
`docker.sock` mounts, no `network_mode: host` in those YAML files. Privileged Docker
(`docker run --privileged --pid=host -v /:/host alpine:3.20`) remains in
`.github/scripts/gha-backup-lib.sh` — already recorded as a self-hosted runner process risk,
not an untrusted-PR exploit path (no `pull_request` triggers). Floating image tags stay
`F-SUPPLY-004`. `esm.sh/@supabase/supabase-js@2` stays **REMOVE WITH `F-OPS-003`**.

Install scripts `core-js` / `esbuild` / `fsevents`: present in the lockfile; scanners did not
label them malicious. Existence of install scripts is not malice.

Mixed registry: OSV and Trivy consumed `package-lock.json` and did **not** report SHA-512
integrity mismatches. Normalization remains `STRICT_RU_INFRA` hygiene, not a current exploit.

### ASVS 5.0 mapping

V13 Configuration · V14 Data Protection · V15 Secure Coding and Architecture

---

## PROGRAM 2 — External Attack Surface / DNS / Public Ports

**Status:** FINAL PASS / CLOSED
**Evidence:** LIVE READ-ONLY, DNS, TCP connect-only, SOURCE REVIEW
**Date:** 2026-09-18 · production SHA `aa53860` / bundle `index-CF3a-Pai.js` /
deploy [35300776577](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35300776577)

Passive external pre-audit from an unauthenticated Internet observer. No fixes. No deploy. No
VPS/DB mutations. No login, account creation, brute force, credential use, or exploitation.
Methods: `Resolve-DnsName` / `nslookup`, `curl.exe` GET/HEAD/OPTIONS, .NET `TcpClient`
connect-only, TLS handshake via `SslStream`. nmap **not installed** (not installed for this
Program). OpenSSL/whois/dig **not installed**. CAA type **NOT RUN** (Windows DNS client). UDP
and 1–65535 **NOT RUN**. Business mutations: **0**. Telegram/email sends: **0**.

Program 2 operator close 2026-09-18: live SSH from the existing local `id_ed25519` key.
Perimeter findings `F-EXT-003`…`F-EXT-008` and `F-EXT-010` are live-verified closed or
mitigated. `F-EXT-009` merged into `F-EXT-004`. Residual outside this program: registrar/CAA
(`F-EXT-002` PARTIAL / `STRICT_RU_INFRA`); Timeweb Zabbix server geography UNKNOWN; UDP/full
TCP census NOT RUN; `backup-to-gdrive` still PRESENT (`F-OPS-003`).

### Scope

**IN-SCOPE OWNED TARGETS** (from repo/config + live DNS; not invented):

| Hostname | Repo/config source | Live A |
|---|---|---|
| `vizium-space.ru` | site origin, legal URLs, `SITE_URL` | `186.246.9.139` |
| `www.vizium-space.ru` | `supabase/functions/_shared/cors.ts` allow-list | `186.246.9.139` |
| `api.vizium-space.ru` | `VITE_SUPABASE_URL`, `services/supabase.ts` | `186.246.9.139` |

NXDOMAIN (checked, not scanned as live hosts): `studio`, `storage`, `mail`, `backup`, `staging`
under `vizium-space.ru`. No AAAA on owned names.

**THIRD-PARTY / EXTERNAL REFERENCES — NOT SCANNED:** `mx.yandex.net` / `_spf.yandex.net`;
`api.telegram.org` / `t.me`; `s3.twcstorage.ru`; GitHub; npm/Docker Hub/`deno.land`; Let's
Encrypt (cert metadata only).

**Public IP inventory:** one address `186.246.9.139` for all three owned names. Classification:
**EXPECTED** (matches site+API). PTR: NXDOMAIN. No CDN/proxy hostname evidence (Caddy `Via` /
`Server` on some responses). Country: **UNKNOWN**.

### DNS inventory

| Hostname | Record | Target |
|---|---|---|
| `vizium-space.ru` | A | `186.246.9.139` |
| `vizium-space.ru` | NS | `ns1.timeweb.ru` `ns2.timeweb.ru` `ns3.timeweb.org` `ns4.timeweb.org` |
| `vizium-space.ru` | SOA | primary `ns1.timeweb.ru` admin `dns.timeweb.ru` |
| `vizium-space.ru` | MX | 10 `mx.yandex.net` |
| `vizium-space.ru` | TXT | SPF `v=spf1 include:_spf.yandex.net ~all`; `yandex-verification`; `mailru-verification` |
| `_dmarc.vizium-space.ru` | TXT | `v=DMARC1; p=quarantine; pct=25; rua/ruf=mailto:support@vizium-space.ru; adkim=s; aspf=s` |
| `mail._domainkey.vizium-space.ru` | TXT | DKIM `v=DKIM1; k=rsa; t=s` (RSA public present) |
| `www.vizium-space.ru` | A | `186.246.9.139` (same MX/TXT as apex; not a CNAME) |
| `api.vizium-space.ru` | A | `186.246.9.139` |
| `api.vizium-space.ru` | TXT | SPF `v=spf1 include:_spf.timeweb.ru ~all` (does not match apex Yandex SPF) |
| CAA | — | **NOT RUN** |

DKIM selectors `default` `tw1` `google` `s1` `s2` `selector1` `selector2` `k1` `timeweb`: none.

### www / non-www

| URL | Result |
|---|---|
| `https://vizium-space.ru/` | 200 HTML SPA, TLS OK, no redirect |
| `http://vizium-space.ru/` | **308** → `https://vizium-space.ru/` (path/query preserved) |
| `https://www.vizium-space.ru/` | TLS OK, **308** → `https://vizium-space.ru/` (path/query preserved) |
| `http://www.vizium-space.ru/` | **308** → `https://vizium-space.ru/` |

Canonical host after operator close: `https://vizium-space.ru`. `F-EXT-006` CLOSED.

### TCP connect-only (`186.246.9.139`)

Curated list + repo extras (`5173`). Timeout 2.5s. nmap not used.

| Port | Result | Class |
|---|---|---|
| 80 | OPEN | INTENDED PUBLIC |
| 443 | OPEN | INTENDED PUBLIC |
| 22 | OPEN | INTENDED MANAGEMENT — key-only after operator close `F-EXT-004` |
| 2222 | **CLOSED** (was OPEN) | extra SSH port removed `F-EXT-004` |
| 5432 | **CLOSED** | localhost-only Supavisor `F-EXT-003` |
| 6543 | **CLOSED** | localhost-only Supavisor `F-EXT-003` |
| 10050 | **CLOSED** from arbitrary Internet | host iptables allow-list Timeweb Zabbix IPs `F-EXT-010` |
| 53 | CLOSED/REFUSED | expected (auth DNS not on this host) |
| 20 21 23 25 110 143 465 587 993 995 2375 2376 3000 3001 4000 5000 6379 8000 8001 8080 8443 9000 9001 9090 9443 5173 | TIMEOUT/FILTERED | not externally reachable from this workstation |

No Docker API, Redis, Kong admin, Studio :3000, or mail daemon on the owner IP.

### HTTP(S) services

| Target | Status | Notes |
|---|---|---|
| `https://vizium-space.ru/` | 200 `text/html` | SPA; title «Пространство ВИЗИУМ Бета…»; assets `index-CF3a-Pai.js` / `index-BI9gzqZG.css` |
| `https://api.vizium-space.ru/` | 401 Basic `realm="restricted"` | Caddy; empty body — Studio/catch-all login wall `F-EXT-008` |
| `https://api.vizium-space.ru/rest/v1/` | 401 `text/plain` `Unauthorized` (12 B) | Kong/apikey gate; **PUBLIC BY DESIGN** with anon key |
| `https://api.vizium-space.ru/auth/v1/health` | 401 same | Auth reachable; unauth without apikey |
| `https://api.vizium-space.ru/storage/v1/` | 404 JSON `Route GET:/ not found` | Storage API reachable |
| public avatar PNG | 200 `image/png` | intended public object |
| `https://api.vizium-space.ru/functions/v1/` | 400 JSON `missing function name` | Functions gateway reachable |
| `/realtime/v1/` | 401 `Unauthorized` | Realtime reachable |
| `/studio` `/project/default` unmatched api paths | 401 Basic | Caddy catch-all, not unauthenticated Studio UI |
| `https://vizium-space.ru/studio` | SPA FALLBACK | not Studio |
| `:3000` on site/API | no HTTP response | matches filtered TCP |
| `http://186.246.9.139/` | 308 → `https://186.246.9.139/` | IP HTTPS TLS fail (no IP SAN) |

Grafana/Prometheus/Portainer/pgAdmin/MinIO/Kong admin/Caddy admin: no distinct product UI; unmatched API paths hit Basic auth. Not unauthenticated control panels.

### Sensitive files / maps / indexes / SEO

All listed secret-like paths on the site origin returned **SPA FALLBACK** (`200` `text/html` 3265 B
with `index-CF3a-Pai`). **No REAL FILE EXPOSED.** `robots.txt` / `sitemap.xml` SPA FALLBACK
(reconfirm `F-LAUNCH-001` / `F-LAUNCH-002`). Source maps: SPA FALLBACK — **real sourcemap
exposed = NO**. Directory paths `/assets/` `/uploads/` `/storage/` `/backup/` `/tmp/` `/logs/`
`/admin/` `/debug/`: SPA FALLBACK, no listing. Soft-404
`/prelaunch-nonexistent-vizium-program2`: SPA FALLBACK (`F-LAUNCH-003`). Intended static
`index-CF3a-Pai.js` / CSS are public assets, not secret files.

### TLS basic

Apex: Let's Encrypt YE1, SAN **apex only**, TLS 1.2, valid to 2026-12-03, hostname match YES.
API: Let's Encrypt YE2, SAN **api only**, TLS 1.2, valid to 2026-11-29, hostname match YES.
`www`: handshake FAIL (SAN does not include `www`). HTTP→HTTPS: www yes (308); **apex no**.
Cipher sweep deferred to Program 3.

### Headers (live `https://vizium-space.ru/`)

- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `Content-Security-Policy:` Program 2 snapshot was `frame-ancestors 'none'` only (`F-WEB-001`).
  **Superseded 2026-09-18 by Program 9:** enforcing
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.vizium-space.ru; font-src 'self'; connect-src 'self' https://api.vizium-space.ru wss://api.vizium-space.ru; media-src 'self' blob: https://api.vizium-space.ru; worker-src 'self' blob:; frame-src 'self' blob: https://api.vizium-space.ru; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests`.
  Program 2 remains CLOSED; this is a later Program 9 live header, not a P2 reopen.
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(self), geolocation=()`
- `Server`: absent on apex HTTPS; `Caddy` on www HTTP 308 and some API responses; API also `Via: 1.1 Caddy`
- `Alt-Svc: h3=":443"` on HTTPS.

### CORS

OPTIONS to Kong-fronted `/rest/v1/` and `/functions/v1/*` with `Origin: https://example.invalid`
returns `Access-Control-Allow-Origin: https://example.invalid` (reflection). Not `*`.
`Access-Control-Allow-Credentials` absent. Allow-Methods includes `CONNECT,TRACE`.
`otp-captcha` function itself sends `Access-Control-Allow-Origin: *` (PUBLIC BY DESIGN for
unauthenticated challenge). Edge `cors.ts` allow-list is **not** what Envoy OPTIONS enforces.
Finding: `F-EXT-005` (Envoy OPTIONS layer). No credentialed CORS.

### Edge surface (OPTIONS + unauthenticated GET only; no business POST)

Current deploy list: all named functions **reachable** (not 404). Typical unauth GET: `405`
`{"error":"method_not_allowed"}` with ACAO `https://vizium-space.ru`. Exceptions:

| Function | Unauth GET | Class |
|---|---|---|
| `otp-captcha` | 405; ACAO `*` | PUBLIC BY DESIGN |
| `guest-support` | 405 | GUEST ENDPOINT (secret in body on POST — not invoked) |
| `telegram-webhook` / `telegram-bot` | 500 `Unexpected end of JSON input` | PUBLIC BY DESIGN inbound; empty GET is not a Telegram test |
| `backup-to-gdrive` | 403 `disabled` | SERVICE ROLE / disabled; still deployed (`F-OPS-003`) |
| `generate-legal-docs` / `invite-client` | 400 JSON parse | AUTH REQUIRED (POST/JSON) |
| remaining `notify-*`, `terminate-own-account`, `file-hash-tip`, `consent-certificate`, `telegram-link`, `approve-file-deletion` | 405 | AUTH REQUIRED |
| `storage-signer` | Program 2 GET 500; **later live dest dir ABSENT** | do not claim still deployed — `F-EXT-007` CLOSED |
| `send-support-email` | Program 2 GET 500; **later live dest dir ABSENT** | do not claim still deployed — `F-EXT-007` CLOSED |

No live privileged stale worker (boot fails). Do not repeat CLOSED Telegram functional tests.

### Mail

Owner hosts do **not** expose 25/465/587. MX points at Yandex. SPF/DKIM/DMARC present as above.
`STRICT_RU_INFRA`: SMTP submission host `smtp.yandex.ru` (read-only 2026-09-23). Owner 2026-09-23: product «Яндекс 360 для бизнеса», tariff «Минимальный». Geography of storage after accept **UNVERIFIED**. Legal classification pending counsel.
Program 2 did not send mail.

### SSH

TCP/22 OPEN. Banner `SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.19`. Password-auth = **UNKNOWN**
(not tested). No login attempts. Hardening = Program 3 (`F-EXT-004`). Additional listener
TCP/2222 OPEN (`F-EXT-009`); no login attempted.

### Supavisor / Postgres pooler (not `supabase-db`)

**Before Program 2E (Program 2 external probe):** TCP/5432 OPEN. `SSLRequest` reply `N`
(PostgreSQL protocol, SSL not offered). No authentication. Publicly reachable. 6543 also
externally reachable.

**Live architecture (Program 2E owner inspect):** `supabase-db` had **no** host PortBindings
and was **not** recreated. Public 5432/6543 were **Supavisor** (`supabase-pooler`) compose
host publishes on all interfaces.

**After Program 2E live fix:** Internet → 5432 = CLOSED; Internet → 6543 = CLOSED. Host
listeners `127.0.0.1:5432` and `127.0.0.1:6543` only. `F-EXT-003` FIXED / LIVE VERIFIED /
CLOSED. No DB login, no DB mutation, no credential rotation.

### Error disclosure

401 bodies are 12-byte `Unauthorized`. Edge errors are short JSON (`method_not_allowed`,
`Unexpected end of JSON input`, boot error). No stack traces, filesystem paths, SQL, env
values, or internal IPs observed.

### Extra SAN / subdomains

Certificates SAN = single name each (apex or api). No extra VIZIUM hostnames on certs.
`www` not on apex cert.

### STRICT_RU_INFRA discoveries (evidence only)

| Item | Evidence | Country |
|---|---|---|
| DNS operator | NS/SOA Timeweb hostnames | UNKNOWN |
| TLS issuer | Let's Encrypt `O=Let's Encrypt, C=US` | issuer `C=US`; not a data-host claim |
| Mail | MX `mx.yandex.net` + Yandex SPF | UNKNOWN / REVIEW REQUIRED |
| VPS hoster | IP `186.246.9.139`, no PTR | UNKNOWN |
| Registrar | RDAP.org 404; no whois client | UNKNOWN |

Do not infer Russia from `.ru`, Russian UI, or Timeweb/Yandex names.

### External attack surface map

| TARGET | HOST/IP | PORT | SERVICE | PUBLIC INTENDED? | AUTH BOUNDARY | DATA CLASS | OWNER/PROVIDER | COUNTRY | STATUS | EVIDENCE |
|---|---|---|---|---|---|---|---|---|---|---|
| Site SPA | `vizium-space.ru` / `186.246.9.139` | 443 | Caddy static + SPA | yes | none (public UI) | public HTML/JS | owner / Caddy | UNKNOWN | INTENDED | GET 200 |
| Site HTTP | same | 80 | Caddy file-server | mixed | none | public HTML over HTTP | owner | UNKNOWN | REVIEW — no HTTPS redirect | GET 200 |
| API gateway | `api.vizium-space.ru` / same IP | 443 | Caddy → Envoy/Kong → Supabase | yes | anon key / JWT / function auth | app API | owner | UNKNOWN | INTENDED | 401 without key |
| Studio/catch-all | `api.vizium-space.ru/` | 443 | Caddy basic auth | no | HTTP Basic | admin UI if behind wall | owner | UNKNOWN | REVIEW REQUIRED | 401 Basic |
| PostgreSQL (`supabase-db`) | Docker network only | n/a (no host PortBindings) | Postgres | no | container network | primary DB | owner | UNKNOWN | **NOT publicly published** | LIVE inspect Program 2E |
| Supavisor (`supabase-pooler`) | host `127.0.0.1` | 5432, 6543 | Postgres pooler | no | localhost-only after 2E | pooler to DB | owner | UNKNOWN | **localhost-only** (was public) | Program 2E live fix |
| SSH | `186.246.9.139` | 22 | OpenSSH 9.6p1 | ops | UNKNOWN | host admin | owner | UNKNOWN | REVIEW REQUIRED | banner `F-EXT-004` |
| SSH (alt) | `186.246.9.139` | 2222 | SSH | ops | UNKNOWN | host admin | owner | UNKNOWN | REVIEW REQUIRED | TCP OPEN `F-EXT-009` |
| Zabbix agent | `186.246.9.139` | 10050 | Zabbix | no | UNKNOWN | host metrics | owner / UNKNOWN server | UNKNOWN | REVIEW REQUIRED | TCP OPEN `F-EXT-010` |
| Mail | `smtp.yandex.ru` / `mx.yandex.net` | 587 submit; MX 10 | Yandex SMTP | third-party | Yandex | OTP/invite mail | Yandex | cert subject Moscow; storage after accept UNVERIFIED | NOT A MAIL SEND | Read-only 2026-09-23: host, port, STARTTLS. Owner 2026-09-23: Яндекс 360 для бизнеса. Legal classification pending counsel |
| Telegram | `api.telegram.org` | n/a | Bot API | third-party | bot token (not tested) | notify metadata | Telegram | foreign | NOT SCANNED | repo only |

### NOT RUN

CAA; UDP; full TCP 1–65535; nmap/Nuclei/ZAP/Nikto; whois/RDAP registrar; SSH auth policy;
TLS cipher inventory; any authenticated API/RPC; Studio login; Postgres login (none in
Program 2E).

### Program 3 follow-ups (no Program 2E claim of persistence)

Reconcile live localhost-only Supavisor binds into persistent compose / provisioning
(`vps-harden-infra.py` currently will **not** rewrite `${POSTGRES_PORT}:5432` variable
mappings and inspects `supabase-db` rather than `supabase-pooler`). SSH 22 + 2222 policy;
HTTP→HTTPS apex redirect; `www` certificate SAN or redirect www→apex; Envoy CORS allow-list
vs reflection; Caddy Studio basic-auth review; Zabbix 10050 exposure. CSP (`F-WEB-001`) was
**CLOSED in Program 9** (2026-09-18; live enforcing `default-src 'self'`). `backup-to-gdrive` was PRESENT at that time; removed in Program 10 (`F-OPS-003` CLOSED).

### F-EXT-001 — external surface never enumerated

- **severity:** n/a — REQUIRED VERIFICATION
- **status:** **CLOSED** (verification performed 2026-09-18)
- **evidence:** LIVE READ-ONLY + DNS + TCP connect-only
- **affected surface:** `vizium-space.ru`, `www.vizium-space.ru`, `api.vizium-space.ru`,
  `186.246.9.139`
- **description:** the gap “never enumerated” is closed. Remaining issues are recorded as
  `F-EXT-003` (CLOSED) … `F-EXT-010` and `F-EXT-002` (partial).
- **fix status:** n/a · **deploy:** n/a · **final verify:** this Program 2 pass

### F-EXT-002 — DNS, registrar and TLS issuer are unidentified

- **severity:** n/a — REQUIRED VERIFICATION · `STRICT_RU_INFRA`
- **status:** PARTIAL
- **evidence:** LIVE DNS + LIVE TLS + official TCI WHOIS 2026-09-19 + CAA NODATA
- **description:** Registrar is **TIMEWEB-RU** / TimeWeb.Domains LLC (**APPROVED — RUSSIA** as accredited .RU registrar). Authoritative NS remain Timeweb (`ns1/ns2.timeweb.ru`, `ns3/ns4.timeweb.org`) — DNS control-plane/anycast geography **REVIEW REQUIRED** (inventory; not a LEGAL / RKN GO blocker since 2026-09-22). ACME issuer Let's Encrypt `C=US` — `F-LAUNCH-011`. CAA records **absent** (not HIGH). `www` canonical redirect remains 308 (Program 2 `F-EXT-006` closed).

### F-EXT-003 — public Supavisor / Postgres pooler on TCP 5432 and 6543

- **severity:** HIGH · **launch blocker:** no (closed)
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **confidence:** HIGH
- **evidence:**
  - Program 2 LIVE READ-ONLY: TCP `186.246.9.139:5432` OPEN; PostgreSQL `SSLRequest` reply `N`.
    No authentication.
  - LIVE VPS INSPECTION (owner, Timeweb console): `supabase-pooler` PortBindings
    `5432/tcp` → HostIp `""` / HostPort `5432`; `6543/tcp` → HostIp `""` / HostPort `6543`.
    `supabase-db` had **no** host PortBindings.
  - LIVE CONFIG CHANGE: compose `supavisor.ports` was
    `${POSTGRES_PORT}:5432` and `${POOLER_PROXY_PORT_TRANSACTION}:6543` (all interfaces).
    Changed to `127.0.0.1:${POSTGRES_PORT}:5432` and
    `127.0.0.1:${POOLER_PROXY_PORT_TRANSACTION}:6543`. Backup
    `docker-compose.yml.bak-program2`. Recreated **only**
    `docker compose up -d --force-recreate --no-deps supavisor`. **`supabase-db` was not
    recreated.**
  - LOCAL LISTENER VERIFICATION: `127.0.0.1:5432` and `127.0.0.1:6543` present. No
    `0.0.0.0:5432`, `[::]:5432`, `0.0.0.0:6543`, `[::]:6543`.
  - EXTERNAL NEGATIVE TCP PROBE (Windows): 5432 = FALSE, 6543 = FALSE.
  - After recreate: `supabase-pooler` healthy; other Supabase services healthy/running;
    `https://vizium-space.ru` HTTP 200.
  - No DB login. No DB data mutation. No DB credential rotation.
- **affected surface:** Supavisor / `supabase-pooler` host publishes (not `supabase-db`)
- **description:** conceptual “public PostgreSQL” was imprecise. The public listeners were
  the **Postgres pooler (Supavisor)** on TCP 5432 and 6543, published on all host interfaces.
  Root cause: Docker host publication (`HostIp ""`). Internal Docker networking was left
  intact. `supabase-db` itself was never host-published.
- **impact (historical):** network-level access to the pooler/Postgres protocol from the
  Internet. Remaining controls (pg_hba, passwords, SSL) were **not** tested. Closed on
  perimeter bind, not on demonstrated login.
- **architecture (keep this distinction):** `supabase-db` = **NOT** publicly published.
  `supabase-pooler` = **was** publicly published; **now** localhost-only.
- **regression risk:** the live compose change is **manual** on the VPS and is **not** in
  this repository’s tracked compose. Future `docker compose up` from upstream/unpatched
  compose can republish all-interfaces. `scripts/vps-harden-infra.py` rewrites numeric
  `host:container` ports to `127.0.0.1` except 80/443, but its regex does **not** match
  `${POSTGRES_PORT}:5432` / `${POOLER_PROXY_PORT_TRANSACTION}:6543` variable mappings, it
  inspects `supabase-db` (wrong service for this finding), and it does **not** recreate
  `supavisor`. Persistent source must be reconciled so deploys cannot regress.
- **fix status:** live on VPS · **deploy:** n/a (manual console; not this repo) ·
  **final verify:** LIVE VPS INSPECTION + LIVE CONFIG CHANGE + LOCAL LISTENER + EXTERNAL
  NEGATIVE TCP

### F-EXT-004 — SSH management surface (ports 22 and historically 2222)

- **severity:** INFO / hardening · **launch blocker:** no
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **confidence:** HIGH
- **evidence:** operator 2026-09-18. Existing local ED25519 key authenticates as root.
  Effective `sshd -T`: `port 22` only, `permitrootlogin without-password` (OpenSSH alias of
  `prohibit-password`), `passwordauthentication no`, `pubkeyauthentication yes`,
  `kbdinteractiveauthentication no`, `maxauthtries 3`. Independent new key session proved.
  Password-only BatchMode: `Permission denied (publickey)`. TCP/2222 externally FALSE.
  Fail2ban active, jail port 22. Conflicting drop-ins moved aside; `00-vizium-hardening.conf`
  is authoritative. `F-EXT-009` merged here.
- **affected surface:** VPS SSH
- **description:** dual-port + password-auth exposure is closed. TCP/22 remains the intended
  management port. Root key login kept (`PermitRootLogin no` not used). Timeweb console remains
  the recovery path.
- **fix status:** live · **deploy:** n/a (host sshd) · **final verify:** new key session +
  external 2222 closed + password negative

### F-EXT-005 — Envoy CORS reflects unapproved `Origin`

- **severity:** MEDIUM
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **confidence:** HIGH
- **evidence:** live `lds.template.yaml` virtual-host CORS was `regex: ".*"` plus
  `CONNECT,TRACE`. Replaced with exact `https://vizium-space.ru` and
  `https://www.vizium-space.ru`, methods `GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD`. Recreated
  `api-gw` / `supabase-envoy` (healthy). External OPTIONS `Origin: https://example.invalid` on
  `/rest/v1/` does **not** reflect that origin. OPTIONS with `Origin: https://vizium-space.ru`
  returns ACAO that origin and no CONNECT/TRACE. `otp-captcha` ACAO `*` remains PUBLIC BY DESIGN.
- **affected surface:** Envoy virtual-host CORS (not Kong; no Kong container)
- **fix status:** live template + recreate · **deploy:** script `vps-apply-envoy-cors.py` ·
  **final verify:** external OPTIONS

### F-EXT-006 — `www` TLS broken; apex HTTP does not redirect to HTTPS

- **severity:** MEDIUM
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **confidence:** HIGH
- **evidence:** Caddyfile replaced (backup `Caddyfile.bak-program2-20260918045918`), validated,
  graceful reload. External: `http://vizium-space.ru/foo?x=1` 308 →
  `https://vizium-space.ru/foo?x=1`; `https://vizium-space.ru/` 200; `http://www` and
  `https://www` (TLS OK) 308 to apex with path/query preserved.
- **affected surface:** canonical host / TLS
- **fix status:** live Caddy reload · **deploy:** `deploy/caddy-public.Caddyfile` +
  `vps-apply-caddy-public.py` · **final verify:** external curl

### F-EXT-007 — stale Edge names (`storage-signer`, `send-support-email`)

- **severity:** LOW (historical) · **launch blocker:** no
- **status:** **CLOSED** (live dest directories **ABSENT**; do not claim they remain deployed)
- **confidence:** HIGH
- **evidence:** Program 2 unauthenticated GET returned 500 `InvalidWorkerCreation` / missing
  entrypoint for those names. Owner live follow-up: `storage-signer` and
  `send-support-email` directories are **already ABSENT** under the functions dest volume.
  `send-support-email` deleted in git `22470fa` (2026-03-10); `storage-signer` deleted
  `789bdce` (2026-09-01). No current repo callers. `backup-to-gdrive` remains **PRESENT**
  and stays `F-OPS-003` / `STRICT_RU_INFRA` (not this ID).
- **affected surface:** functions runtime inventory
- **description:** do **not** claim stale function directories remain deployed. Prior 500s
  are consistent with missing workers / gateway names, not a live privileged worker.
  `REMOVE_STALE` in deploy-ui was **reverted**: live dest also contains `main` (runtime
  bundle). A keep-list delete would have removed a legitimate directory.
- **fix status:** live dest dirs absent · **deploy:** n/a · **final verify:** live `ls` ABSENT

### F-EXT-008 — Supabase Studio public reverse-proxy on `api` origin

- **severity:** INFO · **launch blocker:** no
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **confidence:** HIGH
- **evidence:** Caddy catch-all no longer reverse-proxies `studio:3000`. Unmatched
  `https://api.vizium-space.ru/` and `/studio` return **404** with **no**
  `WWW-Authenticate: Basic`. Known API paths remain reachable (`/rest/v1/` 401 without key,
  `/functions/v1/` 400 missing name). Studio container remains Docker-network only
  (`HostConfig.PortBindings = {}`).
- **affected surface:** API hostname catch-all
- **description:** Studio is not an Internet-routable admin surface.
- **fix status:** live Caddy · **deploy:** `caddy-public.Caddyfile` · **final verify:**
  external 404, no Basic

### F-EXT-009 — additional SSH listener on TCP/2222

- **severity:** INFO · **launch blocker:** no
- **status:** **MERGED / CLOSED** into `F-EXT-004`
- **evidence:** same sshd, `Port 22` + `Port 2222`. Extra port removed. External TCP/2222 FALSE.

### F-EXT-010 — Zabbix agent TCP/10050 is Internet-reachable

- **severity:** INFO (after allow-list) · **launch blocker:** no
- **status:** **MITIGATED / LIVE VERIFIED / CLOSED** for arbitrary Internet exposure
- **confidence:** HIGH
- **evidence:** package `zabbix-agent-timeweb`; `Server=` 92.53.116.12 / .111 / .119
  (PTR `mx1.timeweb.ru`, `zabbixvds1.timeweb.net`, `zabbixvdsdev.timeweb.net`). Listen
  `0.0.0.0:10050`. Host iptables chain `VIZIUM-ZABBIX10050` allows only those three IPs, then
  DROP. Persisted `/etc/iptables/rules.v4` + `vizium-iptables.service`. External TCP/10050
  from the audit workstation = FALSE. Agent left running. Geography of Timeweb Zabbix servers
  = **UNKNOWN** (`STRICT_RU_INFRA` review, not a demonstrated foreign processor).
- **affected surface:** host monitoring agent
- **fix status:** live iptables · **deploy:** `vps-restrict-zabbix.py` · **final verify:**
  external negative TCP

### ASVS 5.0 mapping

V12 Secure Communication · V13 Configuration

### Program 2A — perimeter containment implementation review (2026-09-18)

**Status:** IMPLEMENTATION REVIEW / **NO LIVE MUTATION**
SSH from this workstation: **unavailable** (empty `%USERPROFILE%\.ssh`, no config). Deploy UI
self-hosted runner can inspect, but no deploy was authorized.

**Owner read-only commands (VPS, no secrets in output):**

```
ss -lntp | grep -E ':5432|:22|:80|:443'
docker ps --format '{{.Names}} {{.Ports}}'
docker inspect -f '{{.Name}} {{json .HostConfig.PortBindings}} {{json .NetworkSettings.Ports}}' supabase-db
# compose on disk vs running:
grep -n '5432' /root/supabase/docker/docker-compose.yml /root/supabase/docker/docker-compose.override.yml
sshd -T | grep -E 'permitrootlogin|passwordauthentication|pubkeyauthentication|listenaddress'
test -f /etc/ssh/sshd_config.d/vizium-hardening.conf && echo ssh_dropin_present
docker exec supabase-caddy wget -qO- http://127.0.0.1:2019/config/apps/http/servers
# Kong CORS (path may vary):
grep -n -i cors /root/supabase/docker/volumes/api/kong.yml | head
ufw status verbose || iptables -L DOCKER -n | head
```

**Superseded by Program 2E:** the `db` recreate proposal was **wrong**. Live public ports were
`supavisor` / `supabase-pooler`, not `supabase-db`. Do not recreate `supabase-db` for this
finding.

`vps-harden-infra.py` inspect-logging still targets `supabase-db` PortBindings (wrong
service for F-EXT-003) and still does not recreate `supavisor`. See Program 2E regression
risk.

No STRICT_RU_INFRA geography proof added (no hoster panel/SSH).

CLOSED Telegram Waves: **not affected** (no notify payload/auth change). Stale-function prune
keep-list includes all current notify-* + `telegram-webhook`.

### Program 2E — F-EXT-003 live closure (2026-09-18)

**Status:** F-EXT-003 **FIXED / LIVE VERIFIED / CLOSED**. Program 2 overall remains
**FINDINGS**.

Owner applied the approved live Supavisor perimeter fix in the Timeweb VPS console. This
ledger records that mutation; this repository was **not** the live source of the compose
edit. **No commit / no push / no deploy** in Program 2E.

**Before:** `supabase-pooler` PortBindings `5432/tcp` and `6543/tcp` on HostIp `""`. External
Windows TCP: 5432 reachable, 6543 reachable. Compose `supavisor.ports` all-interfaces.

**Change:** bind `127.0.0.1:${POSTGRES_PORT}:5432` and
`127.0.0.1:${POOLER_PROXY_PORT_TRANSACTION}:6543`. Backup `docker-compose.yml.bak-program2`.
Only `docker compose up -d --force-recreate --no-deps supavisor`. **`supabase-db` was not
recreated.**

**After:** pooler healthy; other services healthy/running; site HTTP 200. Listeners
`127.0.0.1:5432` and `127.0.0.1:6543` only. External TCP 5432/6543 = FALSE. Internet →
Supavisor 5432/6543 = CLOSED. Internal Docker networking intact.

**Architecture (mandatory):** `supabase-db` was never publicly published. `supabase-pooler`
was public and is now localhost-only.

**Regression (closed in operator persist):** `scripts/vps-harden-infra.py` now rewrites
`${POSTGRES_PORT}:5432` / `${POOLER_PROXY_PORT_TRANSACTION}:6543`, asserts `supabase-pooler`
localhost-only, inspects db vs pooler, and recreates `supavisor` only if still public.

**Also recorded:** `F-EXT-007` dest dirs ABSENT; `backup-to-gdrive` PRESENT (`F-OPS-003`).

No DB login. No DB data mutation. No DB credential rotation.

### Program 2 — autonomous operator close (2026-09-18)

**Status:** **FINAL PASS / CLOSED**

Autonomous SSH used the existing local ED25519 key (already in `authorized_keys`). GitHub
Deploy UI is a **self-hosted runner on this VPS** (`actions.runner...vizium-vps.service`),
not a Windows SSH hop.

Live mutations: compose assert (no pooler recreate); Envoy CORS + `api-gw` recreate; Caddy
validate/reload; sshd key-only port 22; iptables 10050 allow-list. No `supabase-db` recreate.
No DB login/mutation. No credential rotation. One automatic sshd rollback path existed; it
did not fire after the alias fix (`without-password`).

Residual not in this close: `F-EXT-002` registrar/CAA; Timeweb Zabbix geography UNKNOWN;
`F-OPS-003` `backup-to-gdrive` PRESENT; UDP/full TCP census NOT RUN.

---

## PROGRAM 3 — VPS / Linux / Docker / Caddy / TLS

**Status:** **FINAL PASS / CLOSED**
**Evidence:** LIVE READ-ONLY + LIVE HARDENING + SCANNER (Trivy 0.74.0) + NEGATIVE PROBE
**Close date:** 2026-09-18
**Live proxy:** Caddy 2.11.4 (not Nginx, not Kong). API gateway: Envoy v1.39.0.

Program 1 image-scan transfer: **DONE / TRIAGED** (`F-VPS-003`). Program 2 perimeter
regression after Program 3 mutations: **PASS**. Overall `LAUNCH STATUS` remains **NO-GO**
(`STRICT_RU_INFRA` unresolved). Do not reopen Programs 1–2 without regression.

### Live baseline (2026-09-18)

| Field | Value |
|---|---|
| hostname | `msk-1-vm-10cu` |
| OS | Ubuntu 24.04.4 LTS (Noble) |
| kernel | `6.8.0-139-generic` x86_64 (matches installed `linux-image-6.8.0-139-generic`) |
| virt | KVM |
| uptime | ~1 week 19 hours (not rebooted in this program) |
| time | UTC, NTP active, clock synchronized |
| disk | `/` 77G, 31% used, inodes 6% |
| memory | 7.8 Gi, ~5.9 Gi available, swap **none** |
| reboot-required | **YES** (`libc6`) — **NEEDS CONTROLLED REBOOT**, not performed |
| unattended-upgrades | enabled/active; `Automatic-Reboot` remains false |

Host security pocket applied narrowly (no Docker restart, no reboot): `perl` / `libperl5.38t64`
`5.38.2-3.2ubuntu0.6`, `libsqlite3-0` `3.45.1-1ubuntu2.8`, `libaom3` `3.8.2-2ubuntu0.2`.
`docker-ce` `29.7.2` → `29.8.1` **not** installed (would restart the engine).

UID 0: **root only**. Login shells: `root`, `sync`, `github-runner` (password locked).
`sudo` group empty. `github-runner` has **no sudo**. `docker` group: `github-runner` only
(docker group ≅ root). Root SSH remains key-only by design (`PermitRootLogin without-password`).
No dedicated non-root sudo admin was created (not mandatory while root-key-only is controlled).

### Program 2 regression (reverified in Program 3)

`sshd -t` rc=0. `sshd -T`: Port **22 only**; `permitrootlogin without-password`;
`passwordauthentication no`; `pubkeyauthentication yes`; `kbdinteractiveauthentication no`;
`maxauthtries 3`. Fail2ban active, `sshd` jail active. External TCP: 22/80/443 **OPEN**;
2222/5432/6543/8000/10050/2375/2376/2019 **CLOSED**. HTTPS apex **200**; HTTP apex **308** HTTPS;
www valid TLS **308** apex; api unmatched **404** (no Studio Basic); REST unauth **401**;
Auth/Storage/Edge reachable through Caddy/Envoy. `F-EXT-004` remains CLOSED (no reopen).

### Firewall architecture and persistence

UFW inactive. Filtering is iptables (not nftables service, not netfilter-persistent).
`/etc/iptables/rules.v4` exists as a leftover; **netfilter-persistent is not installed**, so
that file is **not** the boot path.

Actual persistence:

- `/usr/local/sbin/vizium-host-firewall.sh`
- systemd `vizium-iptables.service` (enabled, oneshot, `RemainAfterExit=yes`, **active**)
- `docker.service.d/vizium-firewall.conf` `ExecStartPost=` same script (DOCKER-USER re-applied
  after Docker recreates chains)

INPUT policy remains **ACCEPT** (full default-deny not applied: DHCP/provider lockout risk).
Explicit INPUT DROP: 8000, 2375, 2376. `VIZIUM-ZABBIX10050` allow-list
`92.53.116.12/111/119` then DROP. DOCKER-USER on WAN `eth0`: allow 80/tcp, 443/tcp, 443/udp,
ESTABLISHED/RELATED; DROP other WAN→container including 8000/2375/2376. Container egress
preserved. Tracked reapply: `scripts/vps-apply-host-firewall.py`.

Supavisor binds `127.0.0.1:5432` and `127.0.0.1:6543`. `supabase-db` unpublished.
Live `.env` `COMPOSE_FILE=docker-compose.yml:docker-compose.caddy.yml` so future
`compose up` does not republish Envoy `:8000`.

### Public listeners

| Bind | Class |
|---|---|
| 0.0.0.0:22 sshd | INTENDED |
| 0.0.0.0:80/443 docker-proxy (Caddy) | INTENDED |
| 0.0.0.0:443/udp docker-proxy (HTTP/3) | INTENDED (Caddy Alt-Svc h3) |
| 0.0.0.0:10050 zabbix_agentd | SOURCE-RESTRICTED (iptables allow-list) |
| 127.0.0.1:5432 / 6543 pooler | LOCALHOST |
| 127.0.0.53/54:53 systemd-resolved | LOCALHOST |
| Docker 2375/2376, Caddy 2019, Envoy 8000 | not host-published |

No unexpected public listener vs Program 2.

### Docker daemon

Docker 29.7.2. No `/etc/docker/daemon.json`. Socket `/var/run/docker.sock` mode **660**
`root:docker` (not world-accessible). No TCP daemon on 2375/2376. Overlay2 storage.
No live-restore configured. userland-proxy default on (docker-proxy listeners observed).

### Containers (runtime application)

13 running. None privileged. No docker.sock mounts. No host PID/network/IPC. CapAdd/CapDrop
null (default). Rootfs writable. Restart `unless-stopped`. Networks: `supabase_default` only.

Internet-facing: Caddy (80/443). All other app containers Docker-internal except Supavisor
localhost publishes.

`backup-to-gdrive`: function directory **PRESENT** on the functions volume; **no** dedicated
container, **no** public listener, **no** extra privilege. Host-security impact in Program 3:
none beyond `F-OPS-003` remaining as STRICT_RU_INFRA removal work.

### Self-hosted runner

Unit `actions.runner.nikitakozlovskiy49-cmd-vizium-space.vizium-vps.service` active.
User `github-runner` uid 997; **docker group**; **no sudo**. Workflow: `push` `main` +
`workflow_dispatch` only; **no** `pull_request` / `pull_request_target`;
`persist-credentials: false`. If malicious code lands on `main` or a workflow is maliciously
changed: **FULL ROOT / HOST CONTROL** via docker.sock. Recorded under `F-OPS-004` (not closed;
no provider migration). Not a new application HIGH while only trusted-main can execute.

### TLS / Caddy

Caddy **v2.11.4**. Admin API 2019 container-only (not host-published, external TCP false).
`header -server` in tracked Caddyfile. HSTS `max-age=31536000; includeSubDomains` live.
HTTP/3 advertised (`Alt-Svc: h3=":443"`). Automatic HTTPS; certs in `supabase_caddy_data`.

| Hostname | TLS 1.0 | TLS 1.1 | TLS 1.2 | TLS 1.3 | Cert |
|---|---|---|---|---|---|
| vizium-space.ru | client/library + Caddy min 1.2: no | no | yes | yes (AES_128_GCM, ECDSA, verify OK) | CN/SAN apex; 2026-09-04 → 2026-12-03 |
| www.vizium-space.ru | no | no | yes | yes | CN/SAN www; 2026-09-18 → 2026-12-17 |
| api.vizium-space.ru | no | no | yes | yes | CN/SAN api; 2026-08-31 → 2026-11-29 |

OpenSSL 3 on the VPS cannot even offer TLS 1.0/1.1 (`no protocols available`). Caddy 2 default
minimum is TLS 1.2. Chain verify OK. Cipher micro-optimization not a launch blocker.

### Image inventory (live running, not repo tags)

| Container | Image | Digest available |
|---|---|---|
| supabase-envoy | envoyproxy/envoy:v1.39.0 | yes (RepoDigest) |
| supabase-pooler | supabase/supavisor:2.9.5 | yes |
| supabase-edge-functions | supabase/edge-runtime:v1.74.0 | yes |
| realtime | supabase/realtime:v2.102.3 | yes |
| supabase-auth | supabase/gotrue:v2.189.0 | yes |
| supabase-rest | postgrest/postgrest:v14.12 | yes |
| supabase-caddy | **caddy:2** (mutable tag) | yes at current pull |
| supabase-storage | supabase/storage-api:v1.60.4 | yes |
| supabase-mail-templates | **caddy:2-alpine** (mutable tag) | yes at current pull |
| supabase-studio | supabase/studio:2026.08.03-sha-022b374 | yes |
| supabase-meta | supabase/postgres-meta:v0.96.6 | yes |
| supabase-db | supabase/postgres:17.6.1.136 | yes |
| supabase-imgproxy | darthsim/imgproxy:v3.30.1 | yes |

Registries are Docker Hub / foreign → `STRICT_RU_INFRA` **REVIEW REQUIRED**, not
`APPROVED — RUSSIA`. `F-SUPPLY-004` remains an infra/provider item.

### Scanner

Trivy **0.74.0** Linux-64bit, SHA-256 `2ae6fe3ee734b7fdf11335663e18c75ea12dccc76062f09f164a3b0f8be4371a`
from official GitHub `checksums.txt`. Installed under `/opt/vizium-trivy`. `--disable-telemetry`.
No cloud login. Scanned **running image IDs only** (no pull-latest). Cache
`/var/tmp/vizium-trivy-cache` (audit tooling, not a production dependency).

Scanner totals: 4110 CRITICAL+HIGH rows, 965 unique CVE IDs. **Not equated with exploitability.**

Internet-facing: Envoy **0 CRITICAL / 0 HIGH**. Caddy **0 CRITICAL** / 40 HIGH (mostly Go
stdlib/curl leftovers; Caddy uses Go TLS). Postgres image 0 CRITICAL. PostgREST 0 CRITICAL.

Internal CRITICAL examples (not Internet-reachable as deployed):

- Studio Next.js `GHSA-2xp9-vwfh-vxw4` / `CVE-2026-75604` (one variant is Windows-hosted RCE;
  Studio is Docker-internal Linux, public route removed in Program 2)
- Supavisor Debian old-image packages including **exim4** (package present; not a public MTA;
  pooler localhost-only)
- `linux-libc-dev` kernel-header CVEs (not the running host kernel)
- gotrue/imgproxy `google.golang.org/grpc` `CVE-2026-33186` (library present; not a confirmed
  browser-reachable gRPC authz path)

No blind image upgrades (Supabase compatibility). Triage: **ACCEPTED RISK** `F-VPS-003` pending
a compatible stack refresh. Not promoted to Program 3 HIGH.

### Secrets / permissions (values not recorded)

`.env` **600** root:root. `volumes/db/*.sql` **600** (were 0644; corrected). SSH host keys
and `authorized_keys` **600**. `/root` **700**. docker.sock **660**. `/etc/vizium/backup.env`
**640** root:github-runner (readable by the runner; same blast radius as `F-OPS-004`).
Directory mode tightened to **750** (not recursive): storage, functions, Caddy config,
`/opt/actions-runner`. Postgres data dir **700**. Docker volumes **701** root:root (engine
default). No world-readable private keys found in the inspected set.

### Logging / disk

Compose YAML has `json-file` `max-size=50m` `max-file=3` from `vps-harden-infra.py`.
Recreated with live limits: studio, meta, imgproxy. Still without live max-size (YAML present,
no db/caddy recreate in this program): **caddy, db, storage, mail-templates**. Disk 31%,
container writable layers 119 MB. **Transferred** to Program 10 `F-OPS-002` rather than
recreating Postgres/Caddy for a checkbox. `docker system prune` **not** run.

### Sysctl

`ip_forward=1` (Docker). `accept_redirects=0`, `accept_source_route=0`, `rp_filter=2`,
`dmesg_restrict=1`, `kptr_restrict=1`, `unprivileged_bpf_disabled=2`, protected symlinks/
hardlinks=1, `ptrace_scope=2`, `send_redirects=1`. No CIS paste; no sysctl writes.

### Systemd / unused services

Enabled/active: docker, fail2ban, zabbix-agent, unattended-upgrades, vizium-iptables,
GitHub runner. `vizium-backup.service` loaded inactive (timer/ops; Program 10). No FTP/Telnet/
rpcbind/NFS/SMB/mail daemon found enabled. Provider agent identified as Timeweb Zabbix before
any change; left running.

### Zabbix

`Server=92.53.116.12,92.53.116.111,92.53.116.119` matches the iptables allow-list. Arbitrary
Internet to 10050 remains CLOSED. Agent TLS keys not set (plaintext to those servers).
Telemetry class: host metrics to Timeweb-named endpoints; geography **UNKNOWN** /
`STRICT_RU_INFRA` REVIEW REQUIRED. Not broken.

### Reboot survivability (not tested by reboot)

Trusted by unit enablement + Docker ExecStartPost + compose `unless-stopped` + sshd drop-in
already on disk + Caddyfile tracked + Envoy template tracked + `COMPOSE_FILE` overlay.
Controlled reboot remains Program 10 / ops (`libc6` reboot-required). No manufactured downtime.

### STRICT_RU_INFRA discoveries (evidence only)

- VPS hostname `msk-1-vm-10cu` / KVM: **lead only**, geography still **UNKNOWN** (do not infer
  Russia from `msk`).
- Image registries: Docker Hub — REVIEW REQUIRED, not APPROVED — RUSSIA.
- Certificate issuer: Let's Encrypt — not a data-host claim.
- Monitoring: Timeweb Zabbix servers — REVIEW REQUIRED / UNKNOWN geography.
- CI: GitHub control plane + self-hosted runner FULL ROOT — `F-OPS-004` unchanged.
- `backup-to-gdrive` still PRESENT — `F-OPS-003` unchanged.

### F-VPS-001 — host and container posture never verified

- **severity:** n/a — REQUIRED VERIFICATION
- **status:** **FINAL PASS / CLOSED**
- **evidence:** LIVE READ-ONLY 2026-09-18 (SSH as root, key-only)
- **affected surface:** production VPS, Docker Compose stack, Caddy, Envoy, TLS
- **description:** inspection path restored. OS, users, SSH, firewall persistence, Docker
  daemon/socket, container privileges/mounts, runner blast radius, images, Trivy triage,
  secret file modes, logging, Caddy admin, TLS 1.2/1.3, Program 2 regression all recorded
  above. Prior “SSH unavailable” note is obsolete.
- **fix status:** verified · **deploy:** n/a for inspection · **final verify:** this Program 3 pass

### F-VPS-002 — Envoy / api-gw republished host port 8000 without Caddy overlay

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **confidence:** HIGH
- **evidence:** `docker compose up --force-recreate --no-deps api-gw` without
  `docker-compose.caddy.yml` published `0.0.0.0:8000`. Recreated with both compose files;
  `HostConfig.PortBindings = {}`. External TCP/8000 false. Live `.env`
  `COMPOSE_FILE` includes the Caddy overlay. Deploy scripts now recreate via `docker:27-cli`
  with both files and fail if PortBindings are non-empty.
- **affected surface:** Envoy host publish
- **fix status:** live + tracked scripts · **final verify:** external 8000 closed; site 200 / REST 401

### F-VPS-003 — production image CRITICAL/HIGH scanner hits

- **severity:** MEDIUM (scanner residual; not confirmed remotely exploitable)
- **status:** **ACCEPTED RISK**
- **review trigger:** next compatible Supabase/Caddy stack upgrade, or 2026-12-19
- **evidence:** SCANNER Trivy 0.74.0 on running image IDs + LIVE isolation (Studio/pooler not
  public; Envoy 0/0 CRITICAL/HIGH)
- **affected surface:** container images, mostly internal
- **description:** hundreds of distro/library hits, including Studio Next.js and an old
  Supavisor Debian userland. Internet-facing Envoy is clean at CRITICAL/HIGH. Caddy has no
  CRITICAL. Fixes require a compatible Supabase/Caddy release, not a blind retag.
- **impact:** residual supply-chain / patch lag inside images. No confirmed Internet RCE on
  the public Caddy/Envoy path from this scan.
- **fix status:** triaged, not upgraded · **deploy:** n/a · **final verify:** Program 3 triage
  complete; refresh later with stack upgrade

### F-VPS-004 — some containers lack live json-file size limits

- **severity:** MEDIUM (disk exhaustion)
- **status:** **CLOSED** via Program 10 `F-OPS-002` (logrotate 50M×3 copytruncate; no Postgres/Caddy recreate)
- **evidence:** LIVE Program 10. json-file max-size still missing on db/caddy/storage/mail-templates; host logrotate bounds those files. Disk 31%.
- **description:** studio/meta/imgproxy already had live max-size. Remaining four bounded by `/etc/logrotate.d/vizium-docker` rather than container recreate.
- **fix status:** logrotate persist · **deploy:** Program 10 harden · **final verify:** PASS (accepted without DB recreate)

### ASVS 5.0 mapping

V12 Secure Communication · V13 Configuration · V16 Security Logging and Error Handling

---

## PROGRAM 4 — Supabase / PostgreSQL / RLS / Grants / Views / RPC / SECURITY DEFINER / Default Privileges

**Status:** **FINAL PASS / CLOSED**
**Evidence:** LIVE READ-ONLY + SQL SELFTEST + NEGATIVE ROLE + REST anon probe
**Close date:** 2026-09-18
**Functional commit:** `dab1e1f`
**Ledger close:** `4a39c07`
**Deploy run:** [35316199360](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35316199360) Succeeded
**PostgreSQL:** 17.6 (container `supabase/postgres:17.6.1.136`)
**Database:** `postgres` via `docker exec supabase-db` as `supabase_admin`

Live application tables in `public`: **29**. Views after fix: **0**. SECURITY DEFINER in
`public`/`storage`: **61**, all with `search_path` set. Dynamic SQL (`EXECUTE`/`format` over
user input) in those definers: **0**.

Inherited host geography: REVIEW REQUIRED — INHERITS HOST LOCATION. Not `APPROVED — RUSSIA`.

### Role attributes (expected Supabase system, not application bugs)

`supabase_admin` SUPERUSER + BYPASSRLS. `postgres` and `service_role` BYPASSRLS (not SUPERUSER).
`anon` / `authenticated`: no LOGIN, no BYPASSRLS, no CREATEROLE. `authenticator` LOGIN, member of
anon/authenticated/service_role (JWT switch role). Direct Internet DB login remains closed
(Program 2/3).

### Schema grants

`anon`/`authenticated` have USAGE on `public`, `auth`, `storage`, `extensions`, `graphql_public`,
`net`, `realtime` — **no CREATE**. `vault` USAGE denied to API roles. Default PUBLIC CREATE on
`public` is not present (`=U/` only).

`pg_net` (`net.http_*`) EXECUTE was PUBLIC; revoked from anon/authenticated. PostgREST
`PGRST_DB_SCHEMAS=public,graphql_public` so `net` was not HTTP-exposed; revoke is defense in depth.

### RLS coverage

Before fix: `debug_logs` and `chat_moderation_needles` had RLS **off**. After:
**every `public` table has RLS enabled.** FORCE RLS not applied: table owners are
`postgres`/`supabase_admin` with BYPASSRLS/SUPERUSER, so FORCE would not change the
service_role/admin path. ACCEPTED.

### Confirmed leaks (fixed live + migration)

| ID | Sev | Issue | Fix |
|---|---|---|---|
| F-DB-003 | CRITICAL | anon SELECT `projects` (USING true) including `client_email`/`address`; unused view `admin_users_legal_status` (postgres owner, BYPASSRLS) returned legal_log+profile PII to anon (25 rows) | dropped policy + dropped view; revoked anon table SELECT |
| F-DB-004 | HIGH | `debug_logs` RLS off + GRANT ALL to anon (91 rows); anon TRUNCATE succeeded in SQL | RLS on; REVOKE ALL from API roles |
| F-DB-005 | HIGH | authenticated SELECT all `profiles` (USING true) including email/phone/telegram | replaced with `can_select_profile()` DEFINER helper (self/admin/org/project counterpart) |
| F-DB-006 | MEDIUM | TRUNCATE/REFERENCES/TRIGGER/MAINTAIN granted to anon/authenticated (TRUNCATE/MAINTAIN bypass RLS; not mapped by PostgREST) | revoked; default privileges narrowed |
| F-DB-007 | MEDIUM | PUBLIC EXECUTE on privileged RPCs (`delete_user_securely`, `block_user`, …); internal auth still denied anon | REVOKE PUBLIC/anon; keep authenticated where the app calls them |

Anon REST after fix (anon JWT, counts only): `legal_documents` 200 (intentional);
`knowledge_helpful` 400 on `select=id` (table has no `id` column; SELECT remains
intentional for vote counts); `projects`/`profiles`/`debug_logs`/`consent_logs`/`files`
**401**; view **404**.

### Anon remaining privileges (intentional)

Tables: `legal_documents` SELECT; `knowledge_helpful` SELECT.
RPCs: `preview_invite`, `session_is_active`. `accept_invite` remains authenticated-only
(function already requires `auth.uid()`).

### Authenticated

Broad table GRANT SELECT/INSERT/UPDATE/DELETE **plus RLS** remains the PostgREST model.
Sequences for app UUID tables: none required. `legal_log_id_seq` / `otp_send_log_id_seq` /
`debug_logs_id_seq` revoked from API roles.

### Browser-callable RPCs (frontend/Edge mapped, not guessed)

authenticated: `create_organization`, `send_organization_invite`, `resend_organization_invite`,
`preview_invite`, `accept_invite`, `request_organization_deletion`, `cancel_organization_deletion`,
`finalize_organization_deletion`, `revoke_marketing_consent`, `block_user`, `delete_user_securely`,
`get_designer_chats_summary`, `mark_own_support_admin_messages_read`, `request_file_deletion`,
`reject_file_deletion`, `approve_file_deletion`, `can_approve_file_deletion`,
`staff_can_touch_project`, `terminate_own_account_with_notify_target`.
anon: `preview_invite`, `session_is_active`.
service_role only (no anon/auth EXECUTE): `claim_telegram_dispatch*`, `mark_telegram_dispatch*`,
`consume_telegram_link_token`, `otp_captcha_budget_ok`, `delete_user_internal`,
`capture_registration_notify_targets`, `invite_token_sha256`, `scan_chat_text`,
`terminate_own_account` (legacy; browser path is `terminate_own_account_with_notify_target`).

Internal authorization uses `profiles.role` / org helpers, **not** `user_metadata`.

### Legal / support / storage DB

`consent_logs` / `legal_documents` immutable triggers remain. Users cannot rewrite consent via
RLS (no UPDATE grant path for those tables to anon; authenticated SELECT own/admin only).
Guest support inserts are Edge/service_role; open `WITH CHECK true` insert policies dropped.
`storage.objects` RLS remains; object-flow matrix stays Program 8 (`F-STORAGE-001`).

### Default privileges

`postgres` / `supabase_admin` in `public`: future tables no longer auto-ALL to anon; functions no
longer auto-EXECUTE to PUBLIC. Existing table DML for authenticated unchanged except TRUNCATE.

### Migration / selftest

`supabase/migrations/20260920120000_program4_db_hardening.sql` (idempotent; live-applied
2026-09-18 before repo deploy, then re-run by Deploy UI).
`scripts/program4-db-hardening-selftest.sql`. Added to Deploy UI hardcoded list.

### Transfers / NOT RUN in this program

- Frontend IDOR / full role journey matrix → Program 5
- Edge HTTP authorization → Program 6
- Storage object/signed-URL matrix → Program 8 (`F-STORAGE-001`)
- Container log caps `F-VPS-004` / libc6 reboot → Program 10
- FORCE RLS: not applied (owners already BYPASSRLS/SUPERUSER) — ACCEPTED
- Duplicate permissive policies on some tables: LOW hygiene, not reopened

### F-DB-001 — live RLS and grant catalogue never verified

- **severity:** n/a — REQUIRED VERIFICATION · **launch blocker:** no (closed)
- **status:** **FINAL PASS / CLOSED**
- **evidence:** LIVE catalogue 2026-09-18 + selftest
- **fix status:** verified · **final verify:** this Program 4 pass

### F-DB-002 — `SECURITY DEFINER` inventory never verified live

- **severity:** n/a — REQUIRED VERIFICATION
- **status:** **FINAL PASS / CLOSED**
- **evidence:** 61 definers, 0 missing search_path, 0 attacker-controlled dynamic SQL
- **fix status:** verified · **final verify:** this Program 4 pass

### F-DB-003 — anon could read private project and legal-status rows

- **severity:** CRITICAL
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** SET ROLE anon counted 6 `projects` and 25 view rows before fix; REST after fix
  projects 401, view 404
- **fix status:** live + migration · **final verify:** REST + selftest

### F-DB-004 — `debug_logs` reachable without RLS

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** RLS off, 91 rows visible to anon, TRUNCATE succeeded in SQL (rolled back)
- **fix status:** RLS + REVOKE · **final verify:** REST 401 + selftest

### F-DB-005 — any authenticated user could SELECT every profile

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** synthetic UUID saw 8 profiles; after `can_select_profile` sees 0
- **fix status:** policy + DEFINER helper · **final verify:** selftest

### F-DB-006 — TRUNCATE/TRIGGER/REFERENCES on API roles

- **severity:** MEDIUM
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **description:** not HTTP-mapped by PostgREST; still revoked including PostgreSQL 17
  `MAINTAIN`. Default privileges narrowed.
- **fix status:** live + migration

### F-DB-007 — PUBLIC EXECUTE on privileged functions

- **severity:** MEDIUM
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **description:** internal `is_platform_admin` checks already denied anon (`forbidden` /
  admin-only exception). PUBLIC/anon EXECUTE revoked anyway.
- **fix status:** live + migration

### ASVS 5.0 mapping

V2 Validation and Business Logic · V8 Authorization · V13 Configuration · V14 Data Protection

---

## PROGRAM 5 — Authorization / IDOR / Multi-Tenant Role Isolation

**Status:** **FINAL PASS / CLOSED**
**Evidence:** SOURCE REVIEW + SQL SELFTEST + LIVE ROLLBACK MATRIX
**Close date:** 2026-09-18
**Functional commit:** `aaeef5f`
**Ledger close:** `3e68548`
**Deploy run:** [35323691197](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35323691197) Succeeded (`0b99a4a`)
**PostgreSQL matrix:** synthetic users/orgs/projects in one transaction, `SET LOCAL ROLE`
authenticated + JWT `sub`, then `ROLLBACK`. No production accounts, no OTP, no PII.

Platform roles (`profiles.role`): **CLIENT**, **DESIGNER**, **ADMIN**.
Organization roles (`profiles.org_role`): **ORG_DIRECTOR**, **LEAD_DESIGNER**, **EMPLOYEE**,
**CLIENT** (org-level; unused in this matrix as a tenant member). Axes are independent.

HashRouter UX: `App.tsx` picks Admin/Designer/Client dashboard from DB `profiles.role`.
`/project/:id` is client-side; `fetchProjectDetails` adds a JS check, **not** enforcement.
Server enforcement is RLS + RPC + triggers.

### Role matrix (DB-enforced)

| Action | ANON | CLIENT | DESIGNER (solo) | EMPLOYEE | LEAD_DESIGNER | ORG_DIRECTOR | ADMIN |
|---|---|---|---|---|---|---|---|
| View own/related project | DENY | ALLOW | ALLOW | ALLOW (org) | ALLOW (org) | ALLOW (org) | ALLOW |
| View unrelated project | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| View counterpart profile | DENY | ALLOW | ALLOW | ALLOW (org) | ALLOW (org) | ALLOW (org) | ALLOW |
| View unrelated profile | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Create organization | DENY | DENY | ALLOW | n/a (already in org) | n/a | n/a | ALLOW |
| Invite employee (own org) | DENY | DENY | DENY | DENY | ALLOW | ALLOW | ALLOW |
| Invite ORG_DIRECTOR | DENY | DENY | DENY | DENY | DENY | ALLOW | ALLOW |
| Invite into foreign org | DENY | DENY | DENY | DENY | DENY | DENY | n/a |
| Change own platform role | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Change own org_role | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Update foreign org | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Request studio deletion | DENY | DENY | DENY | DENY | DENY | ALLOW (own) | n/a |
| `block_user` / `delete_user_securely` | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Foreign file/chat/questionnaire | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Tab file without permission | DENY | COND | COND | DENY | ALLOW | ALLOW | ALLOW |
| Forge support `sender_type=admin` | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |
| Attach project to foreign org | DENY | DENY | DENY | DENY | DENY | DENY | ALLOW |

COND = client/designer only for related project tabs (`can_view_project_tab`).

Authorization-sensitive surfaces exercised: projects, profiles, organizations, invites, files,
file_comments, messages, project_questionnaires, support_messages, deletion_requests, plus RPCs
`create_organization`, `send_organization_invite`, `block_user`, `delete_user_securely`,
`request_organization_deletion`, `finalize_organization_deletion`,
`terminate_own_account_with_notify_target`, `request_file_deletion`, `accept_invite`.

### Confirmed issues (fixed)

| ID | Sev | Issue | Fix |
|---|---|---|---|
| F-AUTH-001 | HIGH | authenticated user could INSERT `support_messages` with `sender_type=admin` on own `user_id` | trigger `protect_support_sender_identity` |
| F-AUTH-002 | HIGH | project designer could set `organization_id` to a foreign org; that org’s members then saw the project | `protect_project_parties` rejects foreign org attach/create |

Frontend: `updateUserProfile` no longer sends `role` (UX mass-assignment). Triggers remain source of truth.

### Transfers

- Edge HTTP auth/input (`invite-client`, `guest-support`, `approve-file-deletion`, notify Edges) → Program 6 (`F-EDGE-001`)
- Storage object download/signed URL → Program 8 (`F-STORAGE-001`)
- Full browser click-path journeys remain optional; DB primitives + RPC journeys closed here

### F-AUTH-000 — IDOR / role matrix never executed

- **severity:** n/a — REQUIRED VERIFICATION · **launch blocker:** no (closed)
- **status:** **FINAL PASS / CLOSED**
- **evidence:** `scripts/program5-authorization-selftest.sql` live `NOTICE: P5 authorization selftest OK`
- **fix status:** verified · **final verify:** this Program 5 pass

### F-AUTH-001 — support staff impersonation via `sender_type`

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** SET ROLE authenticated INSERT `sender_type=admin` succeeded before trigger; denied after
- **fix status:** live + migration `20260920140000`

### F-AUTH-002 — attach project to a foreign organization

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** solo designer UPDATE `organization_id` made org members able to SELECT the project
- **fix status:** live + same migration

### ASVS 5.0 mapping

V8 Authorization · V2 Validation and Business Logic

---

## PROGRAM 6 — Edge Functions / API Security / Input Validation

**Status:** **FINAL PASS / CLOSED** · **Evidence:** SOURCE REVIEW + LIVE NEGATIVE PROBES + LIVE VOLUME

Source functions with `index.ts`: **32**. Deploy UI hardcoded sync list: **32** (identical names).
Live volume `/root/supabase/docker/volumes/functions`: those 32 plus runtime `main`, `_shared`,
and `deno.jsonc`. Runtime `main` was not deleted. Empty leftover `storage-signer/` directory in
the working tree had no entrypoint and was removed locally; live dest has **no**
`storage-signer` or `send-support-email` directories. Unknown-name POSTs still return worker
bootstrap 500 (`F-EXT-007` remains CLOSED). `backup-to-gdrive` remains present and early-403
(`F-OPS-003` separate).

Classification (no UNKNOWN):

| Class | Functions |
|---|---|
| PUBLIC BY DESIGN | `otp-captcha` |
| GUEST LIMITED | `guest-support` |
| WEBHOOK | `telegram-webhook` |
| SERVICE_ROLE / INTERNAL | `telegram-bot` (inbound disabled; `SEND_NOTIFICATION` 404), `backup-to-gdrive` (disabled 403) |
| PRIVILEGED USER | `consent-certificate`, `approve-file-deletion`, `notify-deletion-request-resolved` |
| AUTHENTICATED | remaining `notify-*`, `invite-client`, `generate-legal-docs`, `file-hash-tip`, `telegram-link`, `terminate-own-account` |

Auth model: Kong does not `verify_jwt` on these workers. Callers present the public anon JWT as
`apikey`/`Authorization`. Privileged functions then call `auth.getUser(token)` (cryptographic
Auth server verification). `telegram-webhook` inbound uses `TELEGRAM_WEBHOOK_SECRET`;
`SEND_NOTIFICATION` requires the service_role Bearer compared with a digest. Browser users
cannot choose service_role identity. No function trusts unsigned JWT decode.

Service_role clients exist in almost every function for privileged DB/Storage/Auth work.
Targets are derived from the verified user plus allow-listed IDs loaded from DB, not from
caller-chosen acting user / org / role / recipient / table. Notification destinations come
from `claim_telegram_dispatch` + profile Telegram bindings, not from request `chatId`.

Method: intended POST + OPTIONS. Shared `rejectUnwantedRequest` enforces POST and
Content-Length caps on the functions that were missing it. Live GET → 405 (backup 403).
OPTIONS → 200. No GET mutation.

Live negative probes (`scripts/program6-edge-negative-probes.mjs`): **106 PASS / 0 FAIL**.
Missing-auth POST with valid-shaped dummy bodies → 401/403 (or intentional public/guest/disabled
codes). Synthetic JWT → 401/403 on sampled privileged functions. `telegram-bot` POST `{}` → 404
`unsupported` (was 200 `success` before the stub). `telegram-webhook` SEND_NOTIFICATION without
service_role → 401. `otp-captcha` ~70 KiB JSON → 413. No Telegram/email/account/file mutations.

### F-EDGE-001 — authenticated negative probes never run

- **severity:** n/a — REQUIRED VERIFICATION
- **status:** **CLOSED**
- **evidence:** LIVE — unauthenticated + synthetic-JWT matrix 2026-09-18; `program6-edge-negative-probes OK pass=106 fail=0`
- **description:** Privileged functions deny missing/malformed auth before side effects. Real
  foreign-entity JWT journeys remain Program 5 (already CLOSED) plus source review of Edge
  `getUser` + DB actor checks. No disposable production user was created.
- **fix status:** n/a · **final verify:** live unauth/synthetic matrix OK

### F-EDGE-002 — `telegram-bot` unauthenticated inbound clone

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED**
- **evidence:** before: POST `{}` → 200 `success`; GET → 500 `Unexpected end of JSON input`.
  After stub: POST `{}` / SEND_NOTIFICATION → 404 `unsupported`; GET → 405.
- **description:** Deployed duplicate of `telegram-webhook` processed `update.message` with
  service_role and no webhook secret, including `consume_telegram_link_token`. Live Telegram
  inbound remains `telegram-webhook` only (`scripts/vps-register-telegram-webhook.py`).
  Generic unauth `SEND_NOTIFICATION` stays 404 (Waves CLOSED; not reopened).
- **fix status:** stub `telegram-bot/index.ts` · **final verify:** live 404

### F-EDGE-003 — `invite-client` missing method/auth order and raw errors

- **severity:** HIGH
- **status:** **FIXED / LIVE VERIFIED**
- **evidence:** before: unauth POST `{}` → 400 `projectId and clientEmail are required`. After:
  401 `unauthorized`. SMTP errors no longer returned to the client.
- **description:** Body parsed and service_role client created before `getUser`. Catch returned
  `error.message` (including SMTP configuration text).
- **fix status:** POST-only, auth first, allow-list, opaque errors · **final verify:** live 401

### F-EDGE-004 — `generate-legal-docs` method/auth/error disclosure

- **severity:** MEDIUM
- **status:** **FIXED / LIVE VERIFIED**
- **evidence:** live unauth POST → 401. Legal fingerprint `--check` OK. Document wording/hashes
  unchanged.
- **fix status:** POST-only, verified `user.id` must match `userId`, opaque `consent_failed` ·
  **final verify:** live 401; `node scripts/legal-fingerprint.mjs --check` OK

### F-EDGE-005 — `otp-captcha` forwarded `body.data` to GoTrue

- **severity:** MEDIUM
- **status:** **FIXED**
- **evidence:** SOURCE + static selftest. Public CORS `*` retained.
- **description:** `payload.data = body.data` could set Auth user_metadata at OTP send.
  GoTrue error text is no longer reflected.
- **fix status:** email + `create_user` only; opaque send error · **final verify:** static +
  live unknown_action 400

### F-EDGE-006 — webhook 500 returned `err.message`

- **severity:** MEDIUM
- **status:** **FIXED / LIVE VERIFIED**
- **evidence:** source now `webhook_failed`; GET 405 not JSON parse 500.
- **fix status:** opaque 500; POST-only; no hardcoded admin chat fallback · **final verify:**
  live GET 405 / missing secret 401

### F-EDGE-007 — `file-hash-tip` provider echo and unsanitised TIP URL

- **severity:** MEDIUM
- **status:** **FIXED**
- **evidence:** source: HTTPS + non-private host allow-list; response is `{ status }` only.
- **fix status:** `isSafeTipUrl`; no provider body in HTTP response · **final verify:** live
  unauth 401

### F-EDGE-008 — `get_designer_chats_summary` SECURITY DEFINER without `search_path`

- **severity:** MEDIUM (Program 4 targeted reverify)
- **status:** **FIXED / LIVE VERIFIED**
- **evidence:** replay of `20260905140000_admin_moderator_stealth.sql` recreated the function
  without `search_path` and failed `program4-db-hardening-selftest`. After ALTER + catch-all:
  P4 selftest NOTICE OK; P5 selftest NOTICE OK; missing-search_path count 0.
- **fix status:** `SET search_path = public` on that function; P4 catch-all ALTER for remaining
  public/storage definers · **final verify:** isolated SQL selftests OK

CORS: private functions allow-list + `Vary: Origin` (localhost entries remain INFO / not auth).
`otp-captcha` keeps `*`. Logging: no Authorization/JWT/OTP/service key logs in the patched
paths; guest-support logs error message only. SSRF: no request-controlled fetch URL except
env `FILE_TIP_URL` (now allow-listed) and env `TELEGRAM_API_BASE` (ops, not request). Redirects:
none. Mass assignment: no `insert(body)`/`update(body)` in current functions.

Program 7 transfers: guest-support `start` session creation rate; OTP send budget already
exists; notify-* flood; Edge concurrency/DoS; untracked `deploy/nginx-auth-ratelimit.conf`.
Program 8 transfers: guest `getPublicUrl` / signed upload tokens; file-hash client-supplied
hash vs object bytes; Storage path isolation.

Selftests: `scripts/program6-edge-inventory.mjs`, `scripts/program6-edge-static-selftest.mjs`
(in Deploy UI build), `scripts/program6-edge-negative-probes.mjs`.

Side effects from Program 6 probes: accounts created 0; business DB mutations 0; files 0;
Telegram sends 0; emails 0; support messages 0.

Active Program 6 CRITICAL = **0**. Active Program 6 HIGH = **0**. Remaining MEDIUM: none
open; rate/DoS owned by Program 7; object access owned by Program 8.

Program 6 **FINAL PASS / CLOSED**. `LAUNCH STATUS` remains **NO-GO**.

### ASVS 5.0 mapping

V1 Encoding and Sanitization · V2 Validation and Business Logic · V4 API and Web Service ·
V16 Security Logging and Error Handling

---

## PROGRAM 7 — Auth / Sessions / Rate Limiting / Abuse / DoS

**Status:** FINAL PASS / CLOSED · **Evidence:** SOURCE REVIEW, LIVE READ-ONLY, SQL SELFTEST, NEGATIVE PROBE

Live GoTrue (2026-09-18): JWT 900s, refresh rotation on, reuse interval 10s, OTP exp 300s,
SMTP max frequency 60s, `RATE_LIMIT_EMAIL_SENT=15/1h`, `RATE_LIMIT_OTP=5`, `RATE_LIMIT_VERIFY=8`,
`RATE_LIMIT_HEADER=X-Forwarded-For`. Phone enabled with `SMS_AUTOCONFIRM=true` (no SMS provider
send). Signup enabled for invite passwords. `PGRST_DB_MAX_ROWS=1000`. Authenticator
`statement_timeout=15s`. Caddy 2.11.4 has `request_body` and **no** rate-limit module. Envoy
`use_remote_address=true`, `per_connection_buffer_limit_bytes=32768`. No Nginx container.
Public DNS has no AAAA; host listens on `[::]:443`. Session: `sessionStorage` + PKCE, no auth
cookies. Logout is local (`signOut()`); residual access JWT until 15 min expiry is expected.
`session_is_active()` / `blocked_at` refresh authorization without waiting for JWT expiry.
Multi-device sessions are allowed. CSRF: no ambient auth cookies.

Trusted IP: Caddy strips incoming `X-Forwarded-For` and sets the TCP client; Edge walks XFF from
the right skipping private hops. Spoofed leftmost XFF does not select the budget key.

### Rate-limit matrix (live)

| Action | Dimension | Window | Limit | Fail mode | 429 |
|---|---|---|---|---|---|
| OTP challenge | IP hash | 1h | 20 | closed | yes |
| OTP send | IP hash | 1h | 8 | closed | yes |
| OTP send | email hash | 1h | 5 | closed | yes |
| OTP send | global | 1h | 80 | closed | yes |
| GoTrue email | address | 1h | 15 | GoTrue | yes |
| GoTrue OTP / verify | IP header | GoTrue | 5 / 8 | GoTrue | yes |
| Guest start | IP hash | 1h | 8 | closed | yes |
| Guest send | IP hash | 1h | 20 | closed | yes |
| Guest upload sign | IP hash | 1h | 10 | closed | yes |
| Chat insert | sender | 1 min | 40 | trigger | SQL error |
| Support insert | user/guest | 1 min | 20 | trigger | SQL error |
| Invite email | verified user | 1h | 10 | closed | yes |
| Notify Edge | verified user | 10 min | 60 | open on RPC error | yes |
| Telegram dispatch | event+entity+recipient | n/a | 1 in-flight | claim | n/a |
| REST lists | PostgREST | n/a | 1000 rows | gateway | n/a |
| Auth JSON | Caddy | n/a | 32KB | 413 | n/a |
| Functions JSON | Caddy | n/a | 256KB | 413 | n/a |
| REST JSON | Caddy | n/a | 1MB | 413 | n/a |

Public `/auth/v1/otp` and `/auth/v1/recover` from the internet return **401 Basic** (Envoy
filter) and additionally have explicit deny routes. `otp-captcha` calls in-network
`http://auth:9999/otp`. CAPTCHA is single-use, IP-bound, atomic.

### F-ABUSE-001 — incomplete rate limiting

- **severity:** HIGH candidate → **closed after live matrix**; remaining flood frequency/alerting
  is Program 10
- **status:** FIXED / LIVE VERIFIED / CLOSED
- **evidence:** SOURCE REVIEW, SQL SELFTEST, NEGATIVE PROBE, LIVE READ-ONLY
- **fix status:** atomic `consume_abuse_budget` + Edge wiring + Envoy deny + Caddy body/XFF ·
  **deploy:** live apply 2026-09-18 · **final verify:** P7 probes 7 PASS / 0 FAIL

### F-ABUSE-002 — untracked nginx rate-limit draft

- **severity:** MEDIUM → **ACCEPTED RISK**
- **status:** ACCEPTED RISK
- **evidence:** LIVE READ-ONLY — no Nginx container; stack is Caddy → Envoy → Supabase
- **description:** `deploy/nginx-auth-ratelimit.conf` remains untracked and unused. Program 7
  implemented limits in Caddy/Envoy/application, not Nginx.
- **impact:** none on production. Draft must stay unstaged.
- **fix status:** not the implementation path · **deploy:** n/a · **final verify:** no Nginx

### F-AUTH-001 — invite-flow password policy is length-only

- **severity:** LOW
- **status:** ACCEPTED RISK
- **evidence:** SOURCE REVIEW, LIVE READ-ONLY
- **description:** employee invite still requires `password.length >= 8`. Primary login is email
  OTP with server CAPTCHA + budgets. GoTrue has no extra password-strength env beyond defaults.
- **impact:** weak employee passwords remain possible; not an OTP/auth-bypass path.
- **fix status:** accepted · review with a later password-policy pass if invite login grows

### F-AUTH-002 — unused password helpers retained

- **severity:** LOW
- **status:** FIXED / LIVE VERIFIED / CLOSED
- **evidence:** SOURCE REVIEW
- **description:** unused `signUp` / `signIn` wrappers removed from `services/authService.ts`.
  Invite still calls `supabase.auth.signUp` / `signInWithPassword` directly.
- **fix status:** removed · **deploy:** `0c72df5` · **final verify:** typecheck/build; bundle hash
  unchanged

### Transfers

- Program 10: OTP/guest/notify 429 dashboards, long-term `abuse_rate_buckets` retention, capacity
  alerts, webhook retry storms.
- Program 12: hashed IP/email keys in `abuse_rate_buckets` and `otp_captcha_challenges.ip_hash`
  (no raw IP in the new table; historical `otp_captcha_challenges.ip` inet may still hold old
  rows). Do not change legal wording in this program.
- Program 8: Storage object access / signed URL / guest upload bytes.

Side effects of Program 7 probes: accounts created 0, OTP emails 0, Telegram 0, support records 0,
guest sessions 0, business DB mutations 0 (SQL selftest rolled back).

Program 7 **FINAL PASS / CLOSED**. `LAUNCH STATUS` remains **NO-GO**.

### ASVS 5.0 mapping

V6 Authentication · V7 Session Management · V9 Self-contained Tokens ·
V2 Validation and Business Logic

---

## PROGRAM 8 — Storage / Uploads / Signed URLs / Media Security

**Status:** FINAL PASS / CLOSED · **Evidence:** LIVE READ + SQL SELFTEST + HTTP PROBES + SOURCE REVIEW

Live stack (2026-09-18): `supabase/storage-api:v1.60.4` (FILE_SIZE_LIMIT 80MiB, filesystem backend);
`darthsim/imgproxy:v3.30.1` bound `:5001` on the Docker network only (no published ports);
Storage API `https://api.vizium-space.ru/storage/v1/*` via Caddy → Envoy. No `storage-signer`
function. No `send-support-email`. `backup-to-gdrive` was PRESENT/disabled at that time; removed in Program 10 (`F-OPS-003` CLOSED).
Yandex Object Storage was not recreated; residue is private bucket `legacy-yandex-archive` (16
objects, admin-only). Storage geography at that time: INHERITS VPS GEOGRAPHY / REVIEW REQUIRED;
later owner-confirmed MSK-1 (2026-09-22), now **APPROVED — RUSSIA**.

### Bucket inventory (7/7 classified, 0 UNKNOWN)

| Bucket | public | size cap | classification |
|---|---|---|---|
| `avatars` | **false** | 5MiB + JPEG/PNG/WebP | PRIVATE. Owner/admin 120s signed URL. **CLOSED / LIVE VERIFIED** 2026-09-25 |
| `project-files` | false | 80MiB | PRIVATE USER/PROJECT |
| `chat-attachments` | false | 80MiB | PRIVATE USER/PROJECT (guest prefix via Edge signer) |
| `consent-logs` | false | 10MiB | PRIVATE / INTERNAL legal certificates |
| `deletion-archive` | false | 100MiB | INTERNAL admin archive |
| `legacy-yandex-archive` | false | 100MiB | DEPRECATED/EMPTY-of-frontend; admin-only |
| `projects` | **false** (was true) | 1MiB unused | DEPRECATED leftover |

### F-STORAGE-001 — live bucket and policy state never verified

- **severity:** was REQUIRED VERIFICATION; live finding was **CRITICAL** (anonymous PDF) · **launch blocker:** no (closed)
- **status:** CLOSED
- **evidence:** LIVE 2026-09-18. Before fix: `projects` public=true, one UUID-prefixed
  `application/pdf` (~409KiB, 2026-08-31) returned **HTTP 200** on
  `/storage/v1/object/public/projects/...` with no app metadata pointer (`files`/`cover_url`/
  `messages` refs = 0). After `20260921160000_program8_storage_hardening.sql`: same object
  **HTTP 400**; all other private buckets remain 400 for anon public GET; anon bucket list `[]`;
  anon object list empty/denied; anon upload denied. SQL matrix
  `scripts/program8-storage-selftest.sql` **OK** (ROLLBACK). HTTP
  `scripts/program8-storage-probes.mjs` 13/0. Synthetic
  `a8110000-…0008/audit-program8/…` created=1 deleted=1 remaining=0.
- **affected surface:** leftover public `projects` bucket; `admins_manage_storage` (was
  `can_write_vizium_storage(name)` with no bucket restriction, so a project designer could write
  a `{client}/projects/{id}/…` key into **any** bucket); `users_own_storage_prefix` (own UUID
  prefix without project check); `org_approvers_storage_project_files` (FOR ALL + unqualified
  `name` bound to `projects.name`); guest `getPublicUrl` on private `chat-attachments`;
  `files.storage_path` retarget; guest 70MiB sign-upload; avatars 80MiB.
- **description:** live inventory contradicted the “private project-files only” assumption. The
  leftover public `projects` bucket was anonymously downloadable. Write policies were tightened
  to session + project relation + admin-only cross-bucket manage; guest signer now returns a
  bucket-qualified path (not a public URL) and 10MiB; deletion Edge binds object key to the
  trusted `files`/`projects` row; `files.storage_path` is immutable for non-service_role.
- **impact:** pre-fix, anyone on the Internet could download that leftover PDF. Post-fix, anon
  and unrelated authenticated actors cannot read/sign/overwrite/delete foreign private objects
  in the SQL and HTTP matrix.
- **fix status:** applied · **deploy:** SQL+Edge from `c73b89b`/`a0abaa3` · **final verify:** PASS

### Policy model (live)

- `storage.objects` RLS on; `storage.buckets` RLS on; 0 bucket policies (default deny; anon
  SELECT count=0).
- No `USING true` / `WITH CHECK true` on `storage.objects`.
- `anon_guest_chat_*` policy count = 0.
- SELECT: `auth_read_vizium_objects` (`can_read_vizium_storage` + session) on
  `project-files` / `chat-attachments` / `avatars`; consent own/admin SELECT.
- WRITE: `users_own_storage_prefix` via `can_write_own_storage_prefix` (session, first segment =
  `auth.uid()`, `legal/` denied, `projects`/`chat` must be client or designer of that project);
  `designers_write_client_project_folder` on `project-files` only;
  `admins_manage_storage` = `is_platform_admin() AND session_is_active()`;
  `org_approvers_storage_project_files` **DELETE** only, qualified `storage.objects.name`;
  `admins_deletion_archive` admin-only.
- Path format `{owner}/projects|{chat}|legal|{avatar-file}` is **not** authorization by itself.

### Signed URLs

- Browser: `createSignedUrl` after Storage RLS SELECT; TTL **3600s** (refresh buffer 5 min)
  for project and chat objects;
  `download=` attachment for non-preview types (`uploadMime.shouldForceAttachment`).
- Avatars: owner or platform admin only; TTL **120s**; memory cache only; not stored on the profile.
- Guest download: Edge `createSignedUrl` 900s, prefix `guests/{guestId}/support/` only.
- Consent certificate: Edge 300s, `consent-logs` path from DB row.
- No arbitrary bucket/path service-role signer exposed to the browser.
- Reuse until expiry is normal; 1h for project previews is **ACCEPTED RISK** for this product.

### Upload constraints

- Direct authenticated upload through Storage API; WITH CHECK as above. Default upsert **false**.
- Guest: Edge `createSignedUploadUrl` to a **server-chosen** key under the session prefix;
  10MiB; extension + Content-Type deny-list; Storage trigger still blocks svg/html/js/exe.
- Avatars, live 2026-09-25: 5MiB and JPEG/PNG/WebP. The 2026-09-18 note also listed gif/heic/heif;
  the private bucket allow-list does not. Project/chat: 80MiB (product 70MiB UX).
- MIME trigger `storage.protect_object_kind` on all product buckets including
  `legacy-yandex-archive`. SVG/HTML/JS not uploadable. Browser XSS of SVG transferred to
  Program 9 only as defense-in-depth (upload already denied).

### imgproxy / transforms

- Not reachable on host ports. Unsigned `/storage/v1/render/image/public/project-files/…`
  returns 400. `IMGPROXY_MAX_SRC_RESOLUTION=16.8`. Internal `IMGPROXY_LOCAL_FILESYSTEM_ROOT=/`
  is a **Program 10** container-isolation note, not an Internet finding.

### file-hash-tip

- Does not read or sign objects. Auth required; `uploader_id` must match; 404 vs 403 existence
  difference is LOW. No foreign-object hash.

### Deletion

- `approve-file-deletion` loads `files` + `projects` with service role after user JWT +
  `can_approve_file_deletion` + `staff_can_touch_project`, then deletes only keys whose
  `{owner}/projects/{projectId}/…` matches that row. `files.storage_path` cannot be retargeted
  by authenticated users.

### Orphans / cleanup

- `project-files` objects without a `files` row: **45** (legal/covers/questionnaire likely).
  `files` rows without objects: **0**. Transfer orphan hygiene and capacity monitoring to
  Program 10. No user contents enumerated.

### Side effects (this program)

- Synthetic objects created **1**, deleted **1**, remaining **0**.
- Production user files mutated **0**. Leftover public PDF: status/length check only; body
  discarded.
- Signed URLs minted during testing **1** (synthetic, 60s, then object deleted).
- Telegram **0**. Email **0**.

### Selftests

- `scripts/program8-storage-selftest.sql`
- `scripts/program8-storage-probes.mjs`
- `scripts/program8-static-selftest.mjs`
- Deploy UI list includes the migration + SQL selftest + static check + HTTP probes.

### Transfers

- Program 9: inline SVG/HTML preview XSS if upload policy is ever relaxed; content-disposition
  browser behaviour; CSP (`F-WEB-001`) — **received and CLOSED** in Program 9 (2026-09-18).
- Program 10: 45 orphan objects; Storage capacity; imgproxy internal FS root;
  `backup-to-gdrive` (`F-OPS-003`). Deploy UI Build failure transferred in Program 8 was
  **fixed and published** in Program 9 (`319de92`).

### ASVS 5.0 mapping

V5 File Handling · V8 Authorization · V14 Data Protection

---

## PROGRAM 9 — Frontend / XSS / Browser / CSP / Accessibility / Performance

**Status:** FINAL PASS / CLOSED
**Evidence:** SOURCE REVIEW + LOCAL BUILD + STATIC SELFTEST + LIVE HEADER PROBES + LIVE BROWSER
(login/a11y/responsive) + SUCCESSFUL Deploy UI PUBLISH
**Commit (live CSP persist):** `319de92`
**Published SHA:** `319de92`
**Published bundle:** `index-w94zdhGO.js`
**Deploy UI:** SUCCESS https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35364048903
(`PROGRAM9_HEADER_PROBES_OK`)
**Active CRITICAL:** 0 · **Active HIGH:** 0

Question answered: attacker-controlled data is rendered as React text (escaped) or through
`services/safeUrl.ts`. There is no markdown/HTML renderer. PDF preview is sandboxed without
`allow-same-origin`. Production CSP is now an enforcing policy with `default-src 'self'` (not
`frame-ancestors` only). Same-origin XSS would still read `sessionStorage` bearer tokens — that
blast radius is accepted as Program 7 architecture; CSP + sink inventory are the Program 9
mitigation. Do not reopen Program 7.

### Deploy UI Build failure (transferred from Program 8) — CLOSED

- **severity:** was MEDIUM (pre-launch deploy integrity)
- **status:** CLOSED
- **evidence:** LIVE 2026-09-18. Successful Build includes `npm ci` (~8s) + Vite (~10s),
  `P9_BUILD_OK`, typecheck, audit `--audit-level=high`, legal fingerprint, Program 9 static
  selftest, then Publish + header probes.
- **root cause (not typecheck / not OOM / not weakened gates):**
  1. `scripts/vps-frontend-anon-key.py` used `docker inspect *ids` with `check=True`. An empty
     `docker ps -q` or a container that disappeared between `ps` and `inspect` failed the whole
     Build in ~7–14s, before `npm ci`, with no step labels in retained runner logs.
  2. After Build started succeeding, latent SQL static gates failed: guest Telegram window used
     the first `claimAndSendTelegram` (the import) so `contactInfo` in SEND_KEYS looked like a
     payload leak; telegram-bot SEND_NOTIFICATION check was a stale regex against
     `(update as { type?: unknown }).type === "SEND_NOTIFICATION"` (function returns 404).
  3. After publish, live CSP stayed `frame-ancestors 'none'` because (a) Caddyfile double-quoted
     CSP with `;` was parsed as a truncated header and (b) `vps-apply-kong-security.py` copied
     that short CSP onto `@html`/`@hashed` Cache-Control handlers, which overrode the site CSP.
- **fix:** per-container inspect + Kong `ANON_KEY` fallback; `P9_STEP_*` echoes; always-chown;
  `rm -f legal-registry.sql`; guest static window starts at `await claimAndSendTelegram`;
  telegram-bot check is string presence + 404; cache-only handlers strip non-Cache-Control keys;
  SPA CSP is a Caddyfile backtick raw string; header probes after Publish.
- **gates preserved:** `npm run typecheck`, `npm run build`, `npm audit --audit-level=high`,
  `legal-fingerprint --check`. No unvalidated `dist` copy.

### Frontend architecture (package.json / package-lock, 2026-09-18)

| Piece | Version / fact |
|---|---|
| React / react-dom | 18.2.0 |
| react-router-dom | ^6.30.6 (`HashRouter`) |
| Vite | ^6.3.5 (local / CI 6.4.3) |
| Tailwind | ^4.2.1 via `@tailwindcss/vite` |
| TypeScript | ~5.8.2 |
| Entry | `index.html` → `/index.tsx` → `App.tsx` |
| Routes | legal pages + invite + `*` → `AppContent`; dashboards lazy-loaded |
| Fonts | self-hosted `/fonts/dm-sans-variable.ttf` |
| PDF | `pdfjs-dist` 4.10.38 dynamic import from `PdfThumbnail` |
| Service worker / PWA | none |
| Markdown / WYSIWYG | none |
| Analytics runtime | none (cookie-consent analytics checkbox is a stub) |
| Browser storage | Supabase session in `sessionStorage`; guest support secret in `localStorage` (`F-WEB-002`) |

### F-WEB-001 — Content-Security-Policy is effectively absent

- **severity:** was MEDIUM
- **status:** CLOSED
- **evidence:** LIVE 2026-09-18 HTTPS GET `https://vizium-space.ru/` → 200.
  Header CSP (enforcing, not report-only):
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://api.vizium-space.ru; font-src 'self'; connect-src 'self' https://api.vizium-space.ru wss://api.vizium-space.ru; media-src 'self' blob: https://api.vizium-space.ru; worker-src 'self' blob:; frame-src 'self' blob: https://api.vizium-space.ru; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests`.
  Matching `<meta http-equiv="Content-Security-Policy">` in HTML. `scripts/program9-header-probes.mjs`
  **PROGRAM9_HEADER_PROBES_OK** on Deploy UI run 35364048903. Login page loads; no mixed content.
- **affected surface:** HTML responses on `vizium-space.ru`
- **justification:** `unsafe-inline` styles are required for React `style={{}}` plus static
  scrollbar `<style>` tags and Tailwind. `unsafe-eval` is not used. API host remains
  `frame-ancestors 'none'` only (JSON, not SPA). `microphone=(self)` kept because Chat
  `getUserMedia` records voice notes. No foreign CSP report URI. No `*` connect/img.
- **fix status:** source + live · **deploy:** SUCCESS `319de92` · **final verify:** PASS

### F-WEB-002 — guest support secret stored in `localStorage`

- **severity:** LOW
- **status:** ACCEPTED RISK
- **evidence:** SOURCE REVIEW
- **affected surface:** `services/guestSupport.ts`
- **description:** anonymous support session secret remains in `localStorage` for the 30-day
  guest-thread product. It is not an auth bearer token. Same-origin XSS could still read it;
  Program 9 CSP + sink hardening exist specifically to keep that blast radius closed.
- **reason:** moving to `sessionStorage` would break returning guests within the documented
  30-day window. Review date: post-launch Program 10/12 if guest threat model changes.
- **decision owner:** product (guest support) · **fix status:** none required

### F-WEB-003 — pinch zoom disabled

- **severity:** was MEDIUM (accessibility) · **class:** accessibility
- **status:** CLOSED
- **evidence:** LIVE HTML viewport is `width=device-width, initial-scale=1.0, viewport-fit=cover`
  (no `maximum-scale` / `user-scalable=no`). Header probe `html_zoom_ok`.
- **fix status:** source + live · **deploy:** SUCCESS · **final verify:** PASS

### F-WEB-004 — incomplete alternative text coverage

- **severity:** LOW (accessibility) · **class:** accessibility
- **status:** MITIGATED / ACCEPTED REMAINDER
- **evidence:** SOURCE REVIEW + LIVE BROWSER login. `StorageImage` requires `alt`. Auth email
  field has accessible name «Электронная почта». Role chooser `aria-pressed`. Cookie dialog
  labelled. Remaining decorative images use empty `alt`. Not a full WCAG audit.
- **fix status:** source + live representative · **remainder:** broader page coverage → Program 12
  manual journeys if needed

### F-WEB-005 — large initial JavaScript bundle

- **severity:** LOW (performance) · **class:** performance
- **status:** MITIGATED / ACCEPTED REMAINDER
- **evidence:** LOCAL `npm run build` + LIVE hashed asset `assets/index-w94zdhGO.js`
- **before (ledger):** `index-CtEQbA8g.js` 1,755 kB (503 kB gzip) plus static pdf worker in graph
- **after (local):** `index-BxZ5HddD.js` 1,069.94 kB (317.19 kB gzip); pdf worker 1,375.84 kB and
  `pdf-C-olXVQ4.js` 334 kB are separate chunks; dashboards lazy
- **remainder:** Vite still warns >500 kB on the main authenticated-shell chunk (`dataService`,
  Auth, legal, supabase-js). Not a product-unusability issue. Long-term LCP → Program 10.

### F-WEB-006 — react-router moderate advisories (HashRouter / no SSR)

- **severity:** LOW / INFO
- **status:** ACCEPTED RISK
- **evidence:** `npm audit` (2 moderate GHSA: backslash open-redirect; SSR `deserializeErrors`).
  `--audit-level=high` PASS. App uses `HashRouter`, no SSR, no user-controlled `returnTo`.
- **reason:** forcing react-router 7 is out of Program 9 scope and is not required to close
  these moderate issues given the actual routing mode.
- **decision owner:** engineering · **review date:** next dependency program / Program 1 reopen
  only if routing architecture changes

### XSS / URL / preview (no HIGH/CRITICAL)

- `dangerouslySetInnerHTML`: four static scrollbar CSS blocks only. No user HTML.
- No `innerHTML` / `eval` / `new Function` / markdown renderer in active frontend.
- User-controlled names, chat, comments, questionnaire, file names: React text interpolation
  (escaped). Representative login/UI strings render as text. No synthetic production user rows
  created for XSS probes (no authenticated operator session autonomously available).
- Clickable URLs from data go through `services/safeUrl.ts` (`http`/`https`/`mailto`/`tel`/`blob`
  plus same-origin `#`/`/`). `window.open` uses `noopener,noreferrer`.
- No frontend open-redirect (`returnTo` / `next` / `callback` not accepted from query).
- PDF preview: sandboxed iframe (`allow-scripts`, no `allow-same-origin`) on blob/signed src.
- SVG upload remains blocked by Program 8. App SVG icons are bundled assets. Targeted P8
  reverify: missing public avatar **400**; missing public `project-files` **400**.
- Opaque/non-preview files remain download/content-disposition per Program 8; not reopened.
- No service worker. Production sourcemaps off (`sourcemap: false`). SPA fallback `.map` URLs
  return HTML 200, not a JS source map (`random_map_not_ok` only if a real map is served).
- `import.meta.env` only `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `DEV`,
  `VITE_ALLOW_PRODUCTION_BACKEND`. Live bundle contains no `service_role`.
- Error UI: `GlobalErrorBoundary` user-facing Russian fallback, `sanitizeLogValue`, no stack.
- Hash unknown routes stay inside the SPA; SEO/HTTP 404 → Program 12.
- Browser security headers live: HSTS `max-age=31536000; includeSubDomains` (no preload);
  `X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`;
  `Referrer-Policy: strict-origin-when-cross-origin`;
  `Permissions-Policy: camera=(), microphone=(self), geolocation=()`.
- HTML `Cache-Control: no-cache`; hashed JS `public, max-age=31536000, immutable`.
- Auth token XSS blast radius: sessionStorage bearer is JS-readable after XSS. Not a Program 7
  reopen. CSP + no HTML sinks are the control.
- Program 7 not re-run: no OTP/CAPTCHA/auth-flow source change in the published Program 9
  commits beyond URL/a11y wrappers.

### Accessibility / keyboard / responsive (representative)

- Method: live browser on `https://vizium-space.ru/` (login). Automated axe-core CLI was not
  added as a production dependency. Keyboard: Tab reaches email + Получить код; cookie dialog
  and support overlay have labelled buttons. Cookie consent does **not** dismiss on Escape
  (required choice). Support menu is a custom dropdown (not `Modal`); close control «Закрыть»
  works; Escape-to-close is LOW remainder (not a keyboard trap). `Modal` focus-traps and
  `closeOnEscape` (Reconsent must not Escape-dismiss — preserved). `:focus-visible` in
  `index.css`. 360px viewport: login card usable, header Инфо/Помощь reachable, no blocking
  horizontal overflow on the form. Contrast: login heading/body/button readable on white;
  brand-wide WCAG AA not claimed.

### Selftests

- `scripts/program9-web-static-selftest.mjs` (CI Build, in docker before/with npm ci path)
- `scripts/program9-header-probes.mjs` (post-publish) — live PASS on `319de92`

### Program 10 transfers

- Capture GitHub Actions docker Build stdout when a self-hosted job fails in <15s
- Long-term LCP/bundle monitoring (F-WEB-005 remainder)
- Client-side error monitoring decision (no Sentry / LogRocket / Hotjar / PostHog introduced)

### Program 12 transfers

- Soft-404 HTTP semantics / robots / sitemap / SEO
- Analytics provider decision (stub checkbox remains; no GA/GTM/Yandex Metrica loaded)
- Cookie / analytics consent copy
- User-initiated `https://yandex.ru/maps/` and `https://pd.rkn.gov.ru` geography disclosure
- Broader authenticated a11y / contrast journeys (login representative only in Program 9)

### STRICT_RU_INFRA browser-runtime hosts

| Host | How used | Classification |
|---|---|---|
| `vizium-space.ru` | SPA, fonts, static | REVIEW REQUIRED — INHERITS HOST LOCATION |
| `api.vizium-space.ru` | REST, Auth, Storage, Edge, Realtime `wss` | REVIEW REQUIRED — INHERITS HOST LOCATION |
| `t.me` | user-initiated Telegram links | REVIEW REQUIRED / existing `F-LAUNCH-010` |
| `pd.rkn.gov.ru` | user-initiated legal complaint link | REVIEW REQUIRED — user navigation |
| `yandex.ru` | user-initiated maps link from project address | REVIEW REQUIRED — user navigation |
| Google Analytics / GTM / Firebase / Sentry / LogRocket / Hotjar / PostHog | none | N/A — not present |

No new foreign runtime provider. Google Fonts not used.

### Side effects (Program 9)

- Production user rows modified: **0**
- Synthetic DB rows created/deleted: **0**
- Files uploaded: **0**
- Emails: **0**
- Telegram user notifications: **0** (Deploy UI may re-register the webhook as existing release
  behaviour; not a Program 9 product message)
- Browser automation used the public login page only; cookie «Только необходимые» was clicked in
  the operator browser (local cookie preference in that browser, not a server row)

### ASVS 5.0 mapping

V1 Encoding and Sanitization · V3 Web Frontend Security · V13 Configuration ·
V14 Data Protection

---


---

## PROGRAM 10 — Logging / Monitoring / Backups / Restore / Disaster Recovery

**Status:** FINAL PASS / CLOSED
**Evidence:** LIVE BASELINE + ISOLATED RESTORE + HEALTH + HARDEN + CONTROLLED REBOOT + POST-REBOOT
**Close date:** 2026-09-18
**Functional commits:** `bc2f307` … `7a11885`
**Published SPA hash:** `index-w94zdhGO.js` (unchanged)
**Deploy UI:** SUCCESS https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35402137913
**Restore:** SUCCESS https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35400095935
**Active CRITICAL:** 0 · **Active HIGH:** 0

Question answered: production has an encrypted nightly Postgres+Storage backup, Object Lock
COMPLIANCE 14 days on Timeweb S3, a proven isolated restore of a **current** dump (Program 7/8
objects present), bounded logs, local health + backup-failure flag, and a tracked DR runbook.
A VPS wipe still needs `/etc/vizium/backup.env` recovered from the operator’s secret store (not
Git). GitHub KEEP/REPLACE remains Program 12 (`F-OPS-004`).

### Live baseline (2026-09-18 / post-reboot 2026-09-18 22:30 UTC)

- Host `msk-1-vm-10cu`, kernel 6.8.0-139-generic. Before reboot: up 8d+, `reboot-required=YES`
  (`libc6`). After one controlled reboot: **uptime 4 minutes**, `reboot-required=NO`.
- Disk 31% of 77G, inodes 6%, RAM 7.8G (~6.1G available after reboot), **swap 0**. No OOMKilled
  containers. Docker 29.7.2 — **not** upgraded to 29.8.1 (engine restart deferred; no CVE
  forcing it in this program).
- Failed units after reboot: `vizium-iptables` (DOCKER-USER missing `Before=docker`) and
  first-boot `vizium-ops-health`. **Repaired live:** iptables unit **active**; 443 open, 2222 and
  5432 **timeout** from the operator workstation. Docker ExecStartPost remains the DOCKER-USER
  path.
- All 13 app containers healthy/`unless-stopped`, restart counts 0 except auth=2 during boot
  (recovered). Log max-size still missing on db/caddy/storage/mail-templates; bounded by
  `/etc/logrotate.d/vizium-docker` (50M × 3, copytruncate) plus journald
  `SystemMaxUse=500M` / `MaxRetentionSec=14day`.
- **2026-09-23 ops-health exec repair (point fix, not a Program 10 re-audit).** Live unit
  `vizium-ops-health.service` (`User=github-runner`) was `203/EXEC`: journal
  `Permission denied` for `/usr/local/sbin/vizium-ops-health.sh`, mode `0750`
  `root:root`, installed by `.github/scripts/program10-harden.sh` (`chmod 750`
  without `chown`). Timer stayed **active** (failures every 15 min, last
  `2026-09-22 23:23:07 UTC`). Script bytes matched the repo health script.
  Fix at `2026-09-22 23:28:10 UTC`: `chown root:github-runner` and `chmod 750`
  only; service user unchanged; runner can read/execute and cannot write.
  Next timer slot `23:38:07 UTC` ran the unit at `23:38:22 UTC` as
  `github-runner`: `Result=success`, `ExecMainStatus=0`, `PROGRAM10_HEALTH_OK`
  (frontend 200, CSP, auth 401 reachable, REST 401, edge 400, cert 71d, postgres
  healthy, disk 31%, inodes 6%, backup fresh). `backup_to_gdrive_http=500` is the
  removed function probe, not a mail/Telegram send. Installer updated so the next
  harden keeps that ownership. Programs 1–11 close results are otherwise unchanged.
  Program 12 remains **NO-GO**.
- `vizium-backup.timer` **enabled/active**, OnCalendar 00:00 UTC (03:00 Europe/Moscow). Last
  nightly success 2026-09-18 03:00; Program 10 also took `backup-2026-09-19-01-08`. Local dir
  `/var/backups/vizium` mode 750, ciphertexts mode **600**, 6 generations. `backup.env` 640
  root:github-runner. Keys named only (no values).
- S3: versioning **Enabled**, Object Lock **Enabled**, DefaultRetention **COMPLIANCE 14 days**.
  No replica bucket configured. Endpoint Timeweb `s3.twcstorage.ru` — **REVIEW REQUIRED —
  INHERITS PROVIDER GEOGRAPHY**.
- Log secret scan (tail 400, counts): jwt=0, authorization=0, otp=0, smtp_pass=0,
  `service_role` string=3 (identifier, not a key dump).
- Postgres: `log_statement=none`, `log_min_duration_statement=-1`, `log_checkpoints=on`. DB
  17 MB. `abuse_rate_buckets=2`.
- CSP live after reboot: `default-src 'self'` … bundle `index-w94zdhGO.js`.

### Isolated restore (mandatory)

- Decrypt of `backup-2026-09-19-01-08` (taken immediately before restore): SQL ~939 KiB
  plaintext, Storage ~95 MB, 417 archive entries / **160 files extracted**.
- Restored into disposable database `vizium_restore_p10` on `supabase-db` (not database
  `postgres`). `\connect` stripped. CONNECT revoked from anon/authenticated/authenticator.
  Dropped after verification. **psql_error_count=0**. Duration: DB 1s, Storage 1s.
- Restored security-state: public_tables=**30**, public_rls_on=**30**,
  `consume_abuse_budget=PRESENT`, `files_protect_storage_path=PRESENT`,
  `abuse_rate_buckets=PRESENT`, `consent_logs=PRESENT`.
- First attempt used a crashing `--network none` `supabase/postgres` clone (0 tables) — aborted,
  no production impact.

### F-OPS-001 — backup restore drill never performed

- **severity:** was MEDIUM (readiness)
- **status:** CLOSED
- **evidence:** LIVE isolated restore PASS (run 35400095935) + Object Lock COMPLIANCE 14d
- **fix status:** proven · **final verify:** PASS

### F-OPS-002 — logging and monitoring posture never inventoried

- **status:** CLOSED
- **evidence:** LIVE. Docker json-file 50m/3 on most services; db/caddy/storage/mail-templates
  bounded by logrotate; journald 500M/14d; backup OnFailure flag
  `/var/lib/vizium/backup-last-status`; `vizium-ops-health.timer` 15 min; Timeweb Zabbix agent
  `Server=92.53.116.12,92.53.116.111,92.53.116.119`, DenyKey set. No Sentry/GA.
- **remainder:** Zabbix item coverage and 429-rate dashboards stay Program 11/12. F-VPS-004
  live docker log-opt on db/caddy accepted with logrotate (no Postgres/Caddy recreate).

### F-OPS-003 — cross-border Google Drive backup function still deployed

- **status:** CLOSED / **REMOVED**
- **evidence:** directory deleted from Git; `deploy-ui.yml` no longer syncs it and `rm -rf
  /dest/backup-to-gdrive`; live volume ABSENT; HTTP POST returns **500** (worker missing), not
  403 disabled. No Google credentials used.
- **STRICT_RU_INFRA:** Google Drive backup **REMOVED**.

### F-OPS-004 — GitHub / GitHub Actions

- **status:** DOCUMENTED — **ops inventory**. Program 12 (2026-09-22): **not** a LEGAL / RKN launch blocker (no user PD flow).
- **operational blast radius (Program 10):** `github-runner` is in `docker` (full host root if a
  malicious `main` workflow runs). Workflows: `push main` + `workflow_dispatch` only;
  `persist-credentials: false`. No artefact upload of DB/Storage. Backup secrets live in
  `/etc/vizium/backup.env` on the VPS (GHA `db-backup.yml` reads that file). Runner reconnects
  after reboot.
- **fix status:** n/a for Program 10 close · GO owner: LEGAL / RKN gate (this row is not on it)

### Storage orphans (45 historical → 123 unmatched join)

Join `storage.objects` vs `files.storage_path` (name or `bucket/name`): **123** without a
`files` row. Classification (no paths, no bodies):

| class | n |
|---|---|
| EXPECTED_LEGAL | 40 |
| EXPECTED_LEGACY | 16 |
| EXPECTED_CHAT | 13 |
| EXPECTED_AVATAR | 9 |
| EXPECTED_COVER | 5 |
| EXPECTED_QUESTIONNAIRE | 3 |
| UNKNOWN_OR_ORPHAN | 37 |

**No deletions.** Legal/consent objects must not be swept. UNKNOWN 37 held (possible thumbs /
covers without `files` rows). Cleanup only with a later conservative age+relation dry-run.

### RPO / RTO (operational estimate, not a contractual SLA)

- **RPO:** nightly 03:00 Europe/Moscow plus on-demand (`systemctl start vizium-backup`). Same-day
  SQL after 03:00 is unprotected until the next run (replay Git migrations after restore).
- **RTO:** isolated DB+Storage restore ~2s on this host; full VPS rebuild not timed (hours:
  provision + secret recover + decrypt + restore + DNS).

### Program 11 / 12 transfers

- Program 11: Zabbix item/trigger coverage, 429/abuse graphs, certificate-expiry trigger.
- Program 12: GitHub KEEP/REPLACE/MIGRATE (`F-OPS-004`); Timeweb S3 geography evidence;
  log/backup privacy disclosures; orphan UNKNOWN 37 legal review if needed.

### Side effects (Program 10)

- Production user rows modified: **0**
- Production files deleted: **0** (gdrive **function source** removed from Edge volume only)
- Temporary restore DB `vizium_restore_p10` created and **dropped**
- Temporary Storage extract in `/tmp` **deleted**
- Extra production backup taken: `backup-2026-09-19-01-08` (encrypted SQL+Storage)
- Emails: **0** · Telegram user notifications: **0**
- User-visible downtime: **one controlled reboot**, ~4 minutes (containers “Up 4 minutes”)
- Docker engine not restarted for upgrade

### ASVS 5.0 mapping

V14 Data Protection · V16 Security Logging and Error Handling · V13 Configuration

---

---

## PROGRAM 11 — Automated Security Scanners / DAST / Safe Penetration Testing

**Status:** FINAL PASS / CLOSED
**Evidence:** SCANNER + LIVE READ-ONLY + NEGATIVE PROBE + SAFE ACTIVE DAST (bounded)
**Close date:** 2026-09-19
**Published SPA hash:** `index-w94zdhGO.js` (unchanged)
**Active CRITICAL:** 0 · **Active HIGH:** 0

Independent question answered: protections from Programs 1–10 held under an external
workstation re-scan. No confirmed regression. Brand tools ZAP / Nuclei / Nikto / Semgrep were
unavailable on this operator host (no JRE, not installed, no Python). Equivalent methods ran:
custom Node DAST, targeted static SAST, Gitleaks, TruffleHog, OSV, Trivy fs, npm audit, and
running-image Trivy on the VPS.

### Tools (pinned, official GitHub releases, checksums, no cloud login)

| Tool | Version | Provenance |
|---|---|---|
| Gitleaks | 8.30.1 windows_x64 | zip SHA-256 `d29144de…c4e` from release `checksums.txt` |
| TruffleHog | 3.97.5 | existing Program 1B binary; `--no-verification --no-update` |
| OSV-Scanner | 2.6.0 | SHA-256 `e0ed7644…54d6`; lockfile names/versions only |
| Trivy | 0.74.0 windows-64bit | zip SHA-256 `94c40e06…0842`; `--disable-telemetry` |
| npm audit | npm 11.6.2 / Node 24.13.0 | `registry.npmjs.org`; AUDIT TOOLING |
| Custom DAST | `scripts/program11-dast.mjs` | workstation → `186.246.9.139` / owned names only |
| Static equivalent | `scripts/program11-static-selftest.mjs` | Semgrep unavailable (no Python) |

No production secrets supplied to scanners. Rate: sequential HTTP, ~67 DAST requests + existing
Program 6/7/8/9 probes. Concurrency 1.

### F-SCAN-001 — no scanner baseline exists

- **status:** CLOSED
- **evidence:** this program. Repository + live DAST + image rescan captured.

### F-SCAN-002 — SPA fallback on SEO files (observe only)

- **severity:** LOW (SEO) · **launch blocker:** already `F-LAUNCH-001` / `F-LAUNCH-002`
- **status:** **FIXED / LIVE VERIFIED / CLOSED** (fix tracked as `F-LAUNCH-001` / `F-LAUNCH-002`)
- **evidence:** at Program 11 time, `/robots.txt` and `/sitemap.xml` returned SPA HTML, not a real file.
  Fix: real `public/robots.txt` and `public/sitemap.xml` (`851e37d`), Caddy rewrites only `/`
  (`0ab3676`). LIVE READ-ONLY 2026-09-19 and again 2026-09-23: `/robots.txt` → 200
  `text/plain; charset=utf-8`, 145 B, starts `User-agent: *`; `/sitemap.xml` → 200
  `text/xml; charset=utf-8`, 928 B, XML declaration; neither body is HTML. Unknown static paths
  return 404 (`F-LAUNCH-003`). This is SEO only; it does not affect the Program 12 legal
  blockers A–E. Not a
  secret/backup exposure (body is the public index, not `.env`).

### Scanner results (sanitized)

- **Gitleaks dir:** 9 JWT hits. All public anon class (`.env.local`, SQL `anon_key`, probe
  scripts, gitignored local dist/helpers). No new live credential.
- **Gitleaks git (320 commits):** 12 hits. JWT/anon history + **`F-SUPPLY-005`** Yandex
  `generic-api-key` on historical `.s3cfg` / `setup-cors.mjs` (contained, revoked). No new
  uncontained secret.
- **TruffleHog git:** 0 verified / 0 unverified (same detector miss on Yandex as Program 1).
- **TruffleHog fs:** 8 unverified, all `node_modules` FALSE POSITIVE (`URI`, `GitHubOauth2`).
- **npm audit:** critical 0, high 0, moderate 2, low 0 = `react-router` / `react-router-dom`
  `F-SUPPLY-001` (not upgraded; HashRouter, no SSR).
- **OSV:** same two GHSA only (`GHSA-wrjc-x8rr-h8h6`, `GHSA-337j-9hxr-rhxg`).
- **Trivy fs:** npm CRITICAL 0 HIGH 0 MEDIUM 2 (same). Secret hits = public anon JWT only.
- **Image Trivy:** run [35406273815](https://github.com/nikitakozlovskiy49-cmd/vizium-space/actions/runs/35406273815)
  SUCCESS. Running SHA-256 IDs (no pull-latest), Trivy 0.74.0 `--disable-telemetry`.
  Internet-facing: Envoy **0/0**, Caddy **0 CRITICAL / 40 HIGH**, PostgREST **0/0**.
  Internal: Auth 1/47, Storage 1/94, Edge 6/62, Postgres 0/45, Pooler 28/936 (localhost-only).
  Same class as `F-VPS-003` ACCEPTED RISK. No new browser-reachable CRITICAL/HIGH. Program 3
  not reopened.
- **Static:** 220 files; eval/Function 0; unexpected HTML sinks 0; style-only
  `dangerouslySetInnerHTML` allowlist unchanged from Program 9.
- **DAST:** pass=97 fail=0. Ports 22/80/443 open; 2222/5432/6543/8000/10050/2019/2375/2376 closed.
  TLS1.0/1.1 fail; TLS1.2/1.3 ok; certs >14 days. CSP starts `default-src 'self'`. No `.env` /
  `.git` / backup file exposure (SPA fallback distinguished by HTML fingerprint). TRACE/CONNECT
  not 200. CORS does not reflect `https://evil.example`. Anon REST private tables empty/denied.
  Storage private public-URLs denied. Direct GoTrue OTP denied. Webhook without secret denied.
  No auth cookies. Bundle has anon JWT only; no source maps.

### Confirmed Program 11 vulnerabilities

None. No Program 1–10 reopen.

### Side effects

Accounts 0 · OTP emails 0 · emails 0 · Telegram 0 · support rows 0 · business mutations 0 ·
production files 0 · synthetic uploads 0 · scan-induced degradation: none (HTTPS 200 after).

### ASVS 5.0 mapping

V12 Secure Communication · V16 Security Logging and Error Handling · V13 Configuration

---

### SCANNER POLICY

**READ-ONLY FIRST** — safe against the repository and build artefacts:

Gitleaks · TruffleHog · OSV · `npm audit` (with an explicit audit-capable registry) · Semgrep ·
`vibe-audit` · `web-audit` · Trivy in read-only mode · Lighthouse

**SAFE EXTERNAL** — ordinary client behaviour against systems we own:

TLS and security-header checks · ZAP passive / baseline scan · a curated, reviewed subset of
Nuclei templates

**STAGING OR EXPLICIT APPROVAL ONLY** — may mutate data, trigger sends, or cause outage:

ZAP active scan · broad Nuclei runs · SQLMap · aggressive fuzzing · autonomous pentest agents ·
Threatswarm

**Absolute rules**

1. Never run an unfamiliar third-party script with `sudo`, via `curl | bash`, or with access to
   production secrets, without reading its source first.
2. Never point active tooling at production while real users and real personal data are present.
3. Scanner output is a suspicion. Confirmation requires a second evidence type.
4. Never scan a domain or host we do not own.

---

## PROGRAM 12 — Launch Readiness / SEO / Analytics / Legal / Privacy / Manual Regression / Final GO-NO-GO

**Status:** FINDINGS (autonomous technical work done; owner/provider/legal gates remain) · **Evidence:** SOURCE REVIEW, LIVE READ-ONLY, official provider/legal sources 2026-09-19; owner VPS AZ + RKN status 2026-09-22

Program 12 is **not** FINAL PASS / CLOSED. Verdict: **NO-GO**. Launch gate: **LEGAL / RKN COMPLIANCE**. Article 22 is **CONFIRMED NOT FILED**. Telegram = **KEEP**. Filing pack: [`docs/ops/RKN_FILING_PACK.md`](ops/RKN_FILING_PACK.md) (Приказ 180 form shape; Art. 6 numbering corrected). On 2026-09-23 the owner’s pre-production facts were recorded there. A later same-day hash comparison, without storing the address, matched the developer/spouse account to slot 6. Slot 2 is the operator’s test-designer account. The other seven slots are synthetic on the owner’s confirmation, not from reading field values. `2026-02-02` is the earliest confirmed technical date of real data, not the legal start and not a form value. `2026-01-02` is not proposed for the form. Marriage is not treated as an exemption from 152-FZ. The legal start date is still for counsel. Legal document text was **not** modified.

### F-LAUNCH-001 — `robots.txt` absent

- **severity:** LOW (security) · **class:** launch / SEO · **launch blocker:** no (closed)
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** LIVE 2026-09-19 `GET https://vizium-space.ru/robots.txt` → `200` `text/plain; charset=utf-8` 145 B, `User-agent: *`, sitemap URL present. Not SPA HTML.
- **fix status:** `public/robots.txt` · **deploy:** `851e37d` · **final verify:** live

### F-LAUNCH-002 — `sitemap.xml` absent

- **severity:** LOW (security) · **class:** launch / SEO · **launch blocker:** no (closed)
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** LIVE 2026-09-19 `GET https://vizium-space.ru/sitemap.xml` → `200` `text/xml; charset=utf-8` 928 B, apex + public hash legal URLs only. No `/project/` paths.
- **fix status:** `public/sitemap.xml` · **deploy:** `851e37d` · **final verify:** live

### F-LAUNCH-003 — soft 404 on unknown routes

- **severity:** LOW · **class:** launch quality · **launch blocker:** no
- **status:** **PARTIAL / CLOSED** for HTTP static paths; remaining HashRouter in-app 404 is architecture
- **evidence:** LIVE 2026-09-19 `/prelaunch-nonexistent-vizium-program12` → **404** (not SPA). Caddy rewrites only `/` to `index.html`. Unknown **hash** routes still render `AppContent` (HTTP 200 at `/`) because HashRouter never requests a missing server path.
- **fix status:** `deploy/caddy-public.Caddyfile` `0ab3676` · **final verify:** live 404

### F-LAUNCH-004 — canonical URL missing

- **severity:** LOW · **class:** SEO · **launch blocker:** no (closed)
- **status:** **FIXED / LIVE VERIFIED / CLOSED**
- **evidence:** LIVE 2026-09-19 apex HTML contains `rel="canonical" href="https://vizium-space.ru/"`. HTTP apex 308 HTTPS. www HTTPS 308 apex.
- **fix status:** `index.html` · **deploy:** `851e37d`

### F-LAUNCH-005 — analytics NOT SELECTED

- **severity:** INFO · **class:** observability / product · **launch blocker:** no
- **status:** **CLOSED** as final launch decision = none
- **evidence:** SOURCE REVIEW + Program 9/11/12 live HTML: no GA/GTM/Firebase/Sentry/Hotjar/Google Fonts runtime. `StrictCookieConsent` analytics opt-in has no SDK behind it.
- **decision:** launch with analytics **DISABLED**. Yandex Metrica not selected. GA/GTM/Firebase remain prohibited.

### F-LAUNCH-006 — manual role journeys

- **severity:** n/a — REQUIRED VERIFICATION · **launch blocker:** YES
- **status:** **PARTIAL**
- **evidence:** Checklist prepared 2026-09-23: [`docs/ops/AUTHENTICATED_REGRESSION_CHECKLIST.md`](ops/AUTHENTICATED_REGRESSION_CHECKLIST.md). Public landing/legal/SEO/cookie UI exercised 2026-09-19. Authenticated CLIENT/DESIGNER/ADMIN/EMPLOYEE/LEAD_DESIGNER/ORG_DIRECTOR product journeys **not** re-run: no owner go-ahead for a logged-in session in this pass; OTP not sent. Program 5 authorization matrix remains CLOSED as security evidence, not as UX regression.
- **limitation:** do not treat Program 5 IDOR PASS as a substitute for a logged-in click-path.

### F-LAUNCH-007 — Russian legal and privacy launch review

- **severity:** n/a — REQUIRED VERIFICATION · **launch blocker:** YES
- **status:** **CONFIRMED NOT FILED** (Article 22) · form-shaped pack prepared · **not** compliance
- **evidence:** OWNER CONFIRMATION 2026-09-22: operator has **not** submitted the Roskomnadzor personal-data processing notification and is **not** in the operator register. No filing date. No Article 22 **notification** number. No register-entry number. Pack: [`docs/ops/RKN_FILING_PACK.md`](ops/RKN_FILING_PACK.md) is **form-only** (Приказ № 180 Приложение № 1) plus a supporting dossier. Operator: физическое лицо Козловская Виолетта Сергеевна, ИНН 165710273891. Owner 2026-09-23: self-employed under НПД, not an ИП. НПД is tax status, not a portal legal type. Portal type is a natural person. OGRNIP stays blank. Postal address and phone **MISSING**. Read-only check 2026-09-23, hash comparison the same day, no production change and no address stored: slot 2 OWNER_TEST `2026-02-02 17:12:40.22003+00`, `legal_log` `2026-02-02 20:12:40.219706`. Slot 6 DEVELOPER_SPOUSE_TEST matched on both mailbox fields, created `2026-05-19 12:02:01.837814+00`, first `legal_log` `2026-05-19 12:02:36.004`. Slots 1, 3, 4, 5, 7, 8, and 9 are SYNTHETIC on the owner’s confirmation, not from reading field values. `2026-02-02` is the earliest confirmed technical date of real data and is not the legal start or a form value. Slot 1 remains the earliest profile `2026-01-02 14:51:41.186241+00` and is not proposed for the form. Spouse status is not an exemption under ст. 1 ч. 2 п. 1. The Article 22 date is not set. Counsel note is in the pack. Statutes re-checked 2026-09-23: 152-FZ edition in force is 26.07.2026; article 2 of Federal Law No. 265-FZ amends the law on the status of the capital and takes effect 1 September 2027; it is not applied. Article 1 of that law is in force. `rkn-earliest-pd.yml` was not re-run. Published Privacy 6.2 (`components/legal/PrivacyPage.tsx`, version unchanged) says: «До начала такой передачи Оператор направляет уведомление в уполномоченный орган … в порядке статьи 12 152-ФЗ.» That sentence states the intended procedure. It does not record that a notification has already been filed. Owner confirmation remains: Article 22 is not filed, and the Article 12 notice is not filed. Legal fingerprint unchanged.
- **must not:** claim RKN compliance; invent a notification or registry number; submit a filing autonomously; edit accepted legal text; propose removing Telegram; paste Timeweb/Yandex/Telegram group countries into form fields that do not exist.
- **note:** this ledger is not legal advice.

### F-LAUNCH-008 — production data residency

- **severity:** n/a — REQUIRED VERIFICATION · **launch blocker:** SMTP disposition only (not VPS/S3 geography)
- **status:** VPS/DB/Storage/S3 geography **CLOSED**; SMTP **not finalized**
- **evidence:** OWNER CONFIRMATION 2026-09-22: VPS Timeweb Cloud **MSK-1, Moscow, Russian Federation**, IP `186.246.9.139`. Timeweb S3 backups **APPROVED — RUSSIA** (St Petersburg official docs 2026-09-19). SMTP product owner-confirmed 2026-09-23 as «Яндекс 360 для бизнеса», tariff «Минимальный»; contract exists. Foreign-mailbox Article 12: **LEGAL DETERMINATION REQUIRED**. Product confirmation is not that determination.

### F-LAUNCH-010 — TELEGRAM CROSS-BORDER / ARTICLE 12

- **severity:** n/a — REQUIRED VERIFICATION · **launch blocker:** YES (KEEP + Art. 12 incomplete)
- **status:** KEEP chosen · paperwork incomplete · **not** compliance
- **evidence:** actual foreign PD recipient via Bot API. Owner 2026-09-22: **KEEP**. Direct counterpart named in public Bot Developer Terms: **Telegram Messenger Inc.** Art. 12 notice is **separate** from Art. 22 (ст. 12 ч. 3) and must be submitted before beginning transfer. Art. 12 ч. 4 п. 1 needs the **date and number of the previously sent Article 22 notification**, not the later operator-register entry. Telegram Privacy §8.2 group companies (BVI / Dubai) are Telegram’s **onward** sharing — **not** proven Bot API destination countries for this operator. Inc. country, address, Bot API processing countries, foreign PD law, and ч. 5 contacts: **UNVERIFIED**. Do **not** file BVI/UAE by inference and do **not** apply ч. 11 to those states until they are verified destinations. ч. 10 vs ч. 11 follows the **verified** destination list vs Приказ № 128. Request letter prepared, **not sent**: [`docs/ops/TELEGRAM_ART12_INFO_REQUEST.md`](ops/TELEGRAM_ART12_INFO_REQUEST.md). Product notices: title + cabinet link. Do not disable Telegram.
- **must not:** reopen technical Waves; treat GitHub/npm/Docker/LE as PD recipients; propose REMOVE/REPLACE unless the owner later changes KEEP; invent destination countries.

### F-LAUNCH-011 — Let's Encrypt as certificate issuer

- **severity:** n/a · **launch blocker:** **NO** (demoted 2026-09-22)
- **status:** REVIEW REQUIRED (inventory)
- **evidence:** issuer Let's Encrypt `C=US`; hostnames only; no user PD flow. ACME is not application-data hosting.

### F-LAUNCH-012 — npmjs + Docker Hub as deploy-time registries

- **severity:** n/a · **launch blocker:** **NO** (demoted 2026-09-22)
- **status:** REVIEW REQUIRED (inventory)
- **evidence:** deploy-time pulls; no user PD flow.

### F-OPS-004 — GitHub / GitHub Actions

**Not a launch blocker** under LEGAL / RKN COMPLIANCE (2026-09-22). No user personal-data flow established. Retained as an operations inventory finding (runner in `docker` group remains an ops blast-radius note, not a 152-ФЗ GO item).

Baseline facts: privacy/terms pages, favicon, manifest, cookie banner (localStorage, no analytics cookies), mobile-responsive layout, title/description/OG, canonical, robots, sitemap. No dedicated FAQPage schema. Optional social polish is not a launch blocker.

### ASVS 5.0 mapping

V14 Data Protection · V13 Configuration

---

## OWASP ASVS 5.0 MAPPING

Chapter-level mapping only, recorded where application to this architecture is confident. This is
not a copy of ASVS, not a requirement-by-requirement assessment, and has not been reconciled
against the published text line by line. Treat it as scope orientation.

| Program | ASVS 5.0 chapters |
|---|---|
| 1 Secrets / dependencies | V13 Configuration · V14 Data Protection · V15 Secure Coding and Architecture |
| 2 External surface | V12 Secure Communication · V13 Configuration |
| 3 VPS / Docker / TLS | V12 Secure Communication · V13 Configuration · V16 Logging and Error Handling |
| 4 Database / RLS / RPC | V2 Validation and Business Logic · V8 Authorization · V13 Configuration · V14 Data Protection |
| 5 Authorization / IDOR | V8 Authorization · V2 Validation and Business Logic |
| 6 Edge / API | V1 Encoding and Sanitization · V2 Validation and Business Logic · V4 API and Web Service · V16 Logging and Error Handling |
| 7 Auth / sessions / abuse | V6 Authentication · V7 Session Management · V9 Self-contained Tokens · V2 Validation and Business Logic |
| 8 Storage / uploads | V5 File Handling · V8 Authorization · V14 Data Protection |
| 9 Frontend / CSP | V1 Encoding and Sanitization · V3 Web Frontend Security · V13 Configuration · V14 Data Protection |
| 10 Logging / backups | V14 Data Protection · V16 Logging and Error Handling · V13 Configuration |
| 12 Launch / privacy | V14 Data Protection · V13 Configuration |

Not in scope for this product as currently built: V10 OAuth and OIDC (no third-party SSO — a
deliberate architectural choice recorded in `services/authService.ts:77–78`), V17 WebRTC (no
real-time media). V11 Cryptography applies only indirectly, through platform TLS, GoTrue password
hashing and the SHA-256 hashing of link and invite tokens; the application implements no custom
cryptography.

---

## AI PRODUCT SECURITY

**Status: NOT APPLICABLE**

Evidence: SOURCE REVIEW. No LLM, agent, RAG or tool-execution feature exists in the product.
`services/geminiService.ts` is a placeholder whose only export returns the constant string
`"AI functionality disabled."` with no provider SDK and no network call. A content search across
`services/` and `components/` for LLM provider identifiers returned no matches.

AI assistance was used while writing parts of this codebase. **That is not an AI product surface**
and does not create prompt-injection, model-abuse, tool-execution or training-data exposure risk
in production.

If genuine LLM product functionality is ever introduced — model calls, agents, retrieval over user
data, or tool execution — this section must be changed to **NEEDS SCOPE** and a dedicated program
added before release.

---

## LAUNCH GATE

**Owner policy 2026-09-22: LEGAL / RKN COMPLIANCE.** `STRICT_RU_INFRA VERIFIED` is **not** required for GO.

### GO requires

1. LEGAL / RKN items A–E below are closed (Art. 22 actually filed; Telegram Art. 12 completed for KEEP; SMTP / foreign-mailbox legal determination recorded; legal documents issued in a new version matching those facts; authenticated regression done)
1a. Administrative project deletion no longer removes Storage objects, `files` or `messages` before the project row is deleted. **Satisfied 2026-09-26: CLOSED / LIVE VERIFIED** on the second synthetic project. Program 8 does not satisfy this. `deleteUser` and studio deletion are not included. Telegram payload is unchanged.
2. `CRITICAL OPEN = 0`
3. `HIGH OPEN = 0`
4. Every MEDIUM either fixed, or recorded as `ACCEPTED RISK` with a written reason, a named
   decision owner and a review date.

### Current LEGAL / RKN launch blockers

| | Item | Status |
|---|---|---|
| A | Article 22 notification | **CONFIRMED NOT FILED** |
| B | Telegram KEEP — Article 12 procedure | incomplete (recipient/destination **UNVERIFIED**; ч. 5 not obtained; not filed) |
| C | SMTP / foreign-mailbox Article 12 | **LEGAL DETERMINATION REQUIRED** |
| D | Legal documents new version matching KEEP / minimization / Art. 6 / MSK-1 / 14-day backups / unfiled Art. 12 | not issued (accepted text unchanged) |
| E | Authenticated manual regression | incomplete (`F-LAUNCH-006`) |

### Mandatory PASS list

Each line must carry a concrete evidence type other than `NOT RUN`.

| # | Area | Current |
|---|---|---|
| 1 | External attack surface | FINAL PASS / CLOSED — Program 2 operator 2026-09-18 |
| 2 | VPS / firewall / Docker / TLS | FINAL PASS / CLOSED — Program 3 operator 2026-09-18 |
| 3 | RLS and grant catalogue | FINAL PASS / CLOSED — Program 4 operator 2026-09-18 |
| 4 | `SECURITY DEFINER` and RPC review | FINAL PASS / CLOSED — Program 4 operator 2026-09-18 |
| 5 | IDOR and role matrix | FINAL PASS / CLOSED — Program 5 operator 2026-09-18 |
| 6 | Edge negative probes | FINAL PASS / CLOSED — Program 6 operator 2026-09-18 |
| 7 | Rate limiting | FINAL PASS / CLOSED — Program 7 operator 2026-09-18 |
| 8 | Storage buckets and policies | FINAL PASS / CLOSED — Program 8 operator 2026-09-18; avatars **CLOSED / LIVE VERIFIED** 2026-09-25 (`public = false`) |
| 9 | Secret scan | FINAL PASS / CLOSED — Program 11 operator 2026-09-19 |
| 10 | Dependency scan | FINAL PASS / CLOSED — Program 11 npm audit + OSV + Trivy fs (react-router MEDIUM = `F-SUPPLY-001`) |
| 11 | CSP and browser boundary | FINAL PASS / CLOSED — Program 9 operator 2026-09-18; Program 11 reverify PASS |
| 12 | Backup restore drill | FINAL PASS / CLOSED — Program 10 operator 2026-09-18 |
| 13 | Monitoring | PARTIAL — local health timer PASS (Program 10). Zabbix geography is inventory, not a LEGAL/RKN GO blocker |
| 14 | Passive DAST | Program 11 CLOSED; Program 12 re-run 2026-09-19 **PASS 98 / FAIL 0** (ports separately PASS 22/80/443 open; 2222/5432/6543/8000/10050/2019/2375/2376 closed) |
| 15 | Manual role journeys | PARTIAL — public/SEO only; authenticated roles blocked without OTP session — **launch blocker E** |
| 16 | Legal / privacy launch blockers | Art. 22 **CONFIRMED NOT FILED**; Art. 12 Telegram KEEP incomplete; SMTP LEGAL DETERMINATION REQUIRED; new legal versions not issued |

### STRICT_RU_INFRA inventory (not the launch gate)

`STRICT_RU_INFRA VERIFIED` is **not** a GO condition. The inventory still records: `APPROVED — RUSSIA` count = **10** (VPS MSK-1 + inherited application host rows; Timeweb S3; TIMEWEB-RU registrar). GitHub, npm, Docker Hub, Let's Encrypt, Timeweb DNS and Zabbix remain classified in the register as foreign or unproven operational components **without** being launch blockers.

### Russia jurisdiction — LEGAL / RKN lines

| # | Requirement | Current |
|---|---|---|
| 17 | Provider inventory complete (no gaps) | PARTIAL — register complete; remaining cells are REVIEW REQUIRED not silent gaps |
| 18 | Data flow map complete | PARTIAL — MSK-1 own-host; Telegram Art. 12 KEEP pack; SMTP LEGAL DETERMINATION REQUIRED |
| 19 | Production database location verified | **PASS** — Timeweb Cloud MSK-1, Moscow, RF (owner 2026-09-22), IP `186.246.9.139` |
| 20 | Production Storage location verified | **PASS** — self-hosted Storage colocated on the same MSK-1 VPS |
| 21 | Backup location verified (including optional replica) | **PASS for Timeweb S3** (Russia / St Petersburg official docs 2026-09-19); replica unused |
| 22 | Logs and monitoring location verified | local journal/Docker on MSK-1 **PASS** for localization of app logs; Zabbix **not** a GO blocker |
| 23 | Analytics provider approved, or analytics absent | **SATISFIED** — none; launch decision DISABLED |
| 24 | No Google Analytics | SATISFIED |
| 25 | External providers reviewed for PD flow | DONE as inventory; Telegram is the Art. 12 PD recipient (KEEP) |
| 26 | Foreign **personal-data** recipients resolved | **NOT RESOLVED** — Telegram KEEP, Art. 12 unfiled; GitHub/npm/Docker/LE/DNS/Zabbix are not PD recipients |
| 27 | Article 22 notification | **CONFIRMED NOT FILED** |
| 28 | Article 12 for Telegram KEEP | not filed; destination countries **UNVERIFIED**; use Art. 22 **notification** date/number (not register entry); request letter prepared, not sent |
| 29 | Legal documents new version after data-flow decisions | not issued |
| 30 | SMTP disposition finalized | **LEGAL DETERMINATION REQUIRED** (foreign mailboxes). Product confirmed: «Яндекс 360 для бизнеса». Stream C stays open until counsel |
| 31 | `backup-to-gdrive` removed | **DONE** |
| 32 | GitHub KEEP/REPLACE/MIGRATE | **not required for GO** |

**Until LEGAL / RKN items A–E are closed and the severity conditions hold: LAUNCH STATUS = NO-GO.** Administrative project deletion is already **CLOSED / LIVE VERIFIED** and is not itself the remaining launch gate.

A previously closed program does not contribute to this gate and does not need re-running — see
ALREADY VERIFIED / CLOSED. Closed Telegram technical Waves do not satisfy Article 12.

---

## HOW TO USE THIS FILE

1. Read this ledger at the start of any pre-launch audit task.
2. Work one Program at a time. Do not mix an audit pass with fixes in the same change.
3. Record the evidence type actually obtained. Never write a stronger evidence type than was run.
4. Scanner suspicion stays a suspicion until a second evidence type confirms it.
5. Update severity only on new evidence, never because earlier prose used a stronger word.
6. When a Program closes, record status, evidence, commit, production SHA, deploy run, live
   verification, and everything deliberately NOT RUN.
7. Re-evaluate the launch gate after every Program close.
