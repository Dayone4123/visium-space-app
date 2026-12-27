-- Модерация чата: стоп-слова на стороне БД, журнал срабатываний, Telegram,
-- окно правки/удаления 3 минуты, лимит длины, ужесточение антифлуда.

CREATE EXTENSION IF NOT EXISTS pg_net;

-- 1) Колонки
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS flagged_categories text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS flagged_categories text[] NOT NULL DEFAULT '{}';

-- 2) Словарь правил (не отдаём клиенту через API)
CREATE TABLE IF NOT EXISTS public.chat_moderation_needles (
  needle text PRIMARY KEY,
  category text NOT NULL CHECK (category IN ('violence', 'weapons', 'drugs', 'minors', 'extremism'))
);

REVOKE ALL ON TABLE public.chat_moderation_needles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.chat_moderation_needles TO supabase_admin;

INSERT INTO public.chat_moderation_needles (needle, category) VALUES
  ('теракт', 'extremism'),
  ('террорист', 'extremism'),
  ('смертник', 'extremism'),
  ('джихад', 'extremism'),
  ('шахид', 'extremism'),
  ('вербовка смерт', 'extremism'),
  ('обезглав', 'violence'),
  ('расстрелять', 'violence'),
  ('взорвать здание', 'violence'),
  ('взорвать школу', 'violence'),
  ('купить взрывчат', 'weapons'),
  ('продать взрывчат', 'weapons'),
  ('изготовить взрывчат', 'weapons'),
  ('купить бомбу', 'weapons'),
  ('собрать бомбу', 'weapons'),
  ('купить автомат', 'weapons'),
  ('продать автомат', 'weapons'),
  ('самодельное взрыв', 'weapons'),
  ('тротил', 'weapons'),
  ('гексоген', 'weapons'),
  ('закладка герои', 'drugs'),
  ('продам герои', 'drugs'),
  ('купить герои', 'drugs'),
  ('мефедрон', 'drugs'),
  ('амфетамин', 'drugs'),
  ('кокаин', 'drugs'),
  ('фентанил', 'drugs'),
  ('детск порно', 'minors'),
  ('child porn', 'minors'),
  ('совращ малолет', 'minors'),
  ('педофил', 'minors'),
  ('csam', 'minors')
ON CONFLICT (needle) DO UPDATE SET category = EXCLUDED.category;

-- 3) Журнал срабатываний (доказательная копия, даже если текст потом правят)
CREATE TABLE IF NOT EXISTS public.moderation_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  channel text NOT NULL CHECK (channel IN ('project', 'support')),
  message_id uuid,
  project_id uuid,
  actor_id uuid,
  categories text[] NOT NULL DEFAULT '{}',
  hits text[] NOT NULL DEFAULT '{}',
  excerpt text NOT NULL DEFAULT '',
  telegram_queued boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS moderation_alerts_actor_created_idx
  ON public.moderation_alerts (actor_id, created_at DESC);

ALTER TABLE public.moderation_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "moderation_alerts_admin_read" ON public.moderation_alerts;
CREATE POLICY "moderation_alerts_admin_read"
  ON public.moderation_alerts
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

REVOKE INSERT, UPDATE, DELETE ON TABLE public.moderation_alerts FROM anon, authenticated;

