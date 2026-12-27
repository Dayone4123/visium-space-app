-- Telegram moderation payload: role + project title + excerpt only.
-- Do not send profile.name, email, or attachment_url/storage paths.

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
  sender_role text := 'Участник';
  project_name text := CASE WHEN p_channel = 'support' THEN 'Поддержка' ELSE 'Проект' END;
  cat_label text;
  excerpt text;
  body text;
  recent int := 0;
  anon_key text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNjQxNzY5MjAwLCJleHAiOjE5ODgxMzEyMDB9.R1Qx2bFv9WeBylfP9ufW_ohvzOLWPGTu8UhqBLZb2a0';
BEGIN
  IF p_actor_id IS NOT NULL THEN
    SELECT CASE p.role
      WHEN 'DESIGNER' THEN 'Дизайнер'
      WHEN 'ADMIN' THEN 'Администратор'
      WHEN 'CLIENT' THEN 'Клиент'
      ELSE 'Участник'
    END
      INTO sender_role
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
  excerpt := nullif(btrim(coalesce(p_excerpt, '')), '');
  IF excerpt IS NULL OR excerpt IN ('', 'Вложение без текста.') THEN
    excerpt := 'Вложение без текста.';
  ELSIF excerpt ~ '://' AND position(' ' in excerpt) = 0 THEN
    excerpt := 'Вложение без текста.';
  ELSIF excerpt LIKE '%/%' AND position(' ' in excerpt) = 0 THEN
    excerpt := 'Вложение без текста.';
  ELSE
    excerpt := left(replace(replace(excerpt, '<', ''), '>', ''), 800);
  END IF;

  body :=
    'Модерация чата.' || chr(10) ||
    'Проект: «' || replace(coalesce(project_name, 'Проект'), '<', '') || '»' || chr(10) ||
    'Роль: ' || coalesce(sender_role, 'Участник') || chr(10) ||
    'Категория: <b>' || replace(coalesce(cat_label, 'стоп-слово'), '<', '') || '</b>' ||
    CASE WHEN recent >= 3 THEN chr(10) || 'Повторные срабатывания за сутки: ' || recent::text ELSE '' END ||
    chr(10) || chr(10) || excerpt;

  BEGIN
    PERFORM net.http_post(
      url := 'https://api.vizium-space.ru/functions/v1/telegram-webhook',
      body := jsonb_build_object(
        'type', 'SEND_NOTIFICATION',
        'category', 'CHAT',
        'title', CASE WHEN recent >= 3 THEN 'Модерация чата — повтор' ELSE 'Модерация чата' END,
        'projectId', p_project_id,
        'tab', CASE WHEN p_channel = 'support' THEN NULL ELSE 'CONTACT' END,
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
  message_text text;
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    hay := coalesce(NEW.text, '') || ' ' || coalesce(NEW.attachment_url, '');
    channel := 'project';
    actor := NEW.sender_id;
    project := NEW.project_id;
    message_text := NEW.text;
  ELSE
    hay := coalesce(NEW.payload, '') || ' ' || coalesce(NEW.attachment_url, '');
    channel := 'support';
    actor := NEW.user_id;
    project := NULL;
    message_text := NEW.payload;
  END IF;

  excerpt := left(nullif(btrim(coalesce(message_text, '')), ''), 1000);
  IF excerpt IS NULL THEN
    excerpt := 'Вложение без текста.';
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
