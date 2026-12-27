-- FINAL GENERIC CLEANUP: guest support notice historical gate.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not backfill historical support_messages.
-- Does not embed service_role / JWT secrets. No pg_net.

ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS guest_notice_version integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.support_messages.guest_notice_version IS
  '0 = historical / cabinet / admin / non-notifiable guest row; 1 = guest-support site message eligible for GUEST_SUPPORT_MESSAGE. Never backfilled. Not a send receipt.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'support_messages_guest_notice_version_chk'
  ) THEN
    ALTER TABLE public.support_messages
      ADD CONSTRAINT support_messages_guest_notice_version_chk
      CHECK (guest_notice_version IN (0, 1));
  END IF;
END $$;

-- Column-level revoke is extra belt-and-suspenders. Table-level INSERT/UPDATE
-- for authenticated support flows is preserved; the trigger is the real wall.
REVOKE INSERT (guest_notice_version), UPDATE (guest_notice_version)
  ON public.support_messages FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_support_guest_notice_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  caller_role text := coalesce(current_setting('role', true), '');
  client_role boolean :=
    current_user IN ('authenticated', 'anon')
    OR caller_role IN ('authenticated', 'anon');
  guest_origin boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.guest_notice_version := OLD.guest_notice_version;
    RETURN NEW;
  END IF;

  guest_origin :=
    NEW.guest_id IS NOT NULL
    AND NEW.user_id IS NULL
    AND coalesce(NEW.sender_type, '') = 'user';

  IF client_role OR NOT guest_origin THEN
    NEW.guest_notice_version := 0;
  ELSIF NEW.guest_notice_version IS NULL THEN
    NEW.guest_notice_version := 0;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS support_messages_guest_notice_version ON public.support_messages;
CREATE TRIGGER support_messages_guest_notice_version
  BEFORE INSERT OR UPDATE ON public.support_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_support_guest_notice_version();

COMMENT ON FUNCTION public.protect_support_guest_notice_version() IS
  'Clients cannot forge guest_notice_version=1. Only trusted guest-origin INSERT (guest_id set, user_id null, sender_type=user) may store 1. UPDATE always freezes the stored value.';

NOTIFY pgrst, 'reload schema';
