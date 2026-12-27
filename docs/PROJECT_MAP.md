# Пространство ВИЗИУМ — карта проекта

Актуальность: 9 сентября 2026 года. Основа: локальный коммит `27898e7`, включающий `origin/main` (`c4eb20a`) и локальную работу с капчей, резервным копированием и GitFlic.

Это постоянный технический контекст для дальнейшей разработки. Код при расхождении имеет приоритет. Проверена структура репозитория, подробно разобраны ключевые пользовательские потоки и серверные механизмы; каждый из 176 файлов индексированной области перечислен в [source-index.json](audit/source-index.json). Индексация не означает построчное ревью каждого файла. Состояние работающего VPS, реальные RLS-политики, секреты, задания systemd и данные пользователей в рамках этого разбора не проверялись.

Связанные документы: [находки аудита](AUDIT_2026-09-09.md), [индекс исходников](audit/source-index.json).

## 1. Для чего нужен сервис

ВИЗИУМ — совместный кабинет дизайнера интерьера и заказчика. Центр продукта — конкретный объект ремонта/дизайн-проект: адрес, площадь, описание, участники, документы, визуализации, решения клиента и переписка. Дизайнер ведёт работу и выкладывает результаты, клиент даёт исходные данные и обратную связь, администратор обслуживает платформу и модерирует.

Помимо пары «дизайнер — клиент», реализован слой студии: организация, директор, ведущие дизайнеры, сотрудники, приглашения и наборы прав. Его интеграция с проектами пока неполна — см. аудит.

В изученном основном приложении не обнаружен работающий модуль оплаты/подписок или сервер генерации дизайна. `services/geminiService.ts` — заглушка отключённой AI-функции. «Комплектация» — этап материалов проекта, а не интернет-магазин с оформлением заказа.

## 2. Как приложение собрано

- React 18.2 + TypeScript; Vite собирает SPA, Tailwind CSS 4 подключён плагином `@tailwindcss/vite`.
- Вход: `index.html` → `index.tsx` → `App.tsx`. В `index.tsx` включён `React.StrictMode`.
- `App.tsx` держит пользователя, подписку на авторизацию, онбординг, модальные окна профиля/поддержки, проверку актуальности согласий и выбирает кабинет.
- `HashRouter`: маршруты находятся после `#`, поэтому серверу не нужен отдельный маршрут для каждого проекта.
- Публичные маршруты, отдельные от welcome: `/terms`, `/privacy`, `/personal-data-consent`, `/data-transfer-consent`, `/marketing-consent`, `/accept-invite/:token`. `/preview-brief` включён только в режиме разработки. Остальные адреса проходят через `AppContent`.
- Кабинеты сами интерпретируют `/project/{id}`; рабочая вкладка передаётся через `?tab=...` внутри hash-маршрута.
- Рабочий код находится **в корне**, `components/`, `services/`, `data/`. Старая неиспользуемая копия `src/` удалена 10.09.2026.
- Отдельного Express/Node API в основном приложении нет. Браузер обращается к Supabase SDK: Auth, PostgREST/RPC, Storage и Realtime. Доверенные операции вынесены в SQL и Supabase Edge Functions на Deno.
- Большинство данных проходит через `services/dataService.ts`, но это не единственная точка доступа: `orgService`, `activityLogService`, `fileDeletionService`, компоненты авторизации и другие модули тоже обращаются к Supabase.
- Общего Redux/Zustand-store нет. Используются локальные hooks, отдельные Map-кеши и небольшой модуль `uploadProgressStore.ts` для прогресса загрузки.
- Иконки — `lucide-react`, уведомления — `react-hot-toast`, работа с PDF — `pdfjs-dist` и `jspdf`.
- `index.css` содержит тему и общие стили; шрифты и изображения брифа лежат локально в `public/`. PDF-шрифты импортируются из `pdfjs-dist`.

## 3. Пользователи и права

Платформенная роль `UserRole` выбирает кабинет:

- `DESIGNER`: проекты, клиенты, сообщения, сотрудники студии при наличии полномочий; создание/ведение проекта, загрузка материалов, запросы удаления.
- `CLIENT`: назначенные проекты, бриф, переписка, комментарии и решения по материалам. **Это не кабинет только для чтения.**
- `ADMIN`: дизайнеры, клиенты, все проекты, поддержка, согласия, заявки на удаление и архивы; блокировка пользователей. В проектном чате администратор работает как модератор с чтением/удалением, а не как обычный собеседник.

Организационная роль `OrgRole` — отдельное измерение: `ORG_DIRECTOR`, `LEAD_DESIGNER`, `EMPLOYEE`, `CLIENT`. В профиле также есть `organizationId` и массив `permissions`.

`services/orgPermissions.ts` определяет `view:*`, `edit:*`, `request:delete`, `approve:deletion`, права на журнал и удаление. `PermissionMatrix.tsx` создаёт наборы прав. Однако наличие матрицы не означает, что все ограничения применяются в каждом экране и SQL-политике.

Действительная граница доступа — RLS и серверные функции. Проверки роли во фронтенде управляют интерфейсом и не заменяют серверную защиту.

## 4. Основные сценарии

### Вход и регистрация

Неавторизованный поток на production `06ce015` (2026-09-24). Welcome и форма входа живут в одном `AuthShell`; отдельного маршрута у welcome нет.

- Есть сессия → кабинет, без welcome.
- Обычный заход на `/` без сессии → welcome.
- Кнопка входа открывает существующую форму в том же shell. OTP, CAPTCHA и чекбоксы регистрации этим экраном не менялись.
- Ссылка на проект без сессии открывает auth и сохраняет hash, включая `?tab=`.
- Приглашение и правовые страницы остаются отдельными маршрутами и не проходят через welcome.

1. `components/Auth.tsx`: email, режим входа/регистрации, имя, роль и согласия при регистрации.
2. `services/otpCaptcha.ts` вызывает Edge Function `otp-captcha`: арифметическая проверка, honeypot, лимиты, затем запрос email OTP в GoTrue.
3. Пользователь вводит шестизначный код; `Auth.tsx` проверяет OTP через Supabase Auth.
4. `App.tsx` получает/создаёт `profiles`, нормализует роль через `safeRole.ts`, проверяет блокировку, загружает версии согласий.
5. Если не заполнены город/телефон, открывается `Onboarding.tsx`; затем соответствующий кабинет.
6. При регистрации `authService.registerLegalDocs` вызывает `generate-legal-docs` для записи согласий. Telegram о регистрации уходит через Edge `notify-registration`: браузер передаёт только `{}`. AFTER INSERT на `profiles` один раз фиксирует snapshot-цели в `registration_notify_targets` (admin broadcast + designer-client-joined по проектам на момент INSERT). Исторические профили без snapshot → 409. LOGIN этот endpoint не вызывает. Generic user-JWT SEND_NOTIFICATION для registration больше не используется.

