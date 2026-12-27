# Доказательства проверки release a559519

Проверяемый production release: `a55951910b2741f605b9044d36bf69c8b0dac591`. Документ содержит результаты без токенов, ключей и персональных данных.

## Выпуск

- GitHub Actions job `Build and safely publish to VPS`: `Succeeded`, 07.10.2026.
- Фактический каталог production: `/var/www/vizium-space/.releases/a55951910b2741f605b9044d36bf69c8b0dac591`.
- SQL/RLS selftests, Storage probes, rate-limit probes и browser security probes завершились успешно.
- Edge negative probes: `program6-edge-negative-probes OK pass=119 fail=0`, побочных действий — 0.

## MFA и прямые API/RPC-запросы

Production live-probe создаёт отдельного временного администратора, выполняет вход по паролю и напрямую вызывает PostgREST RPC `admin_session_authority_active`.

- AAL1: `PASS admin_aal1_direct_rpc_rejected`.
- после TOTP и перехода на AAL2: `PASS admin_aal2_direct_rpc_accepted`.
- удаление серверной сессии: SQL selftest подтверждает `revoked_admin_session_was_accepted` как запрещённый сценарий.
- временный администратор, его TOTP-фактор и сессия удаляются после проверки.

## Разграничение доступа

Live-probe с администратором, двумя дизайнерами и двумя клиентами завершён сообщением `security-realtime-removal-probe OK`.

Подтверждены запреты чтения чужого проекта, записи в чужой чат, изменения проекта клиентом, повышения собственной роли и изменения участника чужого проекта. После удаления клиента из проекта подтверждена потеря доступа к проекту, файлам, переписке, анкете, записи сообщений и Realtime/WebSocket-событиям. До удаления получение Realtime-события также подтверждено. Тестовые аккаунты и проекты очищены.

## Файлы и согласования

- `UNIFIED_STORAGE_VALIDATION_SELFTEST_OK`.
- `program8-storage-selftest.sql`: транзакция завершена `DO`, затем `ROLLBACK` без ошибки.
- Сервер хранит SHA-256 всего файла; новая запись `files` не создаётся до успешной проверки объекта.
- `file_approval_events` хранит версию и хеш содержимого; PDF получает данные из этой серверной записи.

## Восстановление

Из свежей зашифрованной копии восстановлены отдельная БД `vizium_restore_p10` и отдельный каталог Storage. Production БД не переключалась и не изменялась.

- 40 public-таблиц, RLS включён на 40.
- 184 файла извлечены из Storage-копии.
- 5 внешних tombstone-записей повторно применены к БД и Storage.
- `DB_RESTORE=PASS`.
- `TOMBSTONE_DB_REPLAY=PASS`.
- `STORAGE_RESTORE=PASS`.
- `TOMBSTONE_STORAGE_REPLAY=PASS`.
- `PROGRAM10_RESTORE_OK`.

## Внешняя проверка

`https://vizium-space.ru` отвечает HTTP 200. Подтверждены CSP с `script-src 'self'`, HSTS, `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'` и строгая referrer policy.

Эти результаты являются внутренней проверкой текущего релиза. Независимый pentest, сертификация СКЗИ и отсутствие всех возможных уязвимостей ими не подтверждаются.