-- 4) Нормализация и поиск
CREATE OR REPLACE FUNCTION public.chat_normalize_text(raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT trim(regexp_replace(
    lower(replace(coalesce(raw, ''), 'ё', 'е')),
    '[^a-zа-я0-9]+',
    ' ',
    'g'
  ));
$$;

CREATE OR REPLACE FUNCTION public.scan_chat_text(raw text)
RETURNS TABLE (category text, needle text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT n.category, n.needle
  FROM public.chat_moderation_needles n
  WHERE public.chat_normalize_text(raw) LIKE '%' || public.chat_normalize_text(n.needle) || '%'
    AND length(public.chat_normalize_text(n.needle)) >= 4;
$$;

CREATE OR REPLACE FUNCTION public.chat_flag_from_text(raw text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(array_agg(DISTINCT category), '{}') FROM public.scan_chat_text(raw);
$$;

-- 5) Telegram через уже существующий telegram-webhook (anon-ключ публичный, как у фронта)
CREATE OR REPLACE FUNCTION public.queue_moderation_telegram(
  p_channel text,
  p_categories text[],
  p_excerpt text,
  p_actor_id uuid,
  p_project_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  sender_name text := 'участник';
  project_name text := CASE WHEN p_channel = 'support' THEN 'Поддержка' ELSE 'Проект' END;
  sender_email text := '';
  cat_label text;
  body text;
  recent int := 0;
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNjQxNzY5MjAwLCJleHAiOjE5ODgxMzEyMDB9.R1Qx2bFv9WeBylfP9ufW_ohvzOLWPGTu8UhqBLZb2a0';
BEGIN
  IF p_actor_id IS NOT NULL THEN
    SELECT coalesce(nullif(p.name, ''), p.email, 'участник'), coalesce(p.email, '')
      INTO sender_name, sender_email
    FROM public.profiles p
    WHERE p.id = p_actor_id;
  END IF;

  IF p_project_id IS NOT NULL THEN
    SELECT coalesce(nullif(pr.name, ''), 'Проект') INTO project_name
    FROM public.projects pr
    WHERE pr.id = p_project_id;
  END IF;

  SELECT count(*) INTO recent
  FROM public.moderation_alerts
  WHERE actor_id IS NOT DISTINCT FROM p_actor_id
    AND created_at > now() - interval '24 hours';

  cat_label := array_to_string(p_categories, ', ');
  body :=
    'Сработало правило: <b>' || replace(coalesce(cat_label, 'стоп-слово'), '<', '') || '</b>' || chr(10) ||
    'Канал: ' || CASE WHEN p_channel = 'support' THEN 'поддержка' ELSE 'чат проекта' END || chr(10) ||
    CASE WHEN sender_email <> '' THEN 'Почта: ' || sender_email || chr(10) ELSE '' END ||
    CASE WHEN recent >= 3 THEN chr(10) || 'Повторные срабатывания за сутки: ' || recent::text || chr(10) ELSE '' END ||
    chr(10) || '<i>' || left(replace(replace(coalesce(p_excerpt, ''), '<', ''), '>', ''), 800) || '</i>';

  BEGIN
    PERFORM net.http_post(
      url := 'https://api.vizium-space.ru/functions/v1/telegram-webhook',
      body := jsonb_build_object(
        'type', 'SEND_NOTIFICATION',
        'category', 'CHAT',
        'title', CASE WHEN recent >= 3 THEN 'Модерация чата — повтор' ELSE 'Модерация чата' END,
        'senderName', coalesce(sender_name, 'участник'),
        'projectInfo', coalesce(project_name, 'Проект'),
        'message', body
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', anon_key,
        'Authorization', 'Bearer ' || anon_key
      )
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'queue_moderation_telegram failed: %', SQLERRM;
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_chat_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  hay text;
  cats text[];
  hit_needles text[];
  channel text;
  actor uuid;
  excerpt text;
  project uuid;
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    hay := coalesce(NEW.text, '') || ' ' || coalesce(NEW.attachment_url, '');
    channel := 'project';
    actor := NEW.sender_id;
    project := NEW.project_id;
    excerpt := left(coalesce(NEW.text, NEW.attachment_url, ''), 1000);
  ELSE
    hay := coalesce(NEW.payload, '') || ' ' || coalesce(NEW.attachment_url, '');
    channel := 'support';
    actor := NEW.user_id;
    project := NULL;
    excerpt := left(coalesce(NEW.payload, NEW.attachment_url, ''), 1000);
  END IF;

  SELECT coalesce(array_agg(DISTINCT s.category), '{}'),
         coalesce(array_agg(DISTINCT s.needle), '{}')
    INTO cats, hit_needles
  FROM public.scan_chat_text(hay) s;

  IF cats = '{}' THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.flagged_categories := OLD.flagged_categories;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.flagged_categories := ARRAY(SELECT DISTINCT unnest(coalesce(OLD.flagged_categories, '{}') || cats));
  ELSE
    NEW.flagged_categories := cats;
  END IF;

  INSERT INTO public.moderation_alerts (
    channel, message_id, project_id, actor_id, categories, hits, excerpt, telegram_queued
  ) VALUES (
    channel, NEW.id, project, actor, cats, hit_needles, excerpt, true
  );

  PERFORM public.queue_moderation_telegram(channel, cats, excerpt, actor, project);
  RETURN NEW;
END;
$$;

-- AFTER не может менять NEW. Переносим разметку в BEFORE, журнал+telegram в AFTER.
CREATE OR REPLACE FUNCTION public.before_chat_moderation_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  hay text;
  cats text[];
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    hay := coalesce(NEW.text, '') || ' ' || coalesce(NEW.attachment_url, '');
    IF char_length(coalesce(NEW.text, '')) > 4000 THEN
      RAISE EXCEPTION 'Сообщение слишком длинное (максимум 4000 символов).';
    END IF;
  ELSE
    hay := coalesce(NEW.payload, '') || ' ' || coalesce(NEW.attachment_url, '');
    IF char_length(coalesce(NEW.payload, '')) > 4000 THEN
      RAISE EXCEPTION 'Сообщение слишком длинное (максимум 4000 символов).';
    END IF;
  END IF;

  SELECT coalesce(array_agg(DISTINCT s.category), '{}') INTO cats
  FROM public.scan_chat_text(hay) s;

  IF TG_OP = 'UPDATE' THEN
    NEW.flagged_categories := ARRAY(
      SELECT DISTINCT unnest(coalesce(OLD.flagged_categories, '{}') || cats)
    );
  ELSE
    NEW.flagged_categories := cats;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_chat_moderation_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  hay text;
  cats text[];
  hit_needles text[];
  channel text;
  actor uuid;
  excerpt text;
  project uuid;
  newly text[];
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    hay := coalesce(NEW.text, '') || ' ' || coalesce(NEW.attachment_url, '');
    channel := 'project';
    actor := NEW.sender_id;
    project := NEW.project_id;
    excerpt := left(coalesce(NEW.text, NEW.attachment_url, ''), 1000);
  ELSE
    hay := coalesce(NEW.payload, '') || ' ' || coalesce(NEW.attachment_url, '');
    channel := 'support';
    actor := NEW.user_id;
    project := NULL;
    excerpt := left(coalesce(NEW.payload, NEW.attachment_url, ''), 1000);
  END IF;

  SELECT coalesce(array_agg(DISTINCT s.category), '{}'),
         coalesce(array_agg(DISTINCT s.needle), '{}')
    INTO cats, hit_needles
  FROM public.scan_chat_text(hay) s;

  IF cats = '{}' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    newly := ARRAY(
      SELECT unnest(cats)
      EXCEPT
      SELECT unnest(coalesce(OLD.flagged_categories, '{}'))
    );
    IF newly = '{}' AND TG_OP = 'UPDATE' THEN
      -- Повтор той же категории: всё равно пишем, если текст изменился
      IF TG_TABLE_NAME = 'messages' AND NEW.text IS NOT DISTINCT FROM OLD.text
         AND NEW.attachment_url IS NOT DISTINCT FROM OLD.attachment_url THEN
        RETURN NULL;
      END IF;
      IF TG_TABLE_NAME = 'support_messages' AND NEW.payload IS NOT DISTINCT FROM OLD.payload
         AND NEW.attachment_url IS NOT DISTINCT FROM OLD.attachment_url THEN
        RETURN NULL;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.moderation_alerts (
    channel, message_id, project_id, actor_id, categories, hits, excerpt, telegram_queued
  ) VALUES (
    channel, NEW.id, project, actor, cats, hit_needles, excerpt, true
  );

  PERFORM public.queue_moderation_telegram(channel, cats, excerpt, actor, project);
  RETURN NULL;
END;
$$;

DROP FUNCTION IF EXISTS public.after_chat_moderation();

DROP TRIGGER IF EXISTS messages_moderation_flag ON public.messages;
CREATE TRIGGER messages_moderation_flag
  BEFORE INSERT OR UPDATE OF text, attachment_url ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.before_chat_moderation_flag();

DROP TRIGGER IF EXISTS support_messages_moderation_flag ON public.support_messages;
CREATE TRIGGER support_messages_moderation_flag
  BEFORE INSERT OR UPDATE OF payload, attachment_url ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.before_chat_moderation_flag();

DROP TRIGGER IF EXISTS messages_moderation_notify ON public.messages;
CREATE TRIGGER messages_moderation_notify
  AFTER INSERT OR UPDATE OF text, attachment_url ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.after_chat_moderation_notify();

DROP TRIGGER IF EXISTS support_messages_moderation_notify ON public.support_messages;
CREATE TRIGGER support_messages_moderation_notify
  AFTER INSERT OR UPDATE OF payload, attachment_url ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.after_chat_moderation_notify();

-- 6) Окно 3 минуты: правка и удаление только автором; админ — всегда
CREATE OR REPLACE FUNCTION public.enforce_message_edit_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  window_ok boolean;
  content_changed boolean;
BEGIN
  IF public.is_platform_admin() THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.sender_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Удалять чужие сообщения нельзя';
    END IF;
    IF OLD.created_at < (now() - interval '3 minutes') THEN
      RAISE EXCEPTION 'Удаление доступно только в течение 3 минут после отправки';
    END IF;
    RETURN OLD;
  END IF;

  -- Нельзя подменять автора, проект, время отправки
  IF NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Служебные поля сообщения менять нельзя';
  END IF;

  -- Клиент не может снять флаг модерации (новые категории добавит триггер скана)
  NEW.flagged_categories := ARRAY(
    SELECT DISTINCT unnest(coalesce(OLD.flagged_categories, '{}') || coalesce(NEW.flagged_categories, '{}'))
  );

  content_changed :=
    NEW.text IS DISTINCT FROM OLD.text
    OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url;

  IF NOT content_changed THEN
    NEW.edited_at := OLD.edited_at;
    RETURN NEW;
  END IF;

  IF OLD.sender_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Редактировать чужие сообщения нельзя';
  END IF;

  window_ok := OLD.created_at >= (now() - interval '3 minutes');
  IF NOT window_ok THEN
    RAISE EXCEPTION 'Редактирование доступно только в течение 3 минут после отправки';
  END IF;

  NEW.edited_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_support_message_edit_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  window_ok boolean;
  content_changed boolean;
  is_author boolean;
BEGIN
  IF public.is_platform_admin() THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  is_author :=
    OLD.sender_type = 'user'
    AND OLD.user_id IS NOT NULL
    AND OLD.user_id IS NOT DISTINCT FROM auth.uid();

  IF TG_OP = 'DELETE' THEN
    IF NOT is_author THEN
      RAISE EXCEPTION 'Удалять чужие сообщения нельзя';
    END IF;
    IF OLD.created_at < (now() - interval '3 minutes') THEN
      RAISE EXCEPTION 'Удаление доступно только в течение 3 минут после отправки';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.guest_id IS DISTINCT FROM OLD.guest_id
     OR NEW.sender_type IS DISTINCT FROM OLD.sender_type
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Служебные поля сообщения менять нельзя';
  END IF;

  NEW.flagged_categories := ARRAY(
    SELECT DISTINCT unnest(coalesce(OLD.flagged_categories, '{}') || coalesce(NEW.flagged_categories, '{}'))
  );

  content_changed :=
    NEW.payload IS DISTINCT FROM OLD.payload
    OR NEW.attachment_url IS DISTINCT FROM OLD.attachment_url;

  IF NOT content_changed THEN
    NEW.edited_at := OLD.edited_at;
    RETURN NEW;
  END IF;

  IF NOT is_author THEN
    RAISE EXCEPTION 'Редактировать чужие сообщения нельзя';
  END IF;

  window_ok := OLD.created_at >= (now() - interval '3 minutes');
  IF NOT window_ok THEN
    RAISE EXCEPTION 'Редактирование доступно только в течение 3 минут после отправки';
  END IF;

  NEW.edited_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_edit_window ON public.messages;
CREATE TRIGGER messages_edit_window
  BEFORE UPDATE OR DELETE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_message_edit_window();

DROP TRIGGER IF EXISTS support_messages_edit_window ON public.support_messages;
CREATE TRIGGER support_messages_edit_window
  BEFORE UPDATE OR DELETE ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_support_message_edit_window();

-- 7) Антифлуд: 20 сообщений в минуту (было 40)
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
    IF n >= 20 THEN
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

REVOKE ALL ON FUNCTION public.scan_chat_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_flag_from_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_moderation_telegram(text, text[], text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_normalize_text(text) FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.moderation_alerts TO authenticated;