`services/supabase.ts` берёт `VITE_SUPABASE_URL` и `VITE_SUPABASE_ANON_KEY` из env без hardcoded fallback. Dev/preview/build без этих переменных останавливается с ошибкой `Supabase configuration is missing`. Для `npm run dev` против production API нужен явный `VITE_ALLOW_PRODUCTION_BACKEND=true`. Production-сборка получает значения из GitHub Actions (`deploy-ui.yml` и `scripts/vps-frontend-anon-key.py`). Один browser-клиент хранит сессию в `localStorage` под стандартным ключом Supabase (`sb-<host>-auth-token`): закрытие вкладки или браузера её не завершает, истёкший access token обновляется refresh token. Если `localStorage` недоступен, сессия пишется только в `sessionStorage` этой вкладки, и форма входа показывает это. Значение ключа между хранилищами не копируется: неиспользуемая копия того же ключа удаляется. Явный «Выйти» вызывает `signOut({ scope: 'global' })` и удаляет только этот ключ и его PKCE verifier. Refresh-токены отзываются на всех устройствах. Блокировка и `session_is_active` по-прежнему режут доступ на сервере. Администратор после основного входа проходит `AdminMfaGate`: административные RLS/RPC требуют JWT `aal2`, а прямые административные обходы в Edge также проверяют AAL2. Service-only recovery удаляет TOTP-факторы и все сессии после внешней проверки личности.

`otpGuard.ts` — дополнительные браузерные задержки; серверные лимиты живут в Edge Function, SQL и `docker-compose.auth-hardening.yml`. В overlay указаны JWT 900 секунд и OTP 300 секунд; реальная конфигурация сервера требует отдельной сверки.

Приглашение сотрудника — отдельный поток `/accept-invite/:token`, с preview через RPC, паролем, регистрацией/входом и `accept_invite`. Он отличается от обычного входа по OTP.

### Создание и ведение проекта

`CreateProjectModal` → `dataService.createNewProject` → `projects`. Изначально сохраняются дизайнер и email клиента; `client_id` может отсутствовать. `invite-client` отправляет письмо по SMTP. Telegram о назначении уходит через Edge `notify-project-assigned`: браузер передаёт только `project_id`. Сервер резолвит получателя (предпочтительно `client_id`, иначе `client_email` → profile) и требует `assignment_notify_version > 0`. Исторические проекты после миграции остаются с version=0 и не порождают ретроспективных Telegram. Смена нормализованного email или `client_id` увеличивает версию на 1. SMTP и Telegram независимы.

`ProjectWorkspace.tsx` загружает объект, файлы и сообщения, открывает нужную вкладку, координирует загрузку, решения клиента, модальные окна и комнаты альбомов. `ProjectOverview` — информация об объекте, `ProjectTimeline` — отметки этапов. Telegram по завершению этапа уходит через Edge Function `notify-project-stage`: браузер передаёт только `project_id` и `stage_id`; сервер подтверждает, что `workflow_last_added_stage` совпадает с этим id и `workflow_notify_version > 0`. Повторное off→on отличает новая версия. Исторические проекты после миграции имеют version=0 / last_added=NULL и не порождают ретроспективных Telegram.

В `constants.tsx` **12 вкладок**: об объекте, замеры, анкета, договор, планировки, визуализации, чертежи, комплектация, итоговый проект, прочие файлы, журнал работы, связь с дизайнером.

Этапы работы в `ProjectTimeline.tsx`: замеры → анкета → договор → планировки → визуализации → чертежи → комплектация → итоговый проект → выполнено. Отметки хранятся в `workflow_completed`. При сохранении этапа проверяется версия проекта. Интерфейс обновляет отметку и запрашивает уведомление о завершении только после подтверждения записи. Местные копии отметок в браузере больше не используются.

`ProjectStatus`: NEW / IN_PROGRESS / APPROVAL / COMPLETED. В интерфейсе первые три в основном объединяются в «Активен». Не путать с решениями по отдельным файлам.

### Материалы и согласование

`FileUploader` принимает файлы; общий `s3Service.uploadObject` загружает их в карантин и вызывает `validate-storage-object`. Сервер читает весь объект, вычисляет SHA-256, проверяет сигнатуру и для ZIP/Office структуру контейнера. `FORMAT_VERIFIED` означает распознанный формат, `SCREENED` — отсечение активного/исполняемого содержимого у неизвестного формата; оба статуса прямо исключают антивирусный смысл. До одного из этих статусов объект не выдаётся участникам. Чат, анкета, обложки и зарегистрированная поддержка проходят тот же путь; гостевая поддержка выполняет эквивалентную проверку внутри `guest-support`. `dataService.uploadProjectFile` затем создаёт строку `files`, пишет событие и передаёт серверный хеш в `file-hash-tip`.

Лимит интерфейса — 70 МБ; миграция бакетов устанавливает 80 МиБ с запасом. Видео разрешено в «Прочих файлах». `uploadMime.ts` проверяет тип/расширения и часть сигнатур; серверные ограничения дополняют браузерную проверку.

`files` теперь остаётся стабильной карточкой материала. Неизменяемое содержимое хранится в `file_versions`: у каждой версии свой объект Storage, серверный SHA-256, статус проверки и состояние согласования. `current_version_id` указывает на последний черновик дизайнера, `review_version_id` — на версию, явно отправленную клиенту. Миграция создаёт для существующего файла одну запись «Базовая версия на момент перехода» и не придумывает прежнюю историю. `LEGACY` относится к проверке содержимого и не зависит от номера версии.

`VisualizationBoard` и `VisualizationViewer` используются для альбомов визуализаций, планировок и чертежей. Комнаты визуализаций хранятся в `visualization_rooms`, группы планировок — в `layout_rooms`, комнаты чертежей — в `drawing_rooms`. Ниже ширины `lg` фильтр комнат и решений открывается списком в столбец. От `lg` комнаты и решения остаются отдельными кнопками. Загрузка визуализаций требует выбранную комнату. Планировки и чертежи можно загрузить без комнаты; если комната выбрана, она записывается в файл. Просмотрщик объединяет материал, комментарии и решение.

У файла три независимых состояния:

- Согласование: `PENDING`, `APPROVED`, `REVISION`, `REJECTED` (`FileStatus`); сохраняются также legacy-поля `approval_status` и комментарии.
- Удаление: `ACTIVE`, `PENDING_DELETION` (`FileLifecycleStatus`).
- Историческое поле внешней репутационной проверки: `CLEAN`, `PENDING`, `REJECTED` (`scanStatus`). Текущий выпуск файлов контролируют отдельные статусы `FORMAT_VERIFIED`/`SCREENED`; ни один из них не означает антивирусное сканирование.

`FileVersionReviewPanel`, `FileCard`, `VisualizationViewer`, `updateFileStatus`, `file_comments` и `file_remarks` обслуживают обратную связь. Новая версия сначала является черновиком и становится действием клиента только после явной команды дизайнера «Отправить на согласование». Новый запрос помечает прежний ожидающий запрос заменённым; сервер отклоняет решение по уже заменённой версии. Окончательное согласование блокируется при открытых замечаниях к этой версии. Состояния замечаний меняются только через RPC с неизменяемой историей в `file_remark_events`; старые замечания не переносятся и не закрываются автоматически. `file_approval_events` фиксирует точную версию, объект и SHA-256, а PDF остаётся совместимым через прежнюю версию события решения. `RequiredActionCard` и `NotificationCenter` используют `useRequiredActions` и список `get_required_actions`. Ссылка из списка указывает на конкретную версию. Если версия недоступна, просмотрщик не подставляет другую. Черновики текста разделены по файлу и версии на время работы просмотрщика. После подтверждения `record_file_version_decision` обновляется список действий и вызывается `notify-file-decision`. Сбой уведомления не отменяет решение. Сценарии проверяет `scripts/confirmed-actions-selftest.mjs`.

### Бриф

