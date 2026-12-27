# Комплаенс РКН (152-ФЗ / 149-ФЗ) — план внедрения

## Что уже есть (не ломаем)

- Self-hosted Supabase + Storage на VPS Timeweb в РФ (`api.vizium-space.ru`).
- Вход только по email OTP. Google / Apple / GitHub SSO в продукте нет.
- Шрифты локальные (`/fonts/dm-sans-variable.ttf`), Метрики нет.
- `legal_log` + PDF оферты/политики, IP с edge-функции.
- RLS на таблицах и Storage; удаление пользователя через `delete_user_securely`.

## Что меняем в коде

| Файл | Зачем |
|------|--------|
| `supabase/migrations/20260902090000_rkn_compliance.sql` | Поля согласий, `admin_audit_log`, RPC `terminate_own_account` |
| `components/Auth.tsx` | Три отдельных чекбокса без pre-check; согласие гостя в форме вопроса |
| `services/authService.ts` | Запись флагов согласий + IP; комментарии под Yandex ID / VK ID |
| `supabase/functions/generate-legal-docs/index.ts` | Логи DATA_TRANSFER / MARKETING |
| `components/ProfileModal.tsx` | Немедленное удаление профиля (право на забвение) |
| `services/dataService.ts` | Очистка Storage + RPC; `logAdminAudit` |
| `components/StrictCookieConsent.tsx` | Баннер; аналитика не грузится без согласия |
| `App.tsx` | Баннер на всех экранах |
| `components/dashboards/AdminDashboard.tsx` | Журнал VIEW/DELETE |
| `components/legal/PrivacyPage.tsx` | Раздельные согласия и самоудаление |
| `components/DocumentationCenter.tsx` | Та же правка формулировок |
| `types.ts` | Поля согласий в `User` |

## Намеренно не делаем в этом проходе

- Сквозное шифрование чатов (сломает поддержку и историю).
- Автоскан файлов на биометрию.
- Рабочий Yandex ID / VK ID без ключей провайдера (только заготовки в коде).
- Запрет Gmail: письма уходят через Яндекс SMTP на РФ, почтовый ящик — выбор пользователя.
- Уведомление в РКН / ГосСОПКА — юридическая процедура, не код.
- `backup-to-gdrive` не включаем (уже запрещён).
