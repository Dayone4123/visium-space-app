-- Approving a user-deletion request inserts deletion_archives first, then
-- delete_user_internal removes that user's deletion_requests. The archive FK
-- was ON DELETE SET NULL, so the delete rewrote request_id. Archive history
-- allows only the first status change, and the whole user delete aborted.
-- Keep a request that an archive already points at. Unreferenced requests,
-- including the self-delete receipt created in the same transaction, still go.

ALTER TABLE public.deletion_requests
  ALTER COLUMN user_id DROP NOT NULL;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'deletion_archives'
      AND c.contype = 'f'
      AND pg_get_constraintdef(c.oid) ILIKE '%deletion_requests%'
  LOOP
    EXECUTE format('ALTER TABLE public.deletion_archives DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.deletion_archives
  DROP CONSTRAINT IF EXISTS deletion_archives_request_id_fkey;

ALTER TABLE public.deletion_archives
  ADD CONSTRAINT deletion_archives_request_id_fkey
  FOREIGN KEY (request_id) REFERENCES public.deletion_requests(id)
  ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.delete_user_internal(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  DELETE FROM public.files WHERE uploader_id = target_user_id;

  UPDATE public.deletion_requests AS r
  SET user_id = NULL
  WHERE r.user_id = delete_user_internal.target_user_id
    AND EXISTS (
      SELECT 1
      FROM public.deletion_archives AS a
      WHERE a.request_id = r.id
    );

  DELETE FROM public.deletion_requests WHERE user_id = delete_user_internal.target_user_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.deletion_archives AS a
      WHERE a.request_id = deletion_requests.id
    );

  DELETE FROM public.support_messages WHERE user_id = target_user_id;
  DELETE FROM public.messages WHERE sender_id = target_user_id;
  DELETE FROM public.profiles WHERE id = target_user_id;
  DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_internal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_internal(uuid) TO service_role;

COMMENT ON FUNCTION public.delete_user_internal(uuid) IS
  'Internal hard-delete cleanup. No authz. Keeps deletion_requests already referenced by deletion_archives. Called only by delete_user_securely and terminate_own_account wrappers.';

-- A FAILED archive is excluded from the active operation_key index, so an open
-- tab running the previous client can insert a second row for the same request
-- and then purge source storage. Reject that insert. Rows with no request stay
-- allowed, and an existing duplicate is not rewritten by this migration.
CREATE OR REPLACE FUNCTION public.reject_duplicate_deletion_archive_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP IS DISTINCT FROM 'INSERT' THEN
    RAISE EXCEPTION 'deletion_archive_request_guard';
  END IF;
  IF NEW.request_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('vizium-deletion-archive-request'),
    hashtext(NEW.request_id::text)
  );

  IF EXISTS (
    SELECT 1
    FROM public.deletion_archives
    WHERE request_id = NEW.request_id
  ) THEN
    RAISE EXCEPTION 'deletion_archive_request_exists' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.reject_duplicate_deletion_archive_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_duplicate_deletion_archive_request() TO authenticated, service_role;

DROP TRIGGER IF EXISTS reject_duplicate_deletion_archive_request ON public.deletion_archives;
CREATE TRIGGER reject_duplicate_deletion_archive_request
  BEFORE INSERT ON public.deletion_archives
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_duplicate_deletion_archive_request();