`QuestionnaireTab` выбирает стандартную анкету или собственный файл дизайнера. Для стандартной анкеты `QuestionnaireWizard` хранит ответы, текущий шаг, завершает заполнение и формирует PDF в браузере. В режиме заполнения переход между разделами ждёт подтверждения записи ответов и целевого шага через `questionnaire_save_answers` с проверкой ревизии. Автосохранение срабатывает после 30 секунд без новых правок при наличии изменений. После ошибки ответы остаются в памяти открытой страницы до ручного повтора или ухода со страницы. Просмотр дизайнером не создаёт записей ответов. Изолированная проверка — `scripts/brief-save-selftest.mjs`.

- `data/briefBaseSteps.ts`: основные вопросы.
- `data/defaultQuestionnaire.ts`: типы помещений и шаблоны вопросов по комнатам.
- `data/briefAesthetics.ts`: стили, металлы, цветовые сочетания, пользовательские стилевые референсы.
- `components/brief/`: карточки выбора, образцы, PDF-визуалы и предпросмотр.
- `public/brief-styles/` и другие assets: иллюстрации.

В режиме собственной анкеты дизайнер загружает документ, клиент — файл ответа. Ответы стандартной анкеты хранятся как JSON, а не отдельная таблица на каждый вопрос.

### Общение и поддержка

`Chat.tsx` — общий интерфейс сообщений, вложений, голосовых сообщений, редактирования и удаления. `VoiceMessagePlayer` воспроизводит аудио. `voiceMessage.ts` записывает голос через MediaRecorder и загружает файл в Storage; расшифровка браузером не используется.

`messages` — переписка проекта; `support_messages` — поддержка пользователей и гостей, включая текстовые обращения из привязанного MAX-бота. Гость получает идентификатор в localStorage. `SupportChatModal` и кабинеты используют общий UI и разные сервисные методы. Unread входящих ответов поддержки для автора треда (designer/client) ставится через RPC `mark_own_support_admin_messages_read`; прямой UPDATE `support_messages` у роли пользователя на production закрыт RLS.

Realtime-подписки на сообщения проекта живут в `ProjectWorkspace` и в мессенджере `DesignerDashboard` только для открытого чата. Для DESIGNER дополнительно работает один глобальный INSERT-listener (`services/chatInboxStore.ts`): он не рендерит чужой chat, а обновляет unread/превью в списке «Сообщения» и бейдж «К проектам», если сообщение пришло в неактивный проект. Открытый чат по-прежнему дедуплицирует по `message.id`. Начальная выборка сообщений — последние 100.

### Аналитика кабинетов

Вкладка «Аналитика» в `DesignerDashboard` показывает только проекты самого дизайнера или его студии; в `AdminDashboard` — агрегаты сервиса. UI находится в `components/analytics/WorkspaceAnalytics.tsx`, типизированный вызов — в `services/analyticsService.ts`. Источник данных — `get_workspace_analytics()`: `SECURITY DEFINER` RPC с фиксированным `search_path`, явной проверкой роли и области доступа. В браузер возвращаются счётчики, этапы, динамика и ограниченные проектные/командные сводки без email, телефонов и адресов. У `anon` EXECUTE отозван, роль CLIENT отклоняется.

Публичная статистика стартовой страницы собирается без сторонних счётчиков: `WelcomeScreen` вызывает `services/publicSiteAnalytics.ts`, а RPC `record_public_site_event` увеличивает только суточные агрегаты `public_site_daily_stats` по московской дате. Таблица не содержит строк событий, IP-адресов, user-agent, referrer, visitor/session ID или других идентификаторов. Считаются открытия страницы и нажатия «Начать работу»; поэтому показатель открытий не равен числу уникальных людей. В MAX только роль ADMIN видит кнопку «Статистика сайта» и команду `/stats`; бот добавляет к агрегатам количество регистраций из `profiles`.

`chatModeration.ts` и миграция `20260909060000_*` задают фильтрацию/пометки, окно редактирования 3 минуты, ограничение текста 4000 символов и 20 сообщений в минуту. Сервер записывает `moderation_alerts` (`telegram_event_version`: исторические 0, новые 1). Telegram модерации — узкий Edge `notify-chat-moderation` (`{ message_id }`); pg_net/generic SQL HTTP снят. Это правила/словарь, не AI-модерация.

### Организации и сотрудники

`EmployeesPanel`, `InviteEmployeeModal`, `PermissionMatrix`, `AcceptInvitePage` → `orgService.ts` → `organizations`, `invites`, `profiles` и RPC. Create/resend приглашений — только `send_organization_invite` / `resend_organization_invite` (authenticated INSERT/UPDATE `invites` отозваны; DELETE/revoke и column SELECT остаются). Браузер считает SHA-256 и передаёт только `token_hash`; raw token остаётся локально для ссылки. Copy после reload делает rotate и пишет новый marked `SEND_ORG_INVITE`. `accept_invite` и пара триггеров на `profiles` (BEFORE consume, AFTER marked log) создают один marked `ACCEPT_INVITE` (`telegram_event_version: 1`, snapshot `telegram_recipient_user_id` + `studio_name`). Telegram create/invite: `notify-studio-created` (`{ organization_id }`), `notify-studio-invite-sent` (`{ event_id }`), `notify-studio-invite-accepted` (`{}`); entity = `activity_logs.id`. Удаление студии (Wave 4C2): `request_organization_deletion` / `cancel_organization_deletion` / `finalize_organization_deletion` пишут marked `REQUEST_ORG_DELETE` / `CANCEL_ORG_DELETE` / `FINALIZE_ORG_DELETE` только на реальном переходе; браузер шлёт только `{ event_id }` в `notify-studio-deletion-requested` / `notify-studio-deletion-cancelled` / `notify-studio-deleted`. `load()` auto-finalize использует тот же RPC/event path. Исторические журналы без маркера не шлют Telegram. Срок приглашения 7 дней.

Создание студии меняет профиль директора, проекты получают `organization_id` через серверные механизмы. Удаление организации: директор планирует (пауза 3 дня) и отменяет; финализация — любой `is_org_member` после due (UI показывает кнопку директору). Не путать с удалением аккаунта или файла.

### Удаление и архив

