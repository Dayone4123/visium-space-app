-- Защита DEFINER (search_path), мгновенный бан при живом JWT,
-- таймауты пула для ролей API, лимит чата, квоты Realtime.

-- 1) Все SECURITY DEFINER в public/storage получают фиксированный search_path.
DO $$
DECLARE
  r record;
  path text;
BEGIN
  FOR r IN
    SELECT p.oid, n.nspname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef
      AND n.nspname IN ('public', 'storage')
      AND (
        p.proconfig IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
          WHERE cfg LIKE 'search_path=%'
        )
      )
  LOOP
    path := CASE WHEN r.nspname = 'storage' THEN 'storage, public, pg_temp' ELSE 'public, pg_temp' END;
    EXECUTE format('ALTER FUNCTION %s SET search_path = %s', r.oid::regprocedure, path);
  END LOOP;
END
$$;

-- 2) IDOR: summary чатов только для себя или платформенного админа.
CREATE OR REPLACE FUNCTION public.get_designer_chats_summary(p_designer_id uuid)
 RETURNS TABLE(project_id text, project_name text, client_id uuid, client_name text, client_email text, client_avatar text, unread_count bigint, last_message text, last_message_date timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_designer_id AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT
    p.id::text as project_id,
    p.name as project_name,
    p.client_id as client_id,
    c.name as client_name,
    c.email as client_email,
    c.avatar_url as client_avatar,
    COUNT(m.id) FILTER (
      WHERE m.is_read = false
        AND m.sender_id != p_designer_id
        AND NOT EXISTS (
          SELECT 1 FROM public.profiles pr
          WHERE pr.id = m.sender_id AND pr.role ILIKE 'admin'
        )
    ) as unread_count,
    (
      SELECT m2.text
      FROM public.messages m2
      JOIN public.profiles pr2 ON pr2.id = m2.sender_id
      WHERE m2.project_id = p.id
        AND pr2.role NOT ILIKE 'admin'
      ORDER BY m2.created_at DESC
      LIMIT 1
    ) as last_message,
    (
      SELECT m3.created_at
      FROM public.messages m3
      JOIN public.profiles pr3 ON pr3.id = m3.sender_id
      WHERE m3.project_id = p.id
        AND pr3.role NOT ILIKE 'admin'
      ORDER BY m3.created_at DESC
      LIMIT 1
    ) as last_message_date
  FROM public.projects p
  JOIN public.profiles c ON p.client_id = c.id
  LEFT JOIN public.messages m ON p.id = m.project_id
  WHERE p.designer_id = p_designer_id
  GROUP BY p.id, p.name, p.client_id, c.id, c.name, c.email, c.avatar_url

  UNION ALL

  SELECT
    'support-' || p_designer_id::text as project_id,
    'Чат с поддержкой'::text as project_name,
    p_designer_id as client_id,
    'Центр Поддержки'::text as client_name,
    ''::text as client_email,
    'SUPPORT_ICON'::text as client_avatar,
    COUNT(sm.id) FILTER (WHERE sm.is_read = false AND sm.sender_type = 'admin') as unread_count,
    (
      SELECT payload
      FROM public.support_messages
      WHERE user_id = p_designer_id
      ORDER BY created_at DESC
      LIMIT 1
    ) as last_message,
    (
      SELECT created_at
      FROM public.support_messages
      WHERE user_id = p_designer_id
      ORDER BY created_at DESC
      LIMIT 1
    ) as last_message_date
  FROM public.profiles p
  LEFT JOIN public.support_messages sm ON sm.user_id = p.id
  WHERE p.id = p_designer_id
  GROUP BY p.id;
END;
$function$;

-- 3) Бан: колонка + проверка auth.users.banned_until на каждый RLS-запрос.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz;

CREATE OR REPLACE FUNCTION public.session_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND u.banned_until IS NULL
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.blocked_at IS NOT NULL
    );
$$;

REVOKE ALL ON FUNCTION public.session_is_active() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.session_is_active() TO authenticated, anon;

