-- Wave 4D: durable moderation_alerts Telegram via narrow Edge.
-- SQL detection unchanged. Remove pg_net generic SEND_NOTIFICATION + hardcoded JWT.
-- Historical alerts stay telegram_event_version = 0 (no first-notify).

ALTER TABLE public.moderation_alerts
  ADD COLUMN IF NOT EXISTS telegram_event_version integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.moderation_alerts.telegram_event_version IS
  '0 = historical / non-notifiable; 1 = Wave 4D notifiable. Never backfilled.';

COMMENT ON COLUMN public.moderation_alerts.telegram_queued IS
  'Legacy. Set true before HTTP that could fail; not a send receipt. Telegram receipt is telegram_dispatch_log.';

CREATE INDEX IF NOT EXISTS moderation_alerts_message_version_idx
  ON public.moderation_alerts (message_id, telegram_event_version, created_at, id)
  WHERE telegram_event_version = 1;

-- Clients cannot insert/update/delete alerts (re-assert; SELECT stays admin RLS).
REVOKE INSERT, UPDATE, DELETE ON TABLE public.moderation_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.moderation_alerts TO authenticated;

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
    channel, message_id, project_id, actor_id, categories, hits, excerpt,
    telegram_queued, telegram_event_version
  ) VALUES (
    channel, NEW.id, project, actor, cats, hit_needles, excerpt,
    false, 1
  );

  RETURN NULL;
END;
$$;

DROP FUNCTION IF EXISTS public.queue_moderation_telegram(text, text[], text, uuid, uuid);