- Удаление файла: запрос/отклонение/подтверждение через `fileDeletionService` и SQL RPC; очередь — `DeletionApprovalQueue`.
- Административное удаление проекта: `execute-project-deletion` и SQL job. Begin для прямого удаления передаёт только `project_id`; continue передаёт только `job_id` и `action`. Копия идёт в `deletion-archive` с явным `destinationBucket`. Исходники удаляются только после commit базы. `archiveAndExecuteDeletion` для `designer_project` не используется. Статус 2026-09-26: **CLOSED / LIVE VERIFIED**. Срок хранения архива технически не задан.
- Удаление пользователя: `deletion_requests`, `archiveAndExecuteDeletion`, затем `deleteUser`. Заявка, на которую уже ссылается архив, не удаляется вместе с пользователем: иначе обнуление `request_id` ломает защиту истории архива. Повторное одобрение продолжает тот же архив и не создаёт второй. Вторая строка архива с тем же `request_id` отклоняется до очистки Storage; архив без заявки по-прежнему можно записать. Откат удаления пользователя не переводит архив в `FAILED`. Строка `FAILED` при заявке `approved` — прежняя попытка: удаление затем завершено, статус архива не переписывается. Этот путь не входит в закрытие административного удаления проекта. Telegram по заявке: Edge `notify-deletion-request-filed` / `notify-deletion-request-resolved`, браузер передаёт только `deletion_request_id`. `reason` в Telegram не входит. Подтверждённый ответ Storage со статусом 404 и телом `Object not found` означает, что объект отсутствовал до операции: он не считается скопированным, пишется в снимок как `source_missing` без пути и увеличивает `source_missing_count`. Остальные объекты копируются. Перед `delete_user_securely` у каждого существовавшего объекта есть проверенная копия, каждый отсутствующий подтверждён этим 404, необъяснённых элементов нет. `COMPLETED` ставится только после фактического удаления и не стирает `source_missing_count`. Ошибки 401, 403, 409, 429, 5xx, timeout, сети и неизвестный ответ останавливают операцию до удаления: пользователь и заявка сохраняются, снимаются только копии текущей попытки, Telegram не отправляется. Повтор использует тот же `operation_key` и детерминированный префикс. Прежний код брал `crypto.randomUUID()` на каждую попытку до вставки строки, поэтому неуспешное копирование могло оставить бесхозные копии в разных префиксах. Их количества, без UUID и путей, считает только ручной read-only workflow `deletion-archive-orphan-discover`; он ничего не удаляет. Прямое удаление и заявка используют одну обработку 404. Очистка исходников после успешного удаления считает тот же 404 успехом.
- `DeletionArchivePanel` показывает сохранённый снимок; `DeletionRequestModal` оформляет запрос.
- Самостоятельное удаление аккаунта: `ProfileModal` purges Storage, затем Edge `terminate-own-account` с payload `{ confirmation: "УДАЛИТЬ" }`. Snapshot `account_deletion_notify_targets` (без FK) + RPC `terminate_own_account_with_notify_target` помечает `completed_at` в той же транзакции, что и hard-delete. Telegram `ACCOUNT_DELETION` после commit, non-blocking. `delete_user_securely` остаётся ADMIN-only; self-delete идёт через `delete_user_internal`. Прямой PostgREST `terminate_own_account` отозван у `authenticated`.

Удаление пользователя и файла по-прежнему состоит из нескольких шагов браузера и не является одной атомарной транзакцией. Административное удаление проекта ведёт Edge.

## 5. Данные и хранилища

Основные сущности:

- `profiles`: пользователь, платформенная/организационная роль, контакты, MAX, исторические поля Telegram, согласия, блокировка.
- `projects`: дизайнер, клиент/email клиента, организация, объект, этапы, комнаты, обложка, версия.
- `files`: стабильная карточка материала и указатели на последнюю загруженную и отправленную клиенту версии.
- `file_versions`: неизменяемые объекты содержимого, SHA-256, статусы проверки и согласования.
- `file_remarks`, `file_remark_events`: замечания к точной версии и неизменяемая история состояний.
- `app_deep_links`: непрозрачные адресаты переходов MAX, доступные только конкретному получателю после повторной серверной проверки.
- `file_comments`: обсуждение отдельного файла.
- `project_questionnaires`: режим, JSON-ответы, прогресс, ссылки на файлы.
- `messages`, `support_messages`: проектный чат и поддержка.
- `organizations`, `invites`: студия и приглашения.
- `activity_logs`, `admin_audit_log`: журнал действий и административный аудит. Студийные create/invite/deletion Telegram-события Waves 4C1/4C2 — серверные marked rows (`telegram_event_version: 1`); исторические записи без маркера не нотифицируются. `FINALIZE_ORG_DELETE` переживает DELETE организации (`organization_id ON DELETE SET NULL`). Часть прочих событий создаётся браузером; журнал нельзя считать полным независимо проверяемым аудитом всех API-операций.
- `consent_logs`: текущий реестр согласий; `legal_documents`: неизменяемые редакции документов; `legal_log`: исторический механизм.
- `deletion_requests`, `deletion_archives`: заявки и архивы удаления.
- `account_deletion_notify_targets`: snapshot самоудаления аккаунта (role + opaque uid, без FK).
- `knowledge_helpful`: оценки статей базы знаний.
- `otp_captcha_challenges`, `otp_send_log`: капча и лимиты отправки.
- `chat_moderation_needles`, `moderation_alerts`: словарь и события модерации. Уведомление Telegram только для `telegram_event_version = 1`; сеть больше не из SQL.
- `virus_scan_jobs`: историческая очередь сканирования; её наличие не доказывает работающий scanner.

Физические объекты и ссылки:

```text
project-files/
  {ownerId}/projects/{projectId}/{TAB_ID}/{stamp}_{filename}
  {ownerId}/projects/{projectId}/COVER/{stamp}_{filename}
  {ownerId}/projects/{projectId}/QUESTIONNAIRE/{designer|client|style...}_{stamp}.{ext}
  {userId}/legal/...                      # исторические юридические файлы
avatars/{userId}/{stamp}.{ext}
chat-attachments/{userId}/chat/{projectId}/{stamp}_{filename}
chat-attachments/{userId}/support/{stamp}_{filename}
chat-attachments/guests/{guestId}/support/{stamp}_{filename}
consent-logs/{userId}/{CONSENT_TYPE}_{uuid}.pdf
deletion-archive/jobs/{jobId}/{itemId}   # административное удаление проекта
deletion-archive/{archiveId}/...         # архив удаления пользователя, отдельный путь
```

`ownerId` — `client_id`, иначе `designer_id`. Смена клиента не означает автоматический перенос старых объектов. Определение путей — `storagePaths.ts`; upload/download/delete — `s3Service.ts`. Название s3Service историческое: рабочие загрузки идут в Supabase Storage.

`project-files` и `chat-attachments` переводятся миграциями в private. Для доступа `getSignedViewUrl`/`getSignedDownloadUrl` создают ссылки на 3600 секунд, `useSignedUrl` подставляет их в UI. Хранящиеся в БД URL вида `/object/public/...` могут быть историческими идентификаторами, а не рабочими публичными ссылками.

Бакет `avatars` закрыт: `public = false`, лимит 5 МБ, MIME JPEG/PNG/WebP. Новый upload сохраняет object path. Владелец и администратор платформы читают его через authenticated Storage API коротким signed URL на 120 секунд. Ссылка остаётся в памяти и не записывается в профиль. Другие роли Storage не запрашивают и видят инициалы. Исторический public или signed URL используется только для извлечения path. Внешнее значение не загружается и показывает инициалы. Знак писем — `https://vizium-space.ru/email-logo.png`. Живые шаблоны GoTrue и `invite-client` на public `avatars` не опираются.

Yandex Object Storage выведен: bucket `vizium-space` удалён, live `storage_provider='yandex'` = 0. Исторические extra-объекты лежат в private bucket `legacy-yandex-archive` без frontend flow. Runtime читает project files только через Supabase Storage (`storage_path` + signed URL).

## 6. Серверные функции и интеграции