CREATE OR REPLACE FUNCTION public.block_user(p_user_id uuid, p_blocked boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NOT public.session_is_active() OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'Нельзя заблокировать свою учётную запись';
  END IF;

  IF p_blocked THEN
    UPDATE public.profiles SET blocked_at = now() WHERE id = p_user_id;
    UPDATE auth.users SET banned_until = 'infinity'::timestamptz WHERE id = p_user_id;
    BEGIN
      DELETE FROM auth.sessions WHERE user_id = p_user_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;
    BEGIN
      DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id;
    EXCEPTION WHEN undefined_table THEN NULL;
    END;
  ELSE
    UPDATE public.profiles SET blocked_at = NULL WHERE id = p_user_id;
    UPDATE auth.users SET banned_until = NULL WHERE id = p_user_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.block_user(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.block_user(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_vizium_storage(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  owner_id text := split_part(object_name, '/', 1);
  kind text := split_part(object_name, '/', 2);
  project_id_text text := split_part(object_name, '/', 3);
BEGIN
  IF uid IS NULL THEN
    RETURN false;
  END IF;
  IF NOT public.session_is_active() THEN
    RETURN false;
  END IF;
  IF public.is_platform_admin() THEN
    RETURN true;
  END IF;
  IF owner_id = uid::text THEN
    RETURN true;
  END IF;
  IF kind = 'projects'
     AND project_id_text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN public.staff_can_touch_project(project_id_text::uuid);
  END IF;
  IF kind = 'chat'
     AND project_id_text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN public.staff_can_touch_project(project_id_text::uuid);
  END IF;
  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_read_vizium_storage(text) TO authenticated, anon;

DROP POLICY IF EXISTS "session_must_be_active_projects" ON public.projects;
CREATE POLICY "session_must_be_active_projects"
  ON public.projects
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.session_is_active())
  WITH CHECK (public.session_is_active());

DROP POLICY IF EXISTS "session_must_be_active_files" ON public.files;
CREATE POLICY "session_must_be_active_files"
  ON public.files
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.session_is_active())
  WITH CHECK (public.session_is_active());

DROP POLICY IF EXISTS "session_must_be_active_messages" ON public.messages;
CREATE POLICY "session_must_be_active_messages"
  ON public.messages
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.session_is_active())
  WITH CHECK (public.session_is_active());

DROP POLICY IF EXISTS "session_must_be_active_support" ON public.support_messages;
CREATE POLICY "session_must_be_active_support"
  ON public.support_messages
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.session_is_active())
  WITH CHECK (public.session_is_active());

DROP POLICY IF EXISTS "session_must_be_active_questionnaires" ON public.project_questionnaires;
CREATE POLICY "session_must_be_active_questionnaires"
  ON public.project_questionnaires
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.session_is_active())
  WITH CHECK (public.session_is_active());

-- Свой профиль читается даже после бана, чтобы SPA увидела blocked_at и вышла.
DROP POLICY IF EXISTS "session_must_be_active_profiles_write" ON public.profiles;
CREATE POLICY "session_must_be_active_profiles_write"
  ON public.profiles
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (public.session_is_active() OR public.is_platform_admin())
  WITH CHECK (public.session_is_active() OR public.is_platform_admin());

-- 4) Пул: режем только API-роли, не supabase_admin (иначе умрёт pg_dump).
DO $$
BEGIN
  EXECUTE 'ALTER ROLE authenticator SET statement_timeout = ''15s''';
  EXECUTE 'ALTER ROLE authenticator SET idle_in_transaction_session_timeout = ''20s''';
  EXECUTE 'ALTER ROLE authenticated SET statement_timeout = ''15s''';
  EXECUTE 'ALTER ROLE authenticated SET idle_in_transaction_session_timeout = ''20s''';
  EXECUTE 'ALTER ROLE anon SET statement_timeout = ''15s''';
  EXECUTE 'ALTER ROLE anon SET idle_in_transaction_session_timeout = ''20s''';
EXCEPTION
  WHEN undefined_object THEN NULL;
END
$$;

-- 5) Антифлуд чата.
CREATE OR REPLACE FUNCTION public.enforce_message_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n int;
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    SELECT count(*) INTO n
    FROM public.messages
    WHERE sender_id = NEW.sender_id
      AND created_at > now() - interval '1 minute';
    IF n >= 40 THEN
      RAISE EXCEPTION 'Слишком много сообщений. Подождите минуту.';
    END IF;
  ELSIF TG_TABLE_NAME = 'support_messages' THEN
    SELECT count(*) INTO n
    FROM public.support_messages
    WHERE created_at > now() - interval '1 minute'
      AND (
        (NEW.user_id IS NOT NULL AND user_id = NEW.user_id)
        OR (NEW.guest_id IS NOT NULL AND guest_id = NEW.guest_id)
      );
    IF n >= 20 THEN
      RAISE EXCEPTION 'Слишком много сообщений. Подождите минуту.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_rate_limit ON public.messages;
CREATE TRIGGER messages_rate_limit
  BEFORE INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_message_rate();

DROP TRIGGER IF EXISTS support_messages_rate_limit ON public.support_messages;
CREATE TRIGGER support_messages_rate_limit
  BEFORE INSERT ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_message_rate();

-- 6) Квоты уже созданного Realtime-тенанта (env действует только при первом seed).
DO $$
BEGIN
  IF to_regclass('_realtime.tenants') IS NOT NULL THEN
    EXECUTE $sql$
      UPDATE _realtime.tenants
      SET
        max_concurrent_users = LEAST(COALESCE(max_concurrent_users, 200), 200),
        max_joins_per_second = LEAST(COALESCE(max_joins_per_second, 100), 25),
        max_channels_per_client = LEAST(COALESCE(max_channels_per_client, 100), 20),
        max_events_per_second = LEAST(COALESCE(max_events_per_second, 100), 50)
    $sql$;
  END IF;
EXCEPTION
  WHEN undefined_column OR undefined_table OR insufficient_privilege THEN
    NULL;
END
$$;
