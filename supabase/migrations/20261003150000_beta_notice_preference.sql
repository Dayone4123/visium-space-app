-- Durable per-profile opt-out for the beta-mode notice.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS beta_notice_opt_out boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.dismiss_own_beta_notice()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.profiles
  SET beta_notice_opt_out = true
  WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.dismiss_own_beta_notice() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_own_beta_notice() TO authenticated;

COMMENT ON COLUMN public.profiles.beta_notice_opt_out IS
  'User chose not to see the beta-mode notice again.';