Текущий канал уведомлений — `app_notifications` в PostgreSQL: серверные `notify-*` функции после
проверки инициатора и получателей сначала сохраняют идемпотентное событие для кабинета. Клиент
показывает его через `NotificationCenter` и Realtime; пользователь может изменить только
`read_at` своей строки. MAX подключён как отдельный добровольный транспорт поверх тех же событий:
`createInAppNotification` вызывает `_shared/maxOutbound.ts`, а `max_dispatch_log` обеспечивает
идемпотентность и повтор после ошибки. Только точное `MAX_OUTBOUND=on` разрешает внешнюю отправку.
Профиль может открыть в боте командой `/notifications` ролевое меню и отключить отдельные категории
будущих MAX-сообщений; настройки хранятся server-only в `max_notification_preferences`, а полный
поток `app_notifications` внутри кабинета не сокращается. По умолчанию включены все категории.
Команда `/instruction` и кнопка «Инструкция» показывают справку для роли ADMIN, DESIGNER или CLIENT;
из справки можно вернуться к фильтрам либо открыть пространство ВИЗИУМ.
Telegram оставлен в коде как исторический отключённый транспорт с `TELEGRAM_OUTBOUND=off` и не является источником события. Действующие ссылки поддержки в интерфейсе ведут в MAX или в защищённую поддержку пространства; ссылка на Telegram удалена. Публичная ссылка на MAX-бота показана в меню поддержки, а персональная привязка выполняется только из профиля.

- `otp-captcha`: публичное получение арифметической проверки и отправка OTP с серверным бюджетом.
- `generate-legal-docs`: проверка пользователя по JWT, выбор активных документов, канонический payload, PDF и `consent_logs`.
- `consent-certificate`: авторизованная выдача или восстановление сертификата из неизменяемой записи согласия.
- `file-approval-certificate`: PDF по точной строке `file_approval_events`; автор, серверное время, версия решения и полный SHA-256 файла не берутся из браузера. Сертификат хранится без перезаписи.
- `validate-storage-object`: полный SHA-256 и серверная проверка пользовательского объекта до снятия карантина.
- `guest-support`: гостевая сессия с секретом, чтение/отправка обращений и подписанные ссылки только на собственные вложения гостя. `action=send` пишет `support_messages.guest_notice_version=1` и in-process создаёт уведомление `GUEST_SUPPORT_MESSAGE` для всех платформенных администраторов. В MAX администратора передаются полный текст обращения, добровольно указанный контакт и имя вложения; форма требует отдельного согласия. Исторические строки остаются version=0. Затем fire-and-forget `notify-chat-moderation` (Wave 4D).
- `telegram-link`: выдача авторизованному пользователю одноразового токена привязки Telegram.
- `max-link`: создаёт десятиминутный одноразовый непрозрачный токен для `https://max.ru/se14531948_bot?start=...` либо удаляет собственную привязку. MAX id нельзя менять напрямую через клиентский UPDATE профиля.
- `max-webhook`: проверяет `X-Max-Bot-Api-Secret`, обрабатывает `bot_started`, `bot_stopped`, `message_created` и `message_callback`; потребляет токен один раз и сохраняет `max_user_id`/`max_chat_id`. Текст от привязанного пользователя создаёт обращение поддержки, а `max_inbound_support_events` подавляет повторную доставку webhook. Команда `/notifications` и callback-кнопки меняют ролевые фильтры будущих сообщений идемпотентной установкой требуемого состояния. Повтор уже обработанного `bot_started` идемпотентен. Токен бота и webhook secret читаются только из окружения.
- `invite-client`: проверка инициатора/проекта и отправка приглашения клиенту по SMTP.
- `notify-chat-message`: после insert в `messages` браузер передаёт только `message_id`; функция проверяет JWT и sender, строит получателей и HTML на сервере и вызывает `telegram-webhook` SEND_NOTIFICATION через service_role. Идемпотентность — `telegram_dispatch_log`.
- `notify-support-message`: после insert в `support_messages` для авторизованного кабинета/ответа администратора браузер передаёт только `message_id`. Сервер сам читает автора, контакты и сообщение; обращение пользователя направляется всем платформенным администраторам в MAX с полным текстом и контактами, ответ администратора — пользователю. Guest-строки отклоняются (409), чтобы не дублировать `guest-support`.
- `notify-files-uploaded`: после успешной загрузки браузер передаёт только `file_ids` (один batch = одно Telegram). Atomic claim всего набора в `telegram_dispatch_log`.
- `notify-file-review`: после явной отправки версии на согласование получает только `file_version_id`, повторно проверяет текущую отправленную версию и уведомляет клиента.
- `notify-file-remark`: после создания или смены состояния замечания получает только `remark_id`, читает актуальное событие и уведомляет другую сторону.
- `notify-file-comment`: после insert в `file_comments` браузер передаёт только `comment_id` и привязывает переход к точной версии, если она указана.
- `notify-file-decision`: после смены `approval_status` браузер передаёт только `file_id`; статус, версия и получатели читаются на сервере.
- `notify-questionnaire-ready` / `notify-questionnaire-file` / `notify-questionnaire-done`: после мутации анкеты браузер передаёт только `questionnaire_id` и для файла `slot` (`designer`|`client`). Текст, получатель и epoch читаются на сервере. Исторические текущие состояния seeded как SENT для epoch 0.
- `notify-project-assigned`: после создания проекта или смены email клиента браузер передаёт только `project_id`. Сервер проверяет дизайнера проекта или ADMIN (как `invite-client`), читает `assignment_notify_version`, резолвит клиента и шлёт один Telegram. Исторические version=0 → 409. Generic user-JWT SEND_NOTIFICATION для assignment больше не используется.
- `notify-registration`: после OTP-регистрации браузер передаёт только `{}`. Сервер читает snapshot `registration_notify_targets` текущего `auth.uid()`, строит admin/joined Telegram и шлёт через service_role. Исторические профили без snapshot → 409. Generic user-JWT SEND_NOTIFICATION для registration больше не используется.
- `notify-deletion-request-filed`: после INSERT заявки дизайнера браузер передаёт только `deletion_request_id`. Сервер проверяет `requester_id` + DESIGNER + `designer_client|designer_project` + `pending`, получатели — admin sentinel и target `user_id` если он не requester. `reason` не читается в Telegram.
- `notify-deletion-request-resolved`: после терминального `approved|rejected` браузер передаёт только `deletion_request_id`. Только platform ADMIN. Получатели — admin sentinel, `user_id`, `requester_id`. Статус читается из БД.
- `notify-studio-created`: после `create_organization` браузер передаёт только `organization_id`. Сервер требует ровно один marked `CREATE_ORGANIZATION` (`telegram_event_version: 1`, unique per org). Получатель — `activity_logs.user_id` (создатель). Имя из snapshot `details.name`. Исторические unmarked → 409.
- `notify-studio-invite-sent`: после send/resend RPC браузер передаёт только `event_id` marked `SEND_ORG_INVITE`. Получатель — inviter (`event.user_id`). Имя студии и роль из snapshot события; invite row не обязателен для retry после revoke. Каждый resend — новый `activity_logs.id`.
- `notify-studio-invite-accepted`: после accept RPC / AFTER INSERT trigger / OTP-регистрации браузер передаёт только `{}`. Сервер читает marked `ACCEPT_INVITE` текущего uid (limit 20) и шлёт snapshot `telegram_recipient_user_id` (директор на момент accept), имя из `details.studio_name`. Повтор — `already_sent`. Смена директора не меняет получателя.
- `notify-studio-deletion-requested`: после реального unscheduled→scheduled браузер передаёт только `{ event_id }` marked `REQUEST_ORG_DELETE`. Получатель и имя/`scheduled_at` из snapshot. Повторный request без перехода — `notification_event_id` null, Telegram нет.
- `notify-studio-deletion-cancelled`: после реального scheduled→unscheduled браузер передаёт только `{ event_id }` marked `CANCEL_ORG_DELETE`. Snapshot имя + recipient. Повторный cancel без перехода — без события.
- `notify-studio-deleted`: после успешного `finalize_organization_deletion` (ручной или `load()` auto) браузер передаёт только `{ event_id }` marked `FINALIZE_ORG_DELETE`. Payload из snapshot; строка организации не читается. Авторизация Edge: `event.user_id = auth.uid()` (после delete актёр уже не member). Event insert и DELETE org в одной транзакции.
- `terminate-own-account`: самоудаление. Браузер передаёт только `{ confirmation: "УДАЛИТЬ" }`. Edge создаёт `account_deletion_notify_targets`, вызывает user-context RPC `terminate_own_account_with_notify_target`, затем admin Telegram (`ACCOUNT_DELETION`, entity = target.id). `completed_at` ставится в той же SQL-транзакции, что и hard-delete.
- `notify-project-stage`: после отметки этапа браузер передаёт только `project_id` и `stage_id`. Label, version и last-added читаются на сервере; получатели — client и director студии, без caller.
- `notify-chat-moderation`: после insert/update в `messages` / `support_messages` браузер передаёт только `message_id`. Сервер читает version=1 `moderation_alerts` этого сообщения, шлёт admin fanout без текста сообщения. Гостевой путь — service_role из `guest-support`. Исторические version=0 не нотифицируются.
- `telegram-webhook`: входящие Telegram updates, привязка, минимизированное меню и исходящий `SEND_NOTIFICATION`. Исходящий generic вызов — только INTERNAL service_role (`authenticateSendNotification` сравнивает Bearer с `SUPABASE_SERVICE_ROLE_KEY`; user-JWT → 401). Узкие Edge используют этот транспорт. Только точное серверное значение `TELEGRAM_OUTBOUND=on` разрешает Bot API и запись в `telegram_dispatch_log`; иные значения оставляют fail-safe паузу. Активный formatter допускает фиксированный event title, прочитанное на сервере название проекта, до пяти имён файлов, section label и общий `SITE_URL`. Email, российские телефоны, `@username` и `t.me` маскируются. Тексты комментариев/чатов, actor identity, project UUID и deep links не форматируются. `/menu` не читает проекты. Входящий произвольный текст/медиа не пересылается, а получает ссылку на поддержку в кабинете. Привязка сохраняет только обязательный `telegram_chat_id` и очищает optional `telegram_username`/`telegram_id`. Старые `claim_telegram_dispatch` и `claim_telegram_dispatch_batch` остаются pause stubs; рабочий код после exact-on использует только `_enabled` RPC.
- `telegram-bot`: второй, более старый обработчик; ветка `SEND_NOTIFICATION` отклоняется 404 `unsupported`. Активный webhook нужно устанавливать по конфигурации Telegram/VPS.
- `_shared/maxOutbound.ts`: при `MAX_OUTBOUND=on` читает привязку получателя и его `max_notification_preferences`, повторно проверяет доступ к проекту и создаёт непрозрачный deep link в `app_deep_links`. После авторизации `resolve_own_app_deep_link` ещё раз проверяет получателя, права на вкладку и видимость версии для клиента. В URL нет сессионного токена и персональных данных; переход открывает конкретный проект, материал, версию или раздел. Отключённая категория фиксируется как обработанная и не может появиться позже из-за повтора старого события; при ошибке чтения настроек доставка остаётся включённой. Тексты чатов/комментариев, email и телефоны в URL не попадают; контакты в метаданных маскируются.
- `file-hash-tip`: берёт полный SHA-256 из защищённой серверной колонки, запрашивает настроенный TIP и пишет `scan_status`; браузерный хеш источником решения не является.
- `backup-to-gdrive`: **removed** in Program 10 (`F-OPS-003`). Do not reintroduce a Google Drive backup path.
- `_shared/cors.ts`, `_shared/legalConfig.ts`, `_shared/consentCertificate.ts`: общие CORS, версии и генерация подтверждения.

