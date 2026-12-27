-- Program 5: bind chat/support sender identity to auth.uid().
-- Idempotent. Does not change legal document text.

CREATE OR REPLACE FUNCTION public.protect_support_sender_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('service_role', 'supabase_admin', 'postgres')
     OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF public.is_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.sender_type IS DISTINCT FROM OLD.sender_type
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.guest_id IS DISTINCT FROM OLD.guest_id THEN
      RAISE EXCEPTION 'Нельзя менять отправителя сообщения поддержки';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.sender_type IS DISTINCT FROM 'user' THEN
    RAISE EXCEPTION 'Нельзя выдавать себя за поддержку';
  END IF;
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Нельзя писать в чужой диалог поддержки';
  END IF;
  IF NEW.guest_id IS NOT NULL THEN
    RAISE EXCEPTION 'Гостевые сообщения только через сервис';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS support_messages_protect_sender ON public.support_messages;
CREATE TRIGGER support_messages_protect_sender
  BEFORE INSERT OR UPDATE ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_support_sender_identity();

CREATE OR REPLACE FUNCTION public.protect_message_sender()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('service_role', 'supabase_admin', 'postgres')
     OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.is_platform_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.sender_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Нельзя отправлять сообщения от чужого имени';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_protect_sender ON public.messages;
CREATE TRIGGER messages_protect_sender
  BEFORE INSERT OR UPDATE OF sender_id ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_message_sender();

CREATE OR REPLACE FUNCTION public.protect_project_parties()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF public.is_platform_admin() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.designer_id IS DISTINCT FROM OLD.designer_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      IF OLD.designer_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Стороны проекта может менять ведущий дизайнер или администратор';
      END IF;
    END IF;
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      IF NEW.organization_id IS NOT NULL
         AND NEW.organization_id IS DISTINCT FROM public.current_org_id() THEN
        RAISE EXCEPTION 'Нельзя присвоить проект чужой организации';
      END IF;
      IF OLD.organization_id IS NOT NULL
         AND NEW.organization_id IS NULL
         AND NOT public.is_org_director(OLD.organization_id) THEN
        RAISE EXCEPTION 'Отвязать проект от студии может директор';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.designer_id IS DISTINCT FROM auth.uid() AND NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Проект создаёт только дизайнер своей учётки';
    END IF;
    IF NEW.organization_id IS NOT NULL
       AND NEW.organization_id IS DISTINCT FROM public.current_org_id() THEN
      RAISE EXCEPTION 'Нельзя создать проект в чужой организации';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_support_sender_identity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_message_sender() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
