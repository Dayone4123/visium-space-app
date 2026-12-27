# VIZIUM — RKN PRE-FILING PACK (FORM vs DOSSIER)

**Date:** 2026-09-23 (read-only pre-production note; nothing filed, nothing deleted)  
**Statute check:** 2026-09-23. 152-ФЗ in force is the edition of 26.07.2026. See the counsel note for what is not yet in force.
**Telegram:** **KEEP**. Do not remove.  
**Article 22:** CONFIRMED NOT FILED. **Do not submit from this agent.**  
**Production legal versions:** unchanged (`v1.4_2026-09-11` / consents `v1.0_2026-09-11`).
**Prepared, not deployed:** Privacy/Terms `v1.5_2026-10-01` and personal-data consent `v1.1_2026-10-01`, aligned with the minimized Telegram handler.
**Form:** Приказ Роскомнадзора от 28.10.2022 № 180, Приложение № 1 (ст. 22 ч. 8)

Detailed portal field map: [`RKN_ART22_FORM_GUIDE.md`](RKN_ART22_FORM_GUIDE.md).

**Draft response received 2026-09-30:** a document dated 2026-09-23 proposes using the future
public-launch date for Article 22, keeping Telegram paused until Article 12 is complete, treating
the current Yandex 360 SMTP path as domestic processing, and publishing Privacy/Terms v1.5 plus
new consent versions. The document states that it was prepared by an AI agent and must be checked
and signed by a practising lawyer. It therefore does not close the legal gates or replace the
missing portal filing. Its technical retention recommendation (S3 25-day current + 1-day
noncurrent + expired-marker cleanup, Object Lock 14 days) was applied and live-verified on
2026-09-30. Эта промежуточная рекомендация о паузе позднее 30.09.2026 была заменена прямым
решением владельца включить минимизированные уведомления; это не закрывает статью 12.

152-ФЗ ст. 6 ч. 1 (ред. 26.07.2026): **п. 1 согласие; п. 2 обязанности по закону; п. 5 договор; п. 7 законные интересы.**

This file splits:

- **Part A** — values that map onto actual Приказ 180 form fields  
- **Part B** — supporting dossier (do **not** paste into a form field that does not exist)

---

## PART A — ARTICLE 22 FORM-ONLY DRAFT

Paste only these values into pd.rkn.gov.ru / the paper form. If the live portal uses a shorter label, map by meaning, not by this heading.

### Operator header (ст. 22 ч. 3 п. 1)

| Form field | Value to enter |
|---|---|
| Type (portal radio, if present) | «физическое лицо». Владелец 2026-09-23: оператор — самозанятая на НПД, не ИП. «НПД» в тип оператора не вписывать: это налоговый статус, не форма портала |
| ФИО | Козловская Виолетта Сергеевна |
| ИНН | 165710273891 |
| ОГРНИП | пусто. Владелец подтвердил, что статуса ИП нет. Номер не выдумывать |
| Адрес оператора | `[OWNER INPUT — postal address]` |

### Supporting process decomposition

The form asks, **for each selected portal purpose:** цель; категории ПДн; категории субъектов; правовое основание; перечень действий; способ обработки.

**Current portal mapping — 2026-10-01:** do not create eight separate portal rows from the
subsections below. They document the underlying VIZIUM processes and legal bases. For the actual
portal select the two consolidated goals and the exact checkboxes in
[`RKN_ART22_FORM_GUIDE.md`](RKN_ART22_FORM_GUIDE.md): (1) preparation, conclusion and performance
of a civil-law contract; (2) promotion of goods, works and services. The second goal remains only
while the optional marketing consent and mailing function exist.

#### 1. Регистрация и аутентификация

- **Цель:** регистрация и вход в сервис (учётная запись, одноразовый код на электронную почту, сессия).  
- **Категории ПДн:** адрес электронной почты; одноразовый код (краткосрочно); идентификатор учётной записи; IP-адрес и сведения браузера при даче согласия и защите входа.  
- **Категории субъектов:** физические лица, регистрирующиеся или входящие в сервис.  
- **Основание:** ст. 6 ч. 1 п. 1 152-ФЗ (согласие) и ст. 6 ч. 1 п. 5 152-ФЗ (исполнение / заключение пользовательского соглашения). **Не п. 2.**  
- **Действия:** сбор, запись, систематизация, накопление, хранение, уточнение, извлечение, использование, передача (предоставление, доступ), блокирование, удаление, уничтожение.  
- **Способ:** смешанная обработка.

#### 2. Ведение профиля

- **Цель:** ведение профиля пользователя.  
- **Категории ПДн:** ФИО; адрес электронной почты; номер телефона; город; сведения об образовании; биография; изображение (аватар).  
- **Категории субъектов:** зарегистрированные пользователи.  
- **Основание:** ст. 6 ч. 1 п. 1 и п. 5 152-ФЗ. Не п. 2.  
- **Действия:** сбор, запись, хранение, уточнение, использование, удаление, уничтожение.  
- **Способ:** смешанная обработка.

#### 3. Совместная работа над дизайн-проектом

- **Цель:** ведение дизайн-проекта (материалы, анкета, согласования, переписка, роли студии, приглашение участника в проект).  
- **Категории ПДн:** ФИО и контактные данные участников; адрес и описание объекта; ответы анкеты; тексты сообщений; файлы и документы; решения по материалам; сведения о членстве в студии.  
- **Категории субъектов:** дизайнеры; клиенты; администраторы сервиса; уполномоченные лица студий.  
- **Основание:** ст. 6 ч. 1 п. 1 (согласие на обработку и согласие на передачу участнику проекта) и ст. 6 ч. 1 п. 5 152-ФЗ. Не п. 2.  
- **Действия:** сбор, запись, хранение, использование, предоставление доступа участникам соответствующего проекта, удаление, уничтожение.  
- **Способ:** смешанная обработка.

#### 4. Поддержка

- **Цель:** рассмотрение обращений в поддержку.  
- **Категории ПДн:** текст обращения; вложения; идентификатор пользователя или гостевой сессии; контактные данные гостя (при отдельном согласии); роль.  
- **Категории субъектов:** зарегистрированные пользователи; посетители (гости), направившие обращение.  
- **Основание:** для пользователей — ст. 6 ч. 1 п. 1 и п. 5; для гостей — ст. 6 ч. 1 п. 1. Не п. 2.  
- **Действия:** сбор, запись, хранение, использование, удаление, уничтожение.  
- **Способ:** смешанная обработка.

#### 5. Уведомление пользователя и привязка мессенджера Telegram

- **Цель:** направление уведомлений о событиях сервиса и добровольная привязка аккаунта к мессенджеру Telegram.  
- **Категории ПДн:** идентификатор чата Telegram; тип события; название проекта; название файла; раздел проекта; факт связи Telegram-чата с учётной записью. Тексты чатов и комментариев, данные автора, UUID проекта и deep link не направляются. Email, российские телефонные номера, `@username` и `t.me` маскируются централизованно перед отправкой.
- **Категории субъектов:** пользователи, добровольно подключившие Telegram.  
- **Основание:** ст. 6 ч. 1 п. 1 и п. 5 152-ФЗ. Не п. 2.  
- **Действия:** сбор, запись, хранение, использование, **трансграничная передача**, удаление при отключении.  
- **Способ:** смешанная обработка.

#### 6. Фиксация согласий и исполнение обязанностей оператора

- **Цель:** ведение реестра согласий, хранение подтверждающих документов, ответы субъектам и уполномоченному органу.  
- **Категории ПДн:** факт и содержание согласий; версии и контрольные суммы правовых документов; IP-адрес на момент согласия; электронные сертификаты.  
- **Категории субъектов:** лица, давшие согласия.  
- **Основание:** ст. 6 ч. 1 п. 2 152-ФЗ (обязанности оператора) и ст. 6 ч. 1 п. 1 (само согласие).  
- **Действия:** запись, хранение, извлечение, использование, предоставление по закону.  
- **Способ:** смешанная обработка.

#### 7. Безопасность сервиса

- **Цель:** предотвращение противоправного использования сервиса и разбор инцидентов.  
- **Категории ПДн:** идентификаторы; технические журналы; факт срабатывания фильтров модерации.  
- **Категории субъектов:** авторы сообщений в чатах проекта и поддержки.  
- **Основание:** ст. 6 ч. 1 п. 7 152-ФЗ (законные интересы оператора и пользователей, если не нарушаются права субъекта); ст. 6 ч. 1 п. 2 — только если конкретная обязанность следует из закона. Не п. 5.  
- **Действия:** сбор, запись, хранение, использование.  
- **Способ:** смешанная обработка.