Внешние связи по коду: Supabase API `api.vizium-space.ru`, сайт `vizium-space.ru`, SMTP, MAX Bot API `platform-api2.max.ru`, Telegram (возможен `TELEGRAM_API_BASE` proxy), опциональный hash TIP, резервный S3 и GitFlic. Наличие кода не подтверждает доступность или территорию конкретного провайдера.

Секреты серверных интеграций читаются из окружения Edge Functions/VPS. В документах не хранить JWT, service-role key, SMTP-пароли, ключи S3, приватные SSH-ключи или дампы персональных данных. Публичный anon key сам по себе не равен административному ключу.

## 7. Согласия и документы

Тексты: `components/legal/TermsPage.tsx`, `PrivacyPage.tsx`. Версии и даты: `services/legalConfig.ts`; автоматически формируемые хеши: `legalFingerprint.ts`; серверные fallback-константы: `_shared/legalConfig.ts`.

`scripts/legal-fingerprint.mjs` извлекает нормализованный текст, считает SHA-256, генерирует TS и SQL реестра. `legal_documents` запрещает UPDATE/DELETE. `generate-legal-docs` связывает согласие с версией/хешем; PDF лежит в `consent-logs`. `LegalConsentTable` — просмотр администратором; `ReconsentModal` — принятие новой редакции; `StrictCookieConsent` — локальный выбор технических/маркетинговых cookie.

Нельзя механически менять версию документа только из-за ошибки Windows-переводов строк: аудит подтвердил, что хеши текста совпадают. Содержательную правку документов сопровождать согласованием реестра версий, фронтенда, Edge Functions и повторного акцепта.

Это описание реализации, не юридическое заключение о соблюдении законодательства.

## 8. Деплой и восстановление

`npm ci` устанавливает lockfile; `npm run dev` запускает Vite; `npm run build` сначала запускает TypeScript type-check, затем формирует `dist`; `npm run preview` показывает готовую сборку. Отдельная команда проверки типов: `npm run typecheck`.

GitHub Actions используют self-hosted Linux runner на инфраструктуре VPS:

