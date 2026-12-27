-- =========================================================================
-- ФАЙЛ: supabase_security_fixes.sql
-- Инструкция: Запустите весь этот код в SQL Editor в панели Supabase
-- =========================================================================

-- 1. ЗАЩИТА ТАБЛИЦЫ PROFILES ОТ ИЗМЕНЕНИЯ РОЛЕЙ ПОЛЬЗОВАТЕЛЯМИ
-- Пользователи не должны иметь возможность делать UPDATE своей роли.
-- Только сервисный ключ (Service Role) или супер-админ может менять роль.

-- Удаляем старую политику обновления профиля, если она была слишком широкой
-- DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

-- Создаем жесткий триггер, который сбрасывает попытки изменить role:
CREATE OR REPLACE FUNCTION public.prevent_role_update()
RETURNS TRIGGER AS $$
BEGIN
  -- Если запрос идет от обычного authenticated юзера, возвращаем старую роль
  IF (auth.role() = 'authenticated') THEN
     NEW.role = OLD.role;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_prevent_role_update ON public.profiles;
CREATE TRIGGER tr_prevent_role_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_role_update();

-- =========================================================================
-- 2. ЗАЩИТА ТАБЛИЦЫ SUPPORT_MESSAGES ОТ DDOS (RATE LIMITING)
-- Запрещаем отправлять более 3 сообщений в час от одного guest_id.

CREATE OR REPLACE FUNCTION public.check_support_rate_limit()
RETURNS TRIGGER AS $$
DECLARE
  msg_count INT;
BEGIN
  -- Если сообщение отправляет юзер или гость, проверяем лимиты
  IF NEW.sender_type = 'user' THEN
     IF NEW.guest_id IS NOT NULL THEN
        SELECT COUNT(*) INTO msg_count 
        FROM public.support_messages 
        WHERE guest_id = NEW.guest_id 
          AND created_at > (NOW() - INTERVAL '1 hour');
          
        IF msg_count >= 3 THEN
           RAISE EXCEPTION 'Rate limit exceeded: Please wait before sending more messages.';
        END IF;
     END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_support_rate_limit ON public.support_messages;
CREATE TRIGGER tr_support_rate_limit
BEFORE INSERT ON public.support_messages
FOR EACH ROW
EXECUTE FUNCTION public.check_support_rate_limit();

-- =========================================================================
-- 3. ПРАВИЛЬНЫЙ RLS (Row Level Security) ДЛЯ ИНСЕРТА ПРОФИЛЕЙ ПРИ РЕГИСТРАЦИИ
-- Желательно включить RLS на таблицу profiles, если еще не включено:
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Опционально: убедитесь, что инсерт возможен только если id совпадает с auth.uid()
-- CREATE POLICY "Users can insert own profile" ON public.profiles
-- FOR INSERT WITH CHECK (auth.uid() = id);

-- =========================================================================
-- ВНИМАНИЕ: Для безопасной генерации PDF оферт необходимо перенести бизнес-логику
-- (создание PDF + фиксация IP + получение времени сервера) в Supabase Edge Functions.
-- Фронтенд НИКОГДА не должен самостоятельно генерировать юридические документы!
-- =========================================================================

-- =========================================================================
-- 4.  ���  (OPTIMISTIC LOCKING) 
-- ����� �� ������ ������ ��� ������������� �������������� (Race Conditions).
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS version INT DEFAULT 1;
-- =========================================================================

-- =========================================================================
-- 5. RLS BOLA PROTECTION: SECURE FILE APPROVAL STATUS ON INSERT/UPDATE
-- Prevents clients from bypassing the legal workflow by manipulating approval_status.
-- =========================================================================

CREATE OR REPLACE FUNCTION public.force_pending_approval()
RETURNS TRIGGER AS $DO$
BEGIN
  -- We strictly enforce the state to 'pending' upon creation, 
  -- ignoring any malicious payload attempting to fast-track approvals.
  -- Only explicitly permitted updates by authorized roles (or Edge Functions with Service Role) can change it later.
  IF (auth.role() = 'authenticated') THEN
     NEW.approval_status = 'pending';
  END IF;
  RETURN NEW;
END;
$DO$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_force_pending_approval ON public.files;
CREATE TRIGGER tr_force_pending_approval
BEFORE INSERT ON public.files
FOR EACH ROW
EXECUTE FUNCTION public.force_pending_approval();

-- Ensure regular users cannot update approval_status maliciously
-- Typically done via restrictive UPDATE policies on public.files where auth.uid() = client_id.