#### 8. Рекламные сообщения

- **Цель:** направление рекламных сообщений о сервисе.  
- **Категории ПДн:** имя; адрес электронной почты.  
- **Категории субъектов:** лица, давшие отдельное необязательное согласие.  
- **Основание:** только ст. 6 ч. 1 п. 1 152-ФЗ.  
- **Действия:** хранение, использование, прекращение по отзыву.  
- **Способ:** смешанная обработка.

### Global form fields (after the purpose blocks)

| Form field | Value to enter |
|---|---|
| Меры ст. 18.1 и 19, в том числе сведения о наличии шифровальных (криптографических) средств и **наименования** этих средств | Политика обработки ПДн и пользовательское соглашение опубликованы; обязательные согласия при регистрации фиксируются; доступ разграничен (ролевая модель, политики СУБД); хранилища файлов закрытые; передача по TLS; одноразовые коды входа; лимиты запросов. Фактические технические механизмы шифрования: TLS; OpenSSL AES-256-CBC и PBKDF2 (200000 итераций, соль) для архивов резервных копий. В отдельном поле портала «Использование шифровальных (криптографических) средств» выбрать **«не используются»**, поскольку сертифицированные российские СКЗИ классов КС1/КС2/КС3/КВ/КА не применяются; номера сертификатов, изготовителей и серийные номера не выдумывать |
| Лицо, ответственное за организацию обработки ПДн | ФИО: Козловская Виолетта Сергеевна. Email: violettamoshkova@yandex.ru. Телефон: +7 987 239-34-49. Почтовый адрес: `[OWNER INPUT]` |
| Дата начала обработки | **02.10.2026** — дата запуска сервиса и начала обработки ПДн реальных пользователей. Владелец 01.10.2026 подтвердил, что более ранние записи созданы исключительно для тестирования и содержат синтетические сведения, не позволяющие определить реальных физических лиц. Это фактическое подтверждение владельца хранить в досье вместе с копией уведомления |
| Срок или условие прекращения | до достижения целей обработки, удаления учётной записи или отзыва согласия, если более длительное хранение не требуется законом; логи юридически значимых действий — не менее 3 лет |
| Трансграничная передача | **осуществляется** (мессенджер Telegram / Bot API). Не указывать страны назначения, пока они не подтверждены получателем |
| Место нахождения базы данных ПДн граждан РФ | **База № 1:** Российская Федерация, 117545, г. Москва, ул. Подольских Курсантов, д. 15Б, Timeweb Cloud, MSK-1 (`ru-3`); подтверждено справкой Timeweb от 01.10.2026. **База № 2:** Российская Федерация, Dataline, ул. Жукова, д. 43, г. Санкт-Петербург, Timeweb Cloud, зона SPB-3 (`ru-1`), S3 `s3.twcstorage.ru`; зашифрованные резервные копии PostgreSQL и файлового хранилища. IP-адреса в форму не вносить. Для обеих площадок организация хранения: ООО «ТАЙМВЭБ.КЛАУД», ОГРН 1227800052215, ИНН 7810945525, Россия, 420500, Республика Татарстан, м.р-н Верхнеуслонский, г.п. Город Иннополис, г. Иннополис, ул. Университетская, д. 7, оф. 605. IP `185.84.163.45` не включать: владелец подтвердил, что VIZIUM его не использует |
| Лица с доступом / обработкой ПДн в ГИС / МИС | **не применимо** (сервис не является ГИС/МИС и не обрабатывает такие данные по договору) |
| Сведения об обеспечении безопасности ПДн (требования Правительства РФ) | Применяются организационные и технические меры, соответствующие характеру обработки: разграничение доступа, закрытые хранилища, TLS, журналирование, шифрование резервных копий средствами, указанными выше. Аттестация ИСПДн не проводилась |
| Подпись / дата подачи | `[OWNER INPUT]` |

**Способ обработки** на форме: **смешанная**. Основные операции выполняются в информационной системе, но поддержка, модерация, рассмотрение запросов и отдельные решения об удалении выполняются при непосредственном участии человека. Передача по внутренней сети юридического лица — нет; передача по сети Интернет — да.

---

## PART B — SUPPORTING DOSSIER (DO NOT PASTE INTO MISSING FORM FIELDS)

Keep this for the owner file / Art. 12 pack / counsel. **Do not** invent extra form rows for processors.