- `.github/workflows/deploy-ui.yml`: preflight и postcheck читают `TELEGRAM_OUTBOUND` без печати значения и явно допускают активный или paused runtime; unreadable state останавливает job. Build запускает self-test минимизации payload и fail-safe pause. Затем выполняются юридические отпечатки, SQL, Edge sync/restart, negative probes, hardening и публикация UI. Webhook регистрируется после успешного релиза. Откат старого Telegram handler требует сначала вернуть pause. Скрипты чувствительных deletion/archive-аудитов вызывают gate без `--allow-active`, поэтому при активном Telegram по-прежнему останавливаются до явной паузы.
- `.github/workflows/telegram-pause-audit.yml`: отдельный ручной `workflow_dispatch` без входных параметров и без пользовательского SQL. Запускает проверку только для `refs/heads/main` и до любого Docker отказывает другим ref. Стоит в общей группе `vizium-production-change` с `cancel-in-progress: false` вместе с Deploy UI и остальными workflow, которые меняют production, поэтому не отменяет уже идущий deploy. Повторяет тот же gate `TELEGRAM_OUTBOUND` без печати значения, затем фиксированный скрипт читает только агрегаты `telegram_dispatch_log`, проверяет заглушки claim без вывода текста, вызывает их синтетическими ключами внутри одной транзакции и делает `ROLLBACK`, в том числе после ошибки. Не публикует UI и не вызывает Bot API, webhook, OTP или SMTP.
- `.github/workflows/deletion-archive-orphan-discover.yml`: ручной `workflow_dispatch` без входных параметров. Только `refs/heads/main`, до Docker отказывает другим ref, та же группа `vizium-production-change` с `cancel-in-progress: false`. Сначала проверяет паузу Telegram без печати значения и без Bot API. Затем фиксированный SQL сравнивает первый сегмент объектов `deletion-archive` со строками `deletion_archives` и печатает только четыре количества. Вывод иного вида заменяется маркером отказа. Не удаляет объекты, не меняет заявки и не публикует UI.
- `.github/workflows/deletion-attempt-audit.yml`: ручной `workflow_dispatch` без входных параметров для двух попыток 28.09.2026, «дизайнер → проект» и «дизайнер → клиент». Только `refs/heads/main`, затем маркер `PRODUCTION_CONCURRENCY_SERIALIZED_OK`, та же группа `vizium-production-change` с `cancel-in-progress: false`. До SQL проверяет паузу Telegram без печати значения и без Bot API. База открывается в `READ ONLY`. Кандидат каждого типа — ровно одна строка в окне 05:00–06:30 UTC. Ноль кандидатов печатает `ATTEMPT_AUDIT_NO_PROJECT_CANDIDATE`, `ATTEMPT_AUDIT_NO_CLIENT_CANDIDATE` или `ATTEMPT_AUDIT_NO_BOTH_CANDIDATES` и только числа: кандидаты окна, кандидаты суток 28.09.2026 UTC, pending каждого типа и целый UTC-час, если за сутки ровно одна строка. Несколько кандидатов дают отдельный код неоднозначности. Суточная строка не заменяет кандидата окна. Сравнение идёт с колонками `timestamptz` без неявного часового пояса. Неизвестный reason, статус, phase или kind выводится как `unrecognized`. Минуты считаются от 05:00 UTC. Сравнение с 0 orphan / 23 linked / 1 other ничего не исправляет. Не меняет заявки, архив, Storage, очередь и не вызывает Bot API, OTP или SMTP.
- `.github/workflows/client-deletion-completion-audit.yml`: отдельный ручной `workflow_dispatch` без входных параметров. Не заменяет аудит попыток и не двигает окно 05:00–06:30 UTC. Кандидат — ровно одна заявка `designer_client`, созданная в полуоткрытом окне 2026-09-27 12:00–14:00 UTC, уже `approved` и связанная с `deletion_archives` по `request_id`. Ноль или несколько кандидатов печатают только `CLIENT_COMPLETION_AUDIT_NO_CANDIDATE` или `CLIENT_COMPLETION_AUDIT_AMBIGUOUS`. Выбор не идёт через `admin_audit_log` и не требует `pending`. Отчёт — только перечисленные enum и счётчики, плюс флаги `archive_target_present` и `other_prefix_allowed`. `linked_object_count` печатается фактически и не сравнивается с 23. Транзакция `READ ONLY`, Storage только через метаданные `storage.objects`, Auth только `count`. Не меняет заявки, архив, очередь и не вызывает Bot API, OTP или SMTP.
- `.github/workflows/deletion-file-path-audit.yml`: отдельный ручной `workflow_dispatch` без входных параметров. Не заменяет аудит попыток и не двигает окно 05:00–06:30 UTC. Берёт строку `files` только если в этом окне ровно одна заявка «дизайнер → проект» и у её проекта ровно один файл. Иначе печатает только `FILE_PATH_AUDIT_NO_CANDIDATE` или `FILE_PATH_AUDIT_AMBIGUOUS`. Для `storage_path` и `thumbnail_storage_path` печатает флаги 0/1: форма значения, бакет, префиксы, три разбора пути и наличие объекта по точному `bucket_id` + `name`. Ещё два флага 0/1 показывают связь строки с этой проектной заявкой и с пользователем клиентской заявки того же окна. `parser_accepts_for_project_deletion=0` значит, что это значение само по себе даёт verdict reject. Транзакция `READ ONLY`, функции БД не вызываются. Не меняет заявки, архив, Storage и очередь и не вызывает Bot API, OTP или SMTP.
- `.github/workflows/deletion-file-source-audit.yml`: отдельный ручной `workflow_dispatch` без входных параметров. Не заменяет аудиты попыток и пути и не двигает окно 05:00–06:30 UTC. Печатает отчёт только если в этом окне ровно одна заявка «дизайнер → проект», у её проекта ровно один файл и ровно одна заявка «дизайнер → клиент». Иначе только `FILE_SOURCE_AUDIT_NO_CANDIDATE` или `FILE_SOURCE_AUDIT_AMBIGUOUS`. Статус жизненного цикла — `pending_deletion`, `active` или `unrecognized`. Для каждого класса источников печатает количества verdict accept, ignore и reject. Для `files.url` печатает флаги 0/1 формы и разбора. Для клиентского архиватора печатает количества ссылок по происхождению и сколько разобранных ключей есть в Storage. Транзакция `READ ONLY`, функции БД не вызываются, объекты Storage не скачиваются и не меняются. Не меняет заявки, архив, очередь и не вызывает Bot API, OTP или SMTP.
- `.github/workflows/user-deletion-orphan-repair.yml`: отдельный ручной `workflow_dispatch` с фазами `discover-dry-run` и `apply` и строкой подтверждения для apply. Только `refs/heads/main`, та же группа `vizium-production-change` с `cancel-in-progress: false`, права только `contents: read`. Первый шаг печатает `PRODUCTION_CONCURRENCY_SERIALIZED_OK`: к этому моменту job уже держит группу `vizium-production-change` с `cancel-in-progress: false`, поэтому другой workflow этой группы не выполняется одновременно. GitHub Actions API не вызывается. Кандидат — копия старого пользовательского удаления в `deletion-archive`: UUID версии 4, второй сегмент `project-files`, `avatars` или `chat-attachments`, префикс отсутствует в `deletion_archives`, объект не из `jobs/`, не входит в связанные объекты и старше 6 часов. Два чтения должны совпасть. Количество бесхозных объектов берётся из нового чтения; связанные объекты остаются 23, прочий префикс — ровно `jobs`. Discover заново читает Storage и базу, не берёт список из старого файла и сам ничего не удаляет. Ненулевой набор пишет новую attestation `/var/lib/vizium/user-deletion-orphan-repair.attestation` (root, режим 0400, 60 минут) с новым хэшем, новым количеством и без путей. Нулевой набор снимает старую attestation и завершается маркером `ORPHAN_REPAIR_NOTHING_TO_APPLY`, без фазы apply. Apply требует точную фразу `ПОДТВЕРЖДАЮ УДАЛЕНИЕ N БЕСХОЗНЫХ ОБЪЕКТОВ`, где N — количество в текущей attestation. До цикла удаления заново проверяет паузу Telegram. Перед каждым удалением заново проверяет хэш остатка, ссылки, связанные объекты и прочий префикс. Первая ошибка Storage останавливает цикл. Начатая attestation записывается в `/var/lib/vizium/user-deletion-orphan-repair.consumed` и повторно не принимается; продолжение — только новый `discover-dry-run` и новая фраза. Уже удалённые объекты считаются отсутствующими. Базу, связанные архивы, заявки и префикс `jobs` не меняет. Журнал содержит только количества, возраст самого нового кандидата и фиксированные маркеры. Не вызывает Telegram, Bot API, OTP или SMTP.
- Запуск UI workflow — вручную или push в main при изменении frontend, services,
  Supabase, public, scripts или build-конфигурации. Миграции и Edge Functions
  применяются раньше UI; каждый UI-выпуск хранится в `.releases/{SHA}`, файлы с
  уникальными именами публикуются до нового `index.html`.
