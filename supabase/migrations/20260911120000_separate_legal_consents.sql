-- Расширяет модель новых согласий, сохраняя исторические типы и записи.
ALTER TABLE public.consent_logs
  DROP CONSTRAINT IF EXISTS consent_logs_consent_type_check;
ALTER TABLE public.consent_logs
  ADD CONSTRAINT consent_logs_consent_type_check
  CHECK (consent_type IN (
    'PRIVACY_POLICY', 'PERSONAL_DATA_CONSENT', 'TERMS_OF_SERVICE',
    'DATA_TRANSFER', 'MARKETING_CONSENT', 'MARKETING'
  ));

ALTER TABLE public.legal_documents
  DROP CONSTRAINT IF EXISTS legal_documents_doc_type_check;
ALTER TABLE public.legal_documents
  ADD CONSTRAINT legal_documents_doc_type_check
  CHECK (doc_type IN (
    'PRIVACY_POLICY', 'PERSONAL_DATA_CONSENT', 'TERMS_OF_SERVICE',
    'DATA_TRANSFER', 'MARKETING_CONSENT'
  ));

CREATE TABLE IF NOT EXISTS public.consent_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  consent_type text NOT NULL CHECK (consent_type = 'MARKETING_CONSENT'),
  event_type text NOT NULL CHECK (event_type IN ('GRANTED', 'WITHDRAWN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'profile'
);

CREATE INDEX IF NOT EXISTS consent_status_events_user_created_idx
  ON public.consent_status_events (user_id, created_at DESC);

ALTER TABLE public.consent_status_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "consent_status_events_select_own" ON public.consent_status_events;
CREATE POLICY "consent_status_events_select_own"
  ON public.consent_status_events FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "consent_status_events_select_admin" ON public.consent_status_events;
CREATE POLICY "consent_status_events_select_admin"
  ON public.consent_status_events FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'ADMIN'
  ));

REVOKE INSERT, UPDATE, DELETE ON public.consent_status_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.consent_status_events TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_consent_status_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'consent_status_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS consent_status_events_immutable ON public.consent_status_events;
CREATE TRIGGER consent_status_events_immutable
  BEFORE UPDATE OR DELETE ON public.consent_status_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_consent_status_event_mutation();

CREATE OR REPLACE FUNCTION public.revoke_marketing_consent()
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
  event_time timestamptz := now();
  was_enabled boolean;
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'authentication required';
  END IF;

  SELECT consent_marketing INTO was_enabled
  FROM public.profiles
  WHERE id = actor
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile not found';
  END IF;

  IF COALESCE(was_enabled, false) THEN
    INSERT INTO public.consent_status_events
      (user_id, consent_type, event_type, created_at, source)
    VALUES
      (actor, 'MARKETING_CONSENT', 'WITHDRAWN', event_time, 'profile');

    UPDATE public.profiles
    SET consent_marketing = false
    WHERE id = actor;
  END IF;

  RETURN event_time;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_marketing_consent() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_marketing_consent() TO authenticated;