| Item | Fact | Why not on the Art. 22 form |
|---|---|---|
| НПД / самозанятость | Владелец 2026-09-23: самозанятая на НПД, не ИП. Правовые документы тоже называют оператора самозанятым | Портал ст. 22: тип «физическое лицо». «НПД» в это поле не вписывать. ОГРНИП пустой |
| Сайт | https://vizium-space.ru | В Приложении № 1 к Приказу 180 поля «сайт» нет |
| Timeweb Cloud (VPS, Storage) | Хостинг ИСПДн, MSK-1 | Форма спрашивает **место базы**, не договор с хостером. Не вписывать в поле ГИС/МИС |
| Timeweb S3 backups | Шифротекст, РФ, Санкт-Петербург. Read-only 2026-09-23: versioning Enabled; Object Lock COMPLIANCE 14 days; lifecycle Expiration 30 days and NoncurrentVersionExpiration 30 days Enabled. `backup.sh` does **not** delete S3 objects while Object Lock is on. Replica unset. See confirmed S3 facts below. | Консервативно указать вторым блоком местонахождения базы: Dataline, ул. Жукова, д. 43, Санкт-Петербург, SPB-3 (`ru-1`), S3 `s3.twcstorage.ru` |
| Yandex SMTP | OTP и приглашение. Провайдер Яндекс, продукт «Яндекс 360 для бизнеса», тариф «Минимальный», лицензионная модель, договор существует. Статус: `PROVIDER AND PRODUCT CONFIRMED; CONTRACT EXISTS; LEGAL SMTP CLASSIFICATION PENDING COUNSEL` | Форма не спрашивает SMTP-провайдера |
| SMTP / иностранный ящик получателя | **LEGAL DETERMINATION REQUIRED** | Не отмечать трансграницу «нет» из-за РФ-отправителя и не вписывать Gmail как получателя без заключения юриста |
| Telegram Messenger Inc. | Сторона Bot Platform Developer Terms (https://telegram.org/tos/bot-developers) | Страна, адрес, контакты, страны обработки Bot API — **UNVERIFIED** (см. Art. 12) |
| Telegram group companies (BVI / Dubai) | Privacy §8.2: Telegram **может** передавать ПДн Telegram Group Inc., Telegraph Inc. (BVI), Telegram FZ-LLC (Dubai) | Это **onward sharing самим Telegram**, не доказательство страны **прямой** передачи оператором через Bot API. **Не вносить BVI/UAE в ст. 12 как страны назначения по этой одной ссылке** |
| Договоры Timeweb / Яндекс (номера, даты) | `[OWNER INPUT]` | Не поля формы ст. 22 |
| Третьи лица в загруженных файлах | Оферта 4.4 / Политика 3.2 — гарантия загрузчика, не основание ст. 6 в отношении третьего лица | Правка правовых текстов — **после** фиксации фактов ст. 22 / ст. 12 / SMTP; текущие версии не менять |

---

## CONFIRMED S3 BACKUP FACTS (read-only 2026-09-23)

No object keys, credentials, or archive bodies were printed. Bucket policy, lifecycle, retention, Object Lock, and objects were not changed. Replica is unset.

| Fact | Value | Evidence |
|---|---|---|
| Provider | Timeweb Object Storage; endpoint host `s3.twcstorage.ru`; region `ru-1` | `/etc/vizium/backup.env` keys used only in memory; host from endpoint URL |
| Geography (prior) | Russia, St Petersburg | Official Timeweb S3 docs 2026-09-19 (unchanged this pass) |
| Versioning | Enabled; MFA Delete Disabled | `get-bucket-versioning` |
| Object Lock | Enabled; default retention **COMPLIANCE**, **14 days** | `get-object-lock-configuration` |
| Lifecycle | One Enabled rule; current Expiration **30 days**; NoncurrentVersionExpiration **30 days**; AbortIncompleteMultipartUpload **1 day**; no prefix filter | `get-bucket-lifecycle-configuration` |
| `BACKUP_RETENTION_DAYS` in env | 30 | Used only by `purge_expired_backups()` when Object Lock is **off**. It is not the S3 deletion mechanism while lock is on |
| `LOCAL_BACKUP_KEEP_DAYS` | unset → script default **7** | `scripts/backup.sh`; live local directory **UNVERIFIED** this pass |
| Replica | not configured | env |
| `backup.sh` on purge | If Object Lock configuration exists, the function returns without calling S3 delete | `purge_expired_backups()` |
| Current encrypted backup objects | 35 current objects matching `backup-*.enc` (names not listed); listing not truncated | `list-objects-v2` counts only |
| Legal hold | Not part of the bucket default retention | Per-object legal hold **UNVERIFIED** (objects were not listed) |
| Rule scope | One rule; prefix empty; filter empty | Applies to the whole bucket, not a prefix or tag |

Four different facts. Do not collapse them into «copies disappear in 30 days».

| # | Mechanism | What was read | What it does **not** prove |
|---|---|---|---|
| 1 | Object Lock default retention | COMPLIANCE, **14 days** (not years) | A minimum period during which that version cannot be deleted. It is not a promise that the object is deleted on day 14. A new version can still be uploaded; the locked version stays |
| 2 | Lifecycle current Expiration | **30 days**, Enabled, whole bucket | On a versioned bucket this is the configured age for an expiration action. This pass did **not** observe a delete. Whether the provider writes a delete marker and leaves the bytes as a noncurrent version is the usual S3 model and is **UNVERIFIED** on this endpoint |
| 3 | Lifecycle noncurrent expiration | **30 days** after a version becomes noncurrent | Configured separately from (2). A version can therefore remain after the current object is already older than 30 days. Execution **UNVERIFIED** |
| 4 | Observed deletion | **UNVERIFIED** | No object was deleted or watched in this pass |

`ExpiredObjectDeleteMarker` is **absent** from the rule. There is no separate rule that removes delete markers. If expiration creates markers, those markers can remain after the bytes are gone. That outcome was **not** observed.

A locked version can outlive day 30 if a delete is attempted while COMPLIANCE retention is still in force: the provider must refuse that delete, and a later lifecycle pass is **UNVERIFIED**. With the numbers above (14-day lock, 30-day current expiration), the default lock ends before the 30-day current expiration for an object that stays current. That is not a contradiction. Lock and lifecycle are different controls. Neither number is a guarantee that every copy, version, and delete marker is gone at day 30.

`backup.sh` does not purge S3 while Object Lock is configured. `BACKUP_RETENTION_DAYS=30` does not delete S3 objects in that mode.

Privacy 7.6 («не более 30 календарных дней», «автоматически и безвозвратно») is **not** confirmed. The 30-day lifecycle is only configuration. Counsel decides the wording. Do not treat 14-day lock as proof that the 30-day rule is wrong, and do not treat the 30-day rule as proof that deletion happened.

---

## CONFIRMED TELEGRAM OUTBOUND INVENTORY (historical source snapshot, 2026-09-23)

**Superseded implementation note — 2026-09-30:** таблицы ниже описывают исторический handler и не
являются текущим составом передачи. В production активен минимизированный handler: только
`sendMessage`; заголовок события, название проекта, до пяти имён файлов, раздел и общий URL
кабинета. Входящий текст/медиа не пересылаются администраторам, `/menu` не читает проекты,
`copyMessage` не используется, Telegram username/id и display name при привязке не сохраняются.
Обязательный для маршрутизации `telegram_chat_id` сохраняется.

No Telegram API calls and no messages were sent. This is not an Article 12 filing and not a country list.

**Shared formatter** (`formatAppNotification` in `supabase/functions/telegram-webhook/index.ts`): emoji + bold **title**; optional **message** HTML; if `projectId` is a UUID, a cabinet link on the site origin `/#/project/{uuid}` with optional `?tab=`. `disable_web_page_preview` is on. `userId` selects `profiles.telegram_chat_id` and is not copied into the text. `telegramApi` tries the HTTP call twice and logs the method name and HTTP status, not the response body (`errText` is read and not printed). `dispatchSendNotification` still returns success to the Edge caller if Telegram failed or the profile has no binding.

**Later retry, separate from those two HTTP tries:** `claim_telegram_dispatch` (`supabase/migrations/20260915120000_telegram_dispatch_log.sql`) returns `claimed` again when status is `failed`, or when `pending` is older than 30 seconds. A failed product notice can therefore be sent again on a later invoke. That is not a guarantee of delivery.

**Dispatch log:** every `notify-*` function calls `claim_telegram_dispatch` or `claim_telegram_dispatch_batch` before `SEND_NOTIFICATION`. Inbound bot paths, `/menu`, bind notices, admin reply, and `copyMessage` do **not** write this table. `telegram-bot` does not send; it returns 404 for `SEND_NOTIFICATION` (`supabase/functions/telegram-bot/index.ts`). `telegram-link` issues a link token and does not call Telegram.

**Текущая схема уведомлений:** Telegram для продуктовых событий поставлен на паузу. В MAX проектные и системные уведомления остаются минимизированными: без текстов чатов и комментариев, email и телефонов. Исключение — канал поддержки: подключённому платформенному администратору передаются полный текст обращения, выбранный контакт и имя вложения; для гостя это выполняется после отдельного согласия в форме «Задать вопрос». Уведомления модерации по-прежнему не содержат текст сообщения, имя файла или сведения об авторе.

### Product notices (`notify-*` → `SEND_NOTIFICATION`)

| Function | Event | Recipients (categories) | Title | Body | Cabinet URL | Other identifiers in text | User content that can leave | Required for core product? |
|---|---|---|---|---|---|---|---|---|
| `notify-files-uploaded` | FILE_UPLOADED batch | Project peers | «Новый файл» / «Новые файлы» | empty | yes, file tab | project UUID in URL | none in text | No (optional bind) |
| `notify-file-comment` | FILE_COMMENT | Peers | «Новый комментарий к файлу» | empty | yes | project UUID | none in text | No |
| `notify-file-decision` | FILE_DECISION_* | Peers | «Файл утверждён» / «Нужны правки» / «Файл не подходит» | empty | yes | project UUID | none in text | No |
| `notify-chat-message` | CHAT_MESSAGE | Peers / director | «Новое сообщение в проекте» / voice / file variants | empty | yes, CONTACT | project UUID | none in text; server reads message to choose title | No |
| `notify-support-message` | SUPPORT_MESSAGE | Admins (fan-out) or user | «Новое сообщение поддержки» / voice / «Ответ поддержки» | полный текст обращения или ответа | no | email, телефон и Telegram-логин зарегистрированного автора — только администратору | имя/роль автора и имя вложения; через российский MAX | Yes, support only |
| `notify-questionnaire-ready` | QUESTIONNAIRE_READY_* | Client | «Анкета готова» | empty | yes, QUESTIONNAIRE | project UUID | none | No |
| `notify-questionnaire-file` | QUESTIONNAIRE_FILE_* | Client or designer | «Файл анкеты» / «Ответ по анкете» | empty | yes, QUESTIONNAIRE | project UUID | none | No |
| `notify-questionnaire-done` | QUESTIONNAIRE_DONE_* | Designer | «Анкета заполнена» | empty | yes | project UUID | none | No |
| `notify-project-stage` | PROJECT_STAGE_* | Client / director | «Этап проекта» | empty | yes | project UUID | none (stage id not in text) | No |
| `notify-project-assigned` | PROJECT_ASSIGNED_* | Assigned client | «Новый проект» | empty | yes | project UUID | none | No |
| `notify-registration` | registration | Admins; optional designer | «Новая регистрация» / «Клиент зарегистрировался» | matching one-line | no | none | none (no email) | No |
| `notify-deletion-request-filed` | FILED | Admin fan-out + target user | «Запрос на удаление» / «… проекта» | empty | yes | project UUID if any | none (`reason` not sent) | No |
| `notify-deletion-request-resolved` | RESOLVED | Admin + parties | «Удаление выполнено» / «… отклонён» | empty | yes | project UUID if any | none | No |
| `notify-studio-created` | STUDIO_CREATED | Director | «Студия создана» | «Студия создана.» | no | none | no studio name | No |
| `notify-studio-invite-sent` | STUDIO_INVITE_SENT | Inviter | «Приглашение в студию» | «Приглашение в студию отправлено.» | no | none | studio name loaded, **not sent** | No |
| `notify-studio-invite-accepted` | STUDIO_INVITE_ACCEPTED | Director | «Сотрудник в студии» | «Сотрудник присоединился к студии.» | no | none | no names | No |
| `notify-studio-deletion-requested` | STUDIO_DELETION_REQUESTED | Marked recipient | «Заявка на удаление студии» | Moscow date + cancel text, or cancel text only | no | none | **date** from `scheduled_at`; no studio name | No |
| `notify-studio-deletion-cancelled` | STUDIO_DELETION_CANCELLED | Recipient | «Удаление студии отменено» | «Заявка на удаление студии отменена. Студия работает как раньше.» | no | none | no name | No |
| `notify-studio-deleted` | STUDIO_DELETED | Recipient | «Студия удалена» | «Студия закрыта. Проекты остались у дизайнеров.» | no | none | no name | No |
| `notify-chat-moderation` | CHAT_MODERATION_ALERT | Admin fan-out | «Модерация чата» / «… — повтор» | «Канал: поддержка» or «Канал: чат проекта» | project URL only for project channel | project UUID if project | **no** match category, names, or message text | No |

### Inbound bot (`telegram-webhook` after secret)

Not optional if Telegram stays KEEP: users can write to the bot without a product notify.

| Path | Recipients | What is sent | Dispatch log | User content |
|---|---|---|---|---|
| Successful bind `/start` | User | Role label + generic help + site URL button | no | Role, not email |
| Bind notice | Admins | «Новая привязка Telegram» + role | no | Role |
| `/menu` | Same user | Role menu; **project names** (up to 5/3) as button labels + cabinet URLs | no | **Project names** and project UUIDs in URLs |
| Unbound inbound | Admins | Header + role «Посетитель» + text or caption + media kind; `copyMessage` of media; spoiler `ID:[chat_id]` | no | Text/caption and media already sent by the user to Telegram, then copied onward; chat_id |
| Bound inbound (non-command) | Admins | Same pattern with platform role from `profiles` | no | Same onward copy |
| Admin reply | The user’s chat | Admin’s reply text, and `copyMessage` if the admin message has media | no | Text the admin typed in Telegram |
| Help callback | Same user | Fixed help sentence | no | none |

`telegram-bot` rejects `SEND_NOTIFICATION` (404). Internal transport is `telegram-webhook` only. Each product row is `supabase/functions/<function>/index.ts`. Inbound rows are `telegram-webhook/index.ts`.

### Inbound fields (technical list for counsel, not a legal classification)

The user already sends the update to Telegram. The rows below are what **this code** then does.

| Field | Read by code | Stored by this function | Sent onward in Telegram | In a URL | In `telegram_dispatch_log` | Source |
|---|---|---|---|---|---|---|
| `message.text` | yes | no insert into support tables | yes, to admin chats | no | no | inbound branch |
| `message.caption` | yes, as the same text if `text` is empty | no | yes, same path | no | no | inbound branch |
| media kind (photo, document, video, voice, audio, sticker, video_note) | yes, label only | no | yes, a word such as «файл»; bytes via `copyMessage` | no | no | `mediaKind` |
| `document.file_name` | **not read** | no | not assembled by this code; `copyMessage` forwards the original message, so a filename Telegram already holds can travel with the copy | no | no | `copyMessage` |
| `message.message_id` | yes, only as `copyMessage` argument | no | not placed in text | no | no | `copyTelegramMessage` |
| Telegram `chat.id` | yes | yes, `profiles.telegram_chat_id` on successful bind | yes, spoiler `ID:[…]` and callback `reply:` | no | no (log stores app user id, not chat id) | bind + inbound |
| `from.id` | yes | yes, `profiles.telegram_id` on bind | no | no | no | bind |
| `from.username` | yes | yes, `profiles.telegram_username` on bind | no | no | no | bind |
| `from.first_name` / `last_name` | yes | yes, `profiles.name` only if the profile name is empty or equal to email | no | no | no | bind |
| `profiles.email` | yes, compared to name | not written by this path | **not sent** | no | no | bind select |
| platform `role` | yes | already in `profiles` | yes, role label on bind and inbound | no | no | bind + inbound |
| project `name` | yes, `/menu` | no | yes, button label (designer limit 5, client limit 3) | cabinet URL contains project UUID | no | `/menu` |
| link token | yes, hashed before RPC | token row consumed by `consume_telegram_link_token` | **not sent** | no | no | `/start` |
| webhook update JSON | parsed | not stored as a row by this function | selected fields only, as above | no | no | `Deno.serve` |

### `telegram_dispatch_log` (schema and code only; no row query)

From `supabase/migrations/20260915120000_telegram_dispatch_log.sql` and `mark_telegram_dispatch`:

| Column | Written | Contents |
|---|---|---|
| `id` | default uuid | row id, not a Telegram id |
| `event_type` | yes | event name |
| `entity_id` | yes | app entity uuid (message, file, alert, …) |
| `recipient_user_id` | yes | **app** user uuid, or the admin fan-out sentinel. Not `telegram_chat_id` |
| `status` | yes | `pending`, `sent`, or `failed` |
| `last_error` | on `failed` only | `left(error, 200)`. Callers pass `http_<status>`, not the Telegram response body |
| `created_at`, `updated_at` | yes | timestamps |

Not in the table: message text, title, cabinet URL, `chat_id`, Telegram `message_id`, response body.

RLS is enabled. `REVOKE ALL` from `PUBLIC`, `anon`, and `authenticated`. `GRANT ALL` to `service_role`. The dropped policy is not replaced, so those client roles have no policy. `FORCE ROW LEVEL SECURITY` is **not** in the migration. Whether the live table owner bypasses RLS is **UNVERIFIED**. No migration deletes or expires these rows. Retention period is **UNVERIFIED**.

**Still present after minimization:** inbound text/caption and media copy; `/menu` project names; cabinet project UUID; Telegram chat id in profile and in the admin spoiler; role label; studio-deletion Moscow date; username and Telegram user id stored on bind. **Absent from product-notice text:** names, email, phone, chat/support bodies, moderation category, studio name, deletion reason.

---

## PRIVACY vs CONFIRMED FACTS (do not edit legal text yet)

Accepted versions remain `v1.4_2026-09-11` / consents `v1.0_2026-09-11`.

| Privacy | Code / ops fact | Needed before D |
|---|---|---|
| 6.1 Telegram fields listed as name, email, chat id, notification text, and support appeals | Separate technical flows, not one product-notice string. Product notices: title, optional canned line, cabinet URL with project UUID (`formatAppNotification`). Inbound bot: text/caption and `copyMessage` onward to admins, plus chat id in the admin text. `/menu`: project names and cabinet URLs. Bind: role sent; username, Telegram user id, and sometimes a display name **stored**, email **read and not sent** | Counsel: which of these flows the next Privacy version must name. Do not describe 6.1 as merely wider than the product notice |
| 6.2 sentence that an Art. 12 notice is sent before the transfer | States a procedure. It is **not** a record that a notice was filed. Art. 12 remains unfiled | Counsel on closed testing. Do not treat 6.2 as a receipt |
| 6.3 no other cross-border transfer | SMTP to a foreign mailbox is **LEGAL DETERMINATION REQUIRED**. Not decided here | Stream C written opinion |
| 5.6 Yandex mail infrastructure in the Russian Federation | Owner 2026-09-23: product is «Яндекс 360 для бизнеса», tariff «Минимальный», license model, contract exists. The Yandex legal entity on that contract is not established here. The Russian SMTP endpoint does not prove there is no later international delivery | Counsel: whether 5.6 can stay as written. Product confirmation is not that conclusion |
| 5.9 cites Art. 6 part 1 items 2 and 5 for moderation | Telegram moderation body is the channel line only. Which statutory ground applies is **not** decided in this note | Counsel, per purpose |
| 7.6 S3 copies deleted within 30 days, automatically and irreversibly | Lifecycle current expiration **30 days** and noncurrent **30 days** are **configured**. Object Lock default is COMPLIANCE **14 days**. `backup.sh` does not purge S3 while lock is on. `BACKUP_RETENTION_DAYS` is not that purge. Observed deletion is **UNVERIFIED**. 14-day lock and 30-day lifecycle are different controls, not a contradiction | Counsel wording. Do not state that every copy is gone at day 30 |

---

## ARTICLE 12 — TELEGRAM KEEP (DESTINATIONS UNVERIFIED)

**Direct contractual counterpart for Bot API:** Telegram Messenger Inc. (Bot Developer Terms).  

**Proven operator act (current 2026-09-30):** HTTPS calls to `api.telegram.org` (`sendMessage`) with minimized product notices: chat routing id, event title, project title, up to five file titles, section label and generic cabinet URL. Inbound-bot support content is not forwarded.

**Not proven as this operator’s Art. 12 destination countries:** BVI; UAE. Privacy §8.2 describes Telegram’s **own** sharing with group companies. That is not, by itself, a finding that VIZIUM transfers PD **to** those states.

| Field | Status |
|---|---|
| Full legal name of the Bot API recipient | Telegram Messenger Inc. (public TOS) — confirm in the Art. 12 part 5 reply |
| Country / jurisdiction of Telegram Messenger Inc. | **UNVERIFIED** |
| Postal address | **UNVERIFIED** |
| Phone / email required by ст. 12 ч. 5 п. 3 | **UNVERIFIED**. Check 2026-09-23: no part 5 mailbox. `abuse@`, `dmca@` and `security@` are other purposes. Channel status `POSSIBLE CHANNEL — COUNSEL REVIEW` (`@EURegulation`). Not a part 5 reply |
| Countries where Bot API PD may be stored/processed/onward-transferred | **UNVERIFIED** |
| Applicable foreign PD law for those countries | **UNVERIFIED** |
| Protection measures and termination/deletion conditions | **UNVERIFIED** as operator-obtained ч. 5 п. 1 material (public privacy is not the ч. 5 reply) |

**Art. 12 ч. 4 п. 1** requires the **date and number of the Article 22 notification previously sent** (`дата и номер уведомления о намерении осуществлять обработку персональных данных, ранее направленного … в соответствии со статьёй 22`).

That is **not**:

- the eventual **registry entry number** of the operator in the RKN register (ст. 22 ч. 4 — появляется после внесения), and  
- not a reason to wait for register publication unless the **live portal** itself demands that extra number.

After Art. 22 is **submitted**, record the portal’s acknowledgement / notification **date and number**. Do not invent them. Use those values on the Art. 12 form.

**Timing (ч. 9 / ч. 6 / ч. 10 / ч. 11):** do **not** apply ч. 11 (unlisted-state wait) to BVI/UAE until those states are established as **this operator’s** destinations. Once destination countries are obtained from Telegram:

- if a destination **is** on Приказ РКН 05.08.2022 № 128 → after sending Art. 12, transfer **may** continue under **ч. 10** until a ban/limit;  
- if a destination is **not** on that list → **ч. 11**: do not begin/continue transfer to that state until the **ч. 9** review period expires (RKN 10 working days from receipt; clock pauses if RKN asks under **ч. 6**). **ч. 6** is the operator’s 10-working-day response to an RKN request — a different clock.

The Art. 12 information request is prepared below. **Do not send it from this agent.**

---

## TWO DATES — DO NOT COLLAPSE THEM

Read-only check on 2026-09-23, no row changed. Earliest profile row:

`MIN(public.profiles.created_at) = 2026-01-02 14:51:41.186241+00`

That row is a **non-operator** account (slot 1 below), classed SYNTHETIC on the owner’s confirmation, not by reading field values. It is not proposed for the Article 22 start-date field. The operator’s account was created `2026-02-02 17:12:40.22003+00`. **Earliest confirmed technical date of real personal data:** `2026-02-02` (slot 2, OWNER_TEST). Slot 6 is later (`2026-05-19`). That technical date is not the legal start date and is not written into the form. A future public-launch date is not written there either. Counsel decides the form date.

The workflow `rkn-earliest-pd.yml` only returns `MIN(created_at)` for listed tables. This pass did not need to re-run it. The check does not cover every host journal, SMTP log, or Telegram history.

**Legally significant start of personal-data processing:** **not established.** Two real participants used their own data in closed testing. That does not choose the form date, and marriage does not decide it.

---

## PRE-PRODUCTION FACTS (OWNER 2026-09-23 + READ-ONLY CHECK)

Owner’s statement, recorded as fact, not as a legal conclusion:

1. Until now the service was used for development and closed testing.
2. There were no real external clients and no public users.
3. The operator’s own data was used as the test designer.
4. Разработчик/супруг самостоятельно использовал собственный email в закрытом тестировании. He took part himself, received access himself, and worked in the service as a test client.
5. Other names, phones, and user data were synthetic.
6. As far as the owner knows, data was not imported from an old client system, spreadsheet, mail, or messenger.
7. The operator is self-employed under the professional-income tax (НПД), not an individual entrepreneur.
8. Public commercial launch has not happened.

The spouse’s email is his own and was used by him. This pack does not call it synthetic, does not describe it as an unknown third party’s data, and does not print it.

Marriage is not treated as an exemption. 152-ФЗ ст. 1 ч. 2 п. 1 (ред. 26.07.2026) excludes processing by a natural person **only** for personal and family needs, if the subject’s rights are not violated. Closed testing of a service being built for later commercial use can be a different case. This pack does not apply the exception.

### Anonymized timeline

Live read-only, 2026-09-23. Nine `auth.users`, eight `profiles`. Slots follow `created_at` only. Classes were not assigned by role or date. Slot 6 is the only row whose auth mailbox and profile mailbox both matched one local identity by hash. The address was not printed, not written into git, and not stored in this file. Slots that did not match are SYNTHETIC because the owner stated there were no other real external clients and that the remaining user data were synthetic.

| Slot | Class | Auth created (UTC) | Profile created (UTC) | First consent_logs | First legal_log |
|---|---|---|---|---|---|
| 1 | SYNTHETIC | 2026-01-02 14:51:41 | 2026-01-02 14:51:41 | 2026-09-09 06:12:57 | none |
| 2 | OWNER_TEST | 2026-02-02 17:12:40 | 2026-02-02 17:13:02 | 2026-09-09 13:43:17 | 2026-02-02 20:12:40 |
| 3 | SYNTHETIC | 2026-04-14 06:30:45 | 2026-04-14 06:30:45 | none | 2026-04-14 06:31:21 |
| 4 | SYNTHETIC | 2026-05-06 02:16:11 | 2026-05-06 02:16:11 | none | none |
| 5 | SYNTHETIC | 2026-05-06 02:18:03 | 2026-05-06 02:18:03 | none | none |
| 6 | DEVELOPER_SPOUSE_TEST | 2026-05-19 12:02:01 | 2026-05-19 12:02:01 | 2026-09-09 06:10:11 | 2026-05-19 12:02:36 |
| 7 | SYNTHETIC | 2026-05-19 14:47:38 | 2026-05-19 14:47:38 | none | none |
| 8 | SYNTHETIC | 2026-09-02 14:41:25 | no profile | none | none |
| 9 | SYNTHETIC | 2026-09-05 15:41:35 | 2026-09-05 15:43:32 | none | none |

No slot is AMBIGUOUS after that match plus the owner’s statement. `legal_log.accepted_at` for the operator is `2026-02-02 20:12:40` with no time zone in the column display. It is three hours after the UTC auth timestamp, the same clock instant if that column was stored as Moscow time. This pack does not treat it as a second, later event.

### What the check confirms and what it does not

Consistent with closed testing: 9 accounts, 6 projects, 37 files, 23 project messages, 32 support messages, 2 guest-support sessions, 0 invites, 0 organizations. No two accounts share a creation minute. One second contains 4 files. User files were not opened. Field values were not read for the classification.

The earliest database row is slot 1, **2026-01-02**, classed SYNTHETIC on the owner’s statement. It is not the operator and it is not the spouse. OWNER_TEST is **2026-02-02**. DEVELOPER_SPOUSE_TEST is **2026-05-19**. Public commercial launch has not happened, on the owner’s statement.

Processing of real personal data is **not** denied. The Article 22 date stays blank.

### Counsel note (no personal data)

Отдельный текст для передачи юристу. Это не подача и не юридическое заключение. ФИО, ИНН, адрес, телефон и идентификаторы учётных записей в этот раздел не включены. План запуска по-прежнему кратко говорит о четырёх вопросах даты; полный перечень вопросов — ниже.

Проверено 2026-09-23. Действующая редакция 152-ФЗ — от 26.07.2026 (Федеральный закон от 26.07.2026 № 265-ФЗ, вступил в силу со дня опубликования, кроме его статьи 2). Статья 2 закона № 265-ФЗ меняет закон о статусе столицы Российской Федерации и вступает в силу 1 сентября 2027 года; здесь она не применяется. Проект перечня адекватных стран от 31.07.2026 — не действующий акт. Перечень, на который опирается пакет, — Приказ РКН от 05.08.2022 № 128. Ограничение: сверка по тексту с пометкой «ред. от 26.07.2026» и по карточке закона № 265-ФЗ; это не заверенная распечатка по каждой статье.

#### Статус оператора и запуска

- Оператор — физическое лицо, плательщик НПД.
- Статус ИП не заявлен. ОГРНИП не заявлен и в форму не подставляется.
- Публичный коммерческий запуск не состоялся.
- Сервис использовался в закрытой разработке и тестировании.
- Реальных участников двое: владелица и разработчик/супруг. Оба использовали собственные данные. Разработчик/супруг работал как тестовый клиент. Данные владелицы использовались как данные тестового дизайнера.
- Остальные семь учётных записей владелец классифицировал как синтетические. Класс не выводился из значений полей.
- Реальных внешних клиентов не было. Массовый импорт клиентской базы не установлен: приглашений в проекты — 0.
- Статус супруга сам по себе не рассматривается в этом пакете как исключение из закона.

#### Техническая шкала

Ни одна дата ниже не выбрана датой для уведомления по статье 22. Будущая дата публичного запуска вместо фактической даты не подставляется.

| Дата | Что это | Чем не является |
|---|---|---|
| `2026-01-02` | Самая ранняя техническая строка. Класс SYNTHETIC по подтверждению владельца | Не дата статьи 22 |
| `2026-02-02` | Первая подтверждённая техническая дата данных владелицы | Не дата статьи 22 |
| `2026-05-19` | Данные разработчика/супруга | Не дата статьи 22 |

Норма, к которой относится вопрос 2 ниже, и только как текст закона, не как вывод: 152-ФЗ ст. 1 ч. 2 п. 1 (ред. 26.07.2026) — закон не распространяется на обработку физическими лицами исключительно для личных и семейных нужд, если не нарушаются права субъектов.

#### Вопросы по статье 22

Просим письменный ответ:

1. Считается ли закрытое pre-production тестирование началом обработки для уведомления по статье 22?
2. Применимо ли исключение исключительно личных и семейных нужд, если одновременно разрабатывался будущий коммерческий сервис?
3. Если исключение неприменимо, какую подтверждённую дату указать?
4. Нужно ли отдельно описать закрытое тестирование и дату публичного запуска?
5. Как корректно указать статус физического лица — плательщика НПД? В черновике формы тип оператора отмечен как «физическое лицо»; налоговый статус в тип портала не вписан. Это описание черновика, не вывод.
6. Какие основания статьи 6 применимы к каждой цели обработки? Черновик формы для большинства целей указывает пункты 1 и 5 части 1. Пункт 2 в этом черновике для этих целей не выбран. Текущая Privacy 5.9 ссылается на пункты 2 и 5 для модерации. Какое основание верно для каждой цели, решает юрист.
7. В каких случаях после подачи потребуется уведомление об изменениях по статье 22 части 7?

#### Telegram и статья 12

Фактическая модель. Это не вывод о том, что часть 10 или часть 11 применима.

- Telegram остаётся в продукте. Отключение не предлагается.
- Уведомления продукта могут содержать заголовок, короткий текст, ссылку в кабинет и идентификатор проекта в этой ссылке.
- Входящий бот читает текст сообщения и подпись к медиа, определяет вид вложения и пересылает медиа администраторам через `copyMessage`. Имя файла кодом отдельно не читается; исходное сообщение Telegram при копировании может уйти целиком.
- Команда `/menu` может передать названия проектов и ссылки в кабинет.
- Используются идентификаторы чата и пользователя Telegram и сведения привязки аккаунта.
- В профиле могут сохраняться идентификатор пользователя Telegram, username и иногда отображаемое имя. Адрес электронной почты при привязке читается, чтобы решить, пусто ли имя, и в текст Telegram не отправляется.
- Запрос получателю по части 5 статьи 12 подготовлен в `TELEGRAM_ART12_INFO_REQUEST.md` и не отправлен. Статус канала на 2026-09-23: `POSSIBLE CHANNEL — COUNSEL REVIEW`. Подтверждённого канала для этого запроса нет.
- Страна и контактные данные получателя, страны обработки и меры защиты не подтверждены.
- BVI и UAE нельзя подставлять как страны назначения этого оператора без доказательства. Упоминание группы компаний в публичной политике Telegram — не такой список.

Просим письменный ответ:

1. Имела ли место трансграничная передача во время закрытого тестирования?
2. Какой порядок применим после получения ответа Telegram?
3. Как выбирать между частями 10 и 11 статьи 12? Выбор в этом пакете не сделан.
4. Что делать, если Telegram не ответит или даст неполный ответ?
5. Можно ли продолжать тестирование Telegram до подачи уведомления?
6. Какие потоки Telegram и категории данных должны быть отражены в Privacy и в уведомлениях? Отдельные потоки: уведомления продукта; входящий бот; `/menu`; идентификаторы чата; данные привязки.
7. Нужно ли до этого решения полностью блокировать сценарии P16 и N12 authenticated regression? Сейчас они помечены BLOCKED и не считаются пройденными.
8. Допустим ли официальный бот @EURegulation для направления этого запроса? Если нет, какой способ направления считать достаточным? Первичные страницы не называют канал именно для статьи 12 части 5. Отправка до ответа остаётся заблокированной.

#### SMTP

Статус: `PROVIDER AND PRODUCT CONFIRMED; CONTRACT EXISTS; LEGAL SMTP CLASSIFICATION PENDING COUNSEL`. Это не вывод о трансграничной передаче. Поток C открыт до письменного заключения юриста. Письма в этой проверке не отправлялись.

Read-only 2026-09-23. Секреты, полный адрес отправителя и адреса получателей не записывались.

- Соединение открывают два компонента на VPS, не встроенный почтовый сервер. GoTrue в контейнере `supabase-auth` отправляет код входа. Edge Function `invite-client`, функция `sendInviteEmail`, отправляет приглашение через nodemailer.
- Оба используют hostname `smtp.yandex.ru`, порт 587, аутентификация включена. Значения логина и пароля не читались в отчёт.
- Домен отправителя: `vizium-space.ru`. Отображаемое имя: «Пространство ВИЗИУМ».
- `invite-client` при порте не 465 ставит `requireTLS`. Наблюдение без письма: STARTTLS на `smtp.yandex.ru:587` завершился TLS 1.3. Сертификат: `CN=smtp.yandex.ru`, `O=YANDEX LLC`, `L=Moscow`, `C=RU`. Это сведения сертификата endpoint, не место хранения письма после принятия и не название тарифа.
- Подтверждение владельца 2026-09-23, без номера договора, чека, суммы и платёжных реквизитов: открыт кабинет организации Яндекс 360; домен подключён и подтверждён; тариф «Минимальный»; в платёжном документе назначение указано как предоставление прав использования сервиса «Яндекс 360 для бизнеса» и лицензионное вознаграждение за отчётный период; договор существует; плательщик — физическое лицо; закрывающих документов в кабинете сейчас нет. Отсутствие закрывающих документов здесь не интерпретируется. Точное юридическое лицо Яндекса по договору этим подтверждением не установлено.
- MX домена: `10 mx.yandex.net`. SPF: `v=spf1 include:_spf.yandex.net ~all`. DKIM: селектор `mail`, RSA, публичный ключ опубликован, приватный ключ не снимался. DMARC: `p=quarantine`, `pct=25`, `adkim=s`, `aspf=s`. MTA-STS и TLS-RPT: записей нет. Это проверка DNS, не юридический вывод и не отдельный blocker.
- Российский SMTP endpoint не доказывает, что дальше письмо не уйдёт на иностранный сервер получателя. Страну конечного почтового сервера система оператора по этой конфигурации не определяет.

Сценарии, при которых сервис сам инициирует письмо:

| Сценарий | Статус | Инициатор | Что попадает в письмо | Ошибка и повторы |
|---|---|---|---|---|
| Код входа, регистрация и вход | Есть | `Auth.tsx` → `sendOtpWithCaptcha` → `otp-captcha` → GoTrue `POST /otp` | Адрес получателя; шестизначный код `{{ .Token }}` в `supabase/templates/otp.html`. Имени, названия проекта и UUID в шаблоне нет | Один запрос. При ошибке общее сообщение без текста SMTP. Лимиты GoTrue: не чаще 60 с, не больше 15 писем в час на адрес. Журнал и срок хранения **UNVERIFIED** |
| Приглашение в проект | Есть | `inviteClientToProject` в `services/dataService.ts` → `sendInviteEmail` | Адрес получателя, имя дизайнера, название проекта, адрес сайта. Кода и UUID проекта в тексте нет | Один `sendMail`. При ошибке HTTP 500 `invite_failed`. Повтора в функции нет. Журнал контейнера хранит текст ошибки, не тело письма. Срок хранения **UNVERIFIED** |
| Magic link | NOT PRESENT как действие пользователя | Шаблон GoTrue подключён, публичный `/auth/v1/magiclink` закрыт Envoy | — | — |
| Восстановление доступа отдельным письмом | NOT PRESENT | Публичный `/auth/v1/recover` закрыт Envoy. Отдельного вызова в интерфейсе нет | — | — |
| Смена email | NOT PRESENT | Вызова и отдельного шаблона нет | — | — |
| Подтверждение email отдельно от кода входа | NOT PRESENT | Тот же OTP-шаблон используется для кода входа | — | — |
| Административные и продуктовые письма, кроме приглашения | NOT PRESENT | Уведомления продукта идут в Telegram, не в SMTP | — | — |
| Письмо об удалении аккаунта или студии | NOT PRESENT | `terminate-own-account` почту не отправляет | — | — |
| Cron или другая Edge Function с почтой | NOT PRESENT | Кроме `otp-captcha` и `invite-client` вызовов SMTP нет | — | — |

Маршрут: человек вводит адрес в `Auth.tsx` или в поле клиента проекта. Адрес проекта сохраняется в `projects.client_email`. Код входа уходит из GoTrue на VPS в Москве на `smtp.yandex.ru`. Что провайдер делает после принятия письма, **UNVERIFIED**.

Просим письменный ответ:

1. Является ли доставка писем на иностранные почтовые ящики трансграничной передачей этого оператора?
2. Имеет ли значение российский hostname `smtp.yandex.ru`, MX или сертификат endpoint?
3. Требуется ли отдельное уведомление по статье 12?
4. Какие сведения о SMTP должны войти в Privacy и в уведомление по статье 22? Можно ли оставить пункт 5.6 при подтверждённом продукте «Яндекс 360 для бизнеса», если юридическое лицо Яндекса по договору здесь не установлено?
5. Какие SMTP-сценарии допустимы до письменного заключения? Сценарий P17 сейчас BLOCKED. Вход по одноразовому коду на почту владелицы — отдельная проверка аутентификации, не тест доставки SMTP за пределы этого случая.

Продукт и тариф владелец уже назвал. Подтверждение продукта не доказывает отсутствие дальнейшей международной доставки.

#### S3 и сроки хранения

Подтверждено чтением конфигурации 2026-09-23. Объекты не открывались и не удалялись.

- Поставщик: Timeweb. Регион: `ru-1`.
- Versioning включён.
- Object Lock: режим COMPLIANCE, 14 дней. Это запрет удаления версии в течение этого срока, не срок уничтожения.
- Lifecycle текущих версий: 30 дней.
- Lifecycle noncurrent versions: 30 дней.
- Фактическое исполнение удаления не подтверждено.
- `backup.sh` не выполняет удаление в S3, пока Object Lock включён.
- Нельзя гарантировать, что все версии и маркеры удаления исчезают ровно через 30 дней.

Просим предложить формулировку срока хранения резервных копий для следующей редакции Privacy без гарантии, которой факты не подтверждают. Текущий пункт 7.6 эту гарантию содержит; текст Privacy в этой задаче не меняется.

#### Ожидаемый письменный результат

Просим заключение, в котором отдельно закрыты пункты:

- [ ] юридическая дата статьи 22;
- [ ] статус оператора (физическое лицо, плательщик НПД, без заявленного ИП и ОГРНИП);
- [ ] основания статьи 6 по каждой цели;
- [ ] Telegram: был ли факт передачи; порядок статьи 12; как выбрать часть 10 или 11; действия при отсутствии или неполноте ответа;
- [ ] SMTP: квалификация и допустимые сценарии до заключения;
- [ ] формулировка хранения резервных копий;
- [ ] состав новых версий Privacy, Terms и согласий;
- [ ] порядок статьи 22 части 7.

### Still open

Whether a contract or an order for the development work existed was not stated. Postal address and phone for the form are still missing. No further identification question: the spouse account is slot 6.

### Possible later cleanup of synthetic accounts — do not run

Not started. No delete, no production change. Only after the timeline above stays on record and counsel has answered the start-date question:

1. Freeze the anonymized slot list and a read-only count snapshot before any removal.
2. Remove only SYNTHETIC slots. Keep slot 2 (OWNER_TEST) and slot 6 (DEVELOPER_SPOUSE_TEST).
3. Do not delete `consent_logs` as a casual follow-up. The table is append-only in the database (mutation raises an exception). Any exception needs its own legal decision.
4. Keep `legal_log` and other legally significant journals for the retention already described in this pack (at least three years where the law requires it). Deleting a test login does not erase those rows.
5. Encrypted backups in Timeweb S3 stay under Object Lock for 14 days. A live-table delete does not clear those copies on the same day.
6. SMTP, Telegram, and host journals are outside this table list. A database delete does not clear them.

---

## OWNER QUESTIONS ALREADY ANSWERED

Already confirmed and not asked again: Telegram stays; Article 22 is not filed; operator name, INN, and email; site; database in Moscow, MSK-1; self-employed, not an ИП; closed testing; no external clients; no public launch; the spouse himself used his own email and worked as a test client; other user data were synthetic; slot 6 is that spouse account.

---

## UNFILLED ITEMS

| Unknown | Who confirms | Evidence needed | What waits on the answer |
|---|---|---|---|
| Postal address | Owner | The address the operator will publish on the notification. Not a guess from the INN | Article 22 operator header |
| Phone | Owner | The contact number for the responsible person | Article 22 responsible-person block |
| Whether she is also an ИП, and any OGRNIP | Owner, 2026-09-23 | She is self-employed under НПД and is not an ИП. OGRNIP stays empty | Portal type «физическое лицо». Closed as a fact |
| Legally significant processing start date | Counsel | The Article 22 questions in the counsel note. Not automatically 2026-01-02, not automatically 2026-02-02 or 2026-05-19, and not the future public launch | The Article 22 start-date field |
| Which account is the developer/spouse | Local hash comparison, 2026-09-23 | One non-owner slot matched on both mailbox fields: slot 6. Address not stored | Closed. Later cleanup keeps slot 6 |
| Signature and the date the notification is actually sent | Owner, at filing | The signed form / portal acknowledgement | Exists only when she files. Do not invent |
| Article 22 notification date and number | The RKN portal, after she files | The acknowledgement of the **notification previously sent** (ст. 12 ч. 4 п. 1). Not the later register-entry number | Article 12 cannot be filed before this exists |
| Telegram Messenger Inc. country, postal address, phone, email | Telegram, in a reply to the prepared part 5 request | Written reply. Public pages name the company and state that it is outside the EEA. They do not give country, address, phone, or a part 5 email. Checked 2026-09-23 | Article 12 recipient block. Do not infer them |
| Countries where Bot API data may be stored, processed, or sent onward | Telegram’s reply | The same reply. Privacy §8.2 group companies in BVI/Dubai are Telegram’s own onward sharing, not this operator’s proven destinations | Article 12 country list. ч. 10 vs ч. 11 is applied only after those countries are known, against Приказ РКН № 128 (in force; draft of 31.07.2026 is not) |
| Foreign personal-data law, protection measures, termination/deletion | Telegram’s reply | ст. 12 ч. 5 п. 1–2. Public privacy text is not that reply | Article 12 filing |
| Yandex product for this domain | Owner, 2026-09-23 | «Яндекс 360 для бизнеса», tariff «Минимальный», license model, contract exists. Yandex legal entity on the contract is not established in this confirmation. Status `PROVIDER AND PRODUCT CONFIRMED; CONTRACT EXISTS; LEGAL SMTP CLASSIFICATION PENDING COUNSEL` | Counsel classification of stream C. Not an Article 22 form row |
| Acceptable way to send the Article 12 part 5 request | Counsel | Primary pages do not name a channel for this request. Nearest official privacy contact is @EURegulation, under the GDPR FAQ item. Status `POSSIBLE CHANNEL — COUNSEL REVIEW` | Sending stays blocked until counsel names an acceptable method |
| Whether delivery to a foreign mailbox is an Article 12 transfer by this operator | Counsel | A determination under ст. 12. Sender MX in Russia does not decide it | Whether a separate Article 12 notice is required for email. Do not mark cross-border «нет» |
| Timeweb / Yandex contract numbers and dates | Owner | The contracts. Not required by Приложение № 1 | Dossier only |

---

## TELEGRAM ARTICLE 12 INFORMATION REQUEST — DO NOT SEND AUTONOMOUSLY

Channel status 2026-09-23: `POSSIBLE CHANNEL — COUNSEL REVIEW`. Not confirmed for this request. Do not send via Ask a Question, the login support form, abuse, copyright, or security contacts unless counsel expressly names one of them. Details: [`TELEGRAM_ART12_INFO_REQUEST.md`](TELEGRAM_ART12_INFO_REQUEST.md).

### Russian

Тема: Запрос сведений по части 5 статьи 12 Федерального закона № 152-ФЗ (Bot API)

Уважаемые представители Telegram Messenger Inc.,

Оператор персональных данных — физическое лицо Козловская Виолетта Сергеевна (ИНН 165710273891), сервис «Пространство ВИЗИУМ» (https://vizium-space.ru), — использует Telegram Bot API для добровольных уведомлений пользователей и обращений в поддержку.

В соответствии с частью 5 статьи 12 Федерального закона Российской Федерации от 27.07.2006 № 152-ФЗ «О персональных данных» оператор до подачи уведомления о трансграничной передаче обязан получить сведения у иностранного лица, которому передаются персональные данные.

Просим предоставить для уведомления уполномоченного органа Российской Федерации (Роскомнадзор):

1. Полное наименование юридического лица — получателя данных, поступающих через Telegram Bot API.  
2. Страну / юрисдикцию учреждения этого лица.  
3. Почтовый адрес.  
4. Контактный телефон и адрес электронной почты.  
5. Перечень иностранных государств, на территории которых персональные данные, направляемые оператором через Bot API (`sendMessage`, `copyMessage` и связанные методы), могут обрабатываться, храниться либо далее передаваться.  
6. Сведения о мерах защиты передаваемых персональных данных.  
7. Условия прекращения обработки и удаления (уничтожения) таких данных.  
8. Сведения о правовом регулировании в области персональных данных в соответствующих государствах (если эти государства не включены в перечень государств с адекватной защитой, утверждаемый Роскомнадзором).

Запрос связан исключительно с исполнением обязанности российского оператора по статье 12 152-ФЗ. Мы не просим изменить работу Bot API и не отказываемся от интеграции.

Контакт оператора: violettamoshkova@yandex.ru

С уважением,  
Козловская Виолетта Сергеевна

### English

Subject: Request for information under Article 12(5) of Russian Federal Law No. 152-FZ (Telegram Bot API)

Dear Telegram Messenger Inc.,

The personal-data operator Kozlovskaya Violetta Sergeevna (INN 165710273891), operating the service “Prostranstvo VIZIUM” (https://vizium-space.ru), uses the Telegram Bot API for optional user notifications and support messages.

Under part 5 of Article 12 of Federal Law No. 152-FZ of 27 July 2006 “On Personal Data” (Russian Federation), before filing a cross-border transfer notification the operator must obtain specified information from the foreign recipient.

Please provide the following for a notification to the authorized Russian authority (Roskomnadzor):

1. Full legal name of the entity that receives personal data submitted through the Telegram Bot API.  
2. Country / jurisdiction of incorporation of that entity.  
3. Postal address.  
4. Contact telephone number and email address.  
5. The countries in which personal data we submit through the Bot API (`sendMessage`, `copyMessage` and related methods) may be processed, stored, or further transferred.  
6. Measures taken to protect the transferred personal data.  
7. Conditions for termination of processing and deletion/destruction of such data.  
8. Information on the personal-data laws applicable in those jurisdictions (required where a destination is not on the Russian adequacy list).

This request is solely to meet a Russian operator’s statutory Article 12 duty. We are not asking Telegram to change Bot API behaviour or to discontinue the integration.

Operator contact: violettamoshkova@yandex.ru

Yours sincerely,  
Kozlovskaya Violetta Sergeevna

---

## SEQUENCE (DO NOT SUBMIT NOW)

These can proceed **in parallel** with preparing Article 22. None of them is a filing:

- Owner still supplies postal address and phone. ИП status is answered: not an ИП. The spouse account is slot 6. Counsel has the written-opinion checklist in the counsel note.
- The Article 12 part 5 letter in [`TELEGRAM_ART12_INFO_REQUEST.md`](TELEGRAM_ART12_INFO_REQUEST.md) may be sent by the owner when she chooses. This document pass does **not** send it.
- Counsel can determine the SMTP / foreign-mailbox question. Do not wait to start that until after Article 22, and do not treat it as already answered.

Article 22 is filed by the owner when the form fields she must supply are filled, including the **legal** start date once she has established it. Do not file from this agent.

Article 12 is a **later** filing. 152-ФЗ ст. 12 (ред. 26.07.2026, https://www.consultant.ru/document/cons_doc_LAW_61801/e4ebbe1780de623c7cf32a59ca82a7bb523a25dd/):

- ч. 3: the cross-border notice is separate from the Article 22 notice and is sent before the transfer activity begins.
- ч. 4 п. 1: the notice must contain the **date and number of the Article 22 notification previously sent**.
- ч. 5: before filing, the operator must obtain from the foreign recipient the protection/termination information, the foreign law where the destination is not on the adequacy list, and the recipient’s name, phones, postal addresses, and emails.

So Article 12 is not filed until both exist: that Article 22 notification’s date and number, and the part 5 reply. ч. 10 or ч. 11 is chosen only for countries the reply actually establishes, compared with Приказ РКН от 05.08.2022 № 128 (http://publication.pravo.gov.ru/Document/View/0001202209200008). ч. 9 is RKN’s review clock. ч. 6 is the operator’s clock if RKN asks for more papers. Limitation: on 2026-09-23 the edition in force was checked again. 152-ФЗ ред. 26.07.2026 is the text used. Article 2 of Federal Law No. 265-FZ of 26.07.2026 amends the law on the status of the capital of the Russian Federation, not 152-FZ and not the family-needs clause. It takes effect on 1 September 2027 and is not applied. Article 1 of that law, the Article 12 amendments, is in force. The draft adequacy list of 31.07.2026 is not in force.

New legal-document versions come after those facts are fixed. Accepted versions stay immutable. Authenticated regression (`F-LAUNCH-006`) remains a separate blocker.

---

## LAUNCH BLOCKERS

1. Article 22 CONFIRMED NOT FILED.  
2. Article 12 Telegram KEEP incomplete (recipient/destination **UNVERIFIED**; ч. 5 not obtained; not filed).  
3. SMTP / foreign-mailbox legal determination required.  
4. Legal documents not yet new-versioned.  
5. Authenticated regression incomplete.  
6. Legally significant processing-start date is **not established**. Earliest confirmed technical date of real data is `2026-02-02` (slot 2, OWNER_TEST), not a legal conclusion and not a form value. Slot 6 is DEVELOPER_SPOUSE_TEST (`2026-05-19`). Slot 1 (`2026-01-02`) is SYNTHETIC on the owner’s confirmation, not a field-value analysis, and is not proposed for the form. Spouse status is not an exemption. Counsel answers the written-opinion checklist in the counsel note.

GitHub, npm, Docker Hub, Let's Encrypt, Timeweb DNS, Zabbix: **not** blockers.

**Verdict: NO-GO.** Telegram remains KEEP. Nothing submitted to RKN.