- `.github/workflows/apply-rls-lock.yml`: отдельный набор security-миграций, капча, overlays GoTrue/Realtime, DNS-проверка и заголовки Caddy.
- `.github/workflows/db-backup.yml`: ручной аварийный бэкап; ключи из `/etc/vizium/backup.env`.
- `.github/workflows/apply-clamav.yml`: отдельный исторический путь управления антивирусом; проверить его конфликт с отключением в UI workflow перед использованием.

В репозитории лежат overlays Supabase Docker Compose, а не полный воспроизводимый образ всего VPS. Основной путь сервера в скриптах — `/root/supabase/docker`, функции — `/root/supabase/docker/volumes/functions`. `scripts/vps-apply-kong-security.py` по факту патчит HTTP-заголовки Caddy, несмотря на имя.

Резервирование:

- `scripts/backup.sh`: pg_dump + архив volume Storage, шифрование AES-256-CBC/PBKDF2, локальная копия, основной S3, опциональная реплика, retention.
- `deletion-tombstone-export.sh` + systemd timer: каждые 15 секунд при изменении выгружают минимальный журнал завершённых/начатых удалений, шифруют его тем же отдельным ключом и кладут версионированный объект в российский S3. Изолированное восстановление обязано скачать последнюю версию, вызвать service-only `reapply_deletion_tombstones` и удалить перечисленные объекты из восстановленного Storage до положительного результата.
- `scripts/vps-install-dr.sh`: установка systemd-сервисов/таймеров резервирования, GitFlic mirror и ежемесячного read-only аудита S3 retention.
- `scripts/s3-retention-30d.py`: fail-closed аудит и явное применение S3 lifecycle 25 дней для текущих версий + 1 день для неактуальных + отдельная очистка expired delete markers; режим по умолчанию read-only, `--apply` сохраняет исходный JSON и делает rollback при несовпадении результата.
- `scripts/vizium-gitflic-mirror.sh`: зеркало исходного Git-репозитория; не заменяет бэкап пользовательских данных.
- `scripts/check-s3-object-lock.sh`: проверка Object Lock.
- `scripts/restore-test.sh`: полная расшифровка и проверка SQL/Storage-архива; при
  `RESTORE_DATABASE_URL` импортирует SQL в отдельную тестовую БД.
- `scripts/pull-latest-backup.ps1`: получение локальной копии бэкапа.

Факт успешной сборки не подтверждает применённые миграции, работающий SMTP, последнюю резервную копию или доступность восстановления.

## 9. Навигация: где менять поведение

- Вход/OTP: `components/Auth.tsx`, `services/otpCaptcha.ts`, `otpGuard.ts`, `supabase/functions/otp-captcha/`, auth overlay.
- Сессии и выбор кабинета: `App.tsx`, `authService.ts`, `supabase.ts`.
- Проекты/клиенты: `CreateProjectModal`, `EditProjectModal`, `dataService.ts`, `DesignerDashboard`, `ClientDashboard`.
- Аналитика дизайнера/администратора: `components/analytics/WorkspaceAnalytics.tsx`, `services/analyticsService.ts`, `get_workspace_analytics()` и migration `20261003200000_workspace_analytics.sql`.
- Общая рабочая область/вкладки: `ProjectWorkspace.tsx`, `Sidebar.tsx`, `constants.tsx`, `types.ts`.
- Статусы/этапы: `ProjectTimeline.tsx`, `ProjectOverview.tsx`, `updateProject`, `updateFileStatus`.
- Альбомы/комментарии: `VisualizationBoard`, `VisualizationViewer`, `FileCard`, `ApprovalModal`, `file_comments`.
- Файлы/пути/доступ: `FileUploader`, `StorageImage`, `uploadMime`, `storagePaths`,
  `s3Service`, `useSignedUrl`, Storage RLS.
- Бриф: `QuestionnaireTab`, `QuestionnaireWizard`, `data/`, `components/brief/`.
- Чат/голос/редактирование: `Chat`, `VoiceMessagePlayer`, `voiceMessage`, `chatModeration`, `dataService`, `chatInboxStore`, SQL moderation migration, `notify-chat-moderation`.
- Поддержка: `SupportChatModal`, `AdminDashboard`, support-методы `dataService`.
- Студия/права: `components/employees/`, `orgService`, `orgPermissions`, B2B migrations.
- Удаление/архив: `Deletion*`, `fileDeletionService`, `projectDeletionService`,
  `execute-project-deletion`, `approve-file-deletion` и SQL RPC. Удаление пользователя:
  `archiveAndExecuteDeletion`, `userDeletionArchiveCopy`, `deleteUser`. Самоудаление аккаунта: `ProfileModal`,
  `terminateOwnAccount`, Edge `terminate-own-account`, `delete_user_internal`.
- Юридические механизмы: `components/legal/`, `components/admin/LegalConsentTable`,
  `consentState`, `consent-certificate`, `generate-legal-docs`, Edge/shared и fingerprint script.
- Журнал: `ProjectActivityLog`, `activityLogService`, `activityLogLabels`, SQL policies/triggers.
- База знаний: `DocumentationCenter`, `components/knowledge/extraArticles.tsx`, `data/knowledgeNav.ts`, `knowledgeHelpful.ts`.
- Уведомления: `NotificationCenter`, `app_notifications`, `maxLink`, `max-link`, `max-webhook`, `_shared/maxOutbound`, `_shared/maxNotificationFilters`, `max_link_tokens`, `max_dispatch_log`, `max_notification_preferences`; пользователь очищает только собственные уведомления через `clear_own_app_notifications`, а категории новых сообщений MAX меняет командой `/notifications`. Постоянный отказ от MAX-подсказки и плашки тестового режима хранится в `profiles.max_nudge_opt_out` и `profiles.beta_notice_opt_out`; обычное скрытие действует только в текущей сессии кабинета. `ProjectWorkspace` слушает изменения проекта и файлов, `VisualizationViewer` — комментарии к открытому файлу. Telegram остаётся на паузе, а `telegramNotify` используется только для совместимых валидаторов Auth.
- Общее оформление: `index.css`, `AppHeader`, `Modal`, `components/ui/`, `Logo`, `public/`.

## 10. Что историческое и что не принимать за источник истины

`src/`, `old_index.ts`, `services/mockData.ts`, заглушка `geminiService.ts`, старые SQL в корне, `thoughts/shared/specs/`, временные `tmp-*` и архивы деплоя имеют разный исторический статус. Не удалять их автоматически и не переносить в рабочий код без проверки импортов/назначения.

`AGENTS.md`/`CLAUDE.md` содержали устаревшие упрощения: клиент только читает; все запросы только через dataService; согласия только в legal_log; 11 вкладок. Использовать эту карту как уточнение, а текущее поведение подтверждать кодом.

При будущих изменениях обновлять карту и аудит по существу. Не считать находки исправленными до проверки соответствующего кода/сервера. Перед работой сверять `git status` и не включать временные файлы или сессии в коммиты.
