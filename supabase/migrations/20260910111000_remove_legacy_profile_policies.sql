-- Remove policies left by the pre-migration production schema. The confirmation
-- policy reads auth.users as the API role and breaks every profiles SELECT.
-- Profile deletion now goes through the audited deletion-request workflow.
DROP POLICY IF EXISTS "Anyone can delete profiles" ON public.profiles;
DROP POLICY IF EXISTS "Global Delete" ON public.profiles;
DROP POLICY IF EXISTS "Admins can delete anyone" ON public.profiles;
DROP POLICY IF EXISTS "Designers can delete clients" ON public.profiles;

DO $$
DECLARE
  legacy_policy record;
BEGIN
  FOR legacy_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'profiles'
      AND (
        coalesce(qual, '') ~* 'FROM[[:space:]]+(auth\.)?users'
        OR coalesce(with_check, '') ~* 'FROM[[:space:]]+(auth\.)?users'
      )
  LOOP
    EXECUTE format('DROP POLICY %I ON public.profiles', legacy_policy.policyname);
  END LOOP;
END
$$;
