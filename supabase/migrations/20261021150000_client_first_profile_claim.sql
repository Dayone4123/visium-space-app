BEGIN;
CREATE OR REPLACE FUNCTION public.is_verified_first_client_claim(p_email text,p_client_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT pg_trigger_depth()>1 AND p_client_id=auth.uid() AND public.session_is_active()
 AND EXISTS(SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
  WHERE p.id=p_client_id AND upper(p.role)='CLIENT' AND u.email_confirmed_at IS NOT NULL
  AND nullif(lower(btrim(p_email)),'')=lower(btrim(u.email))
  AND lower(btrim(p.email))=lower(btrim(u.email)))
$$;
REVOKE ALL ON FUNCTION public.is_verified_first_client_claim(text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.is_verified_first_client_claim(text,uuid) TO authenticated;
-- The first profile INSERT may claim only invitations already addressed to that
-- verified client. This is not permission to change project parties via the API.
DO $$ DECLARE body text; needle text:='  IF TG_OP = ''UPDATE'' THEN'; BEGIN
 SELECT pg_get_functiondef('public.protect_project_parties()'::regprocedure) INTO body;
 IF position('verified_first_profile_claim' in body)=0 THEN
  IF position(needle in body)=0 THEN RAISE EXCEPTION 'unexpected_project_party_guard'; END IF;
  body:=replace(body,needle,$guard$
  -- verified_first_profile_claim: nested project update from own profile creation.
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1
     AND OLD.client_id IS NULL AND NEW.client_id = auth.uid()
     AND public.session_is_active()
     AND (to_jsonb(NEW) - 'client_id') = (to_jsonb(OLD) - 'client_id')
     AND public.is_verified_first_client_claim(OLD.client_email,NEW.client_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN$guard$);
  EXECUTE body;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.link_projects_to_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF upper(NEW.role) IS DISTINCT FROM 'CLIENT' OR NOT EXISTS(
  SELECT 1 FROM auth.users u WHERE u.id=NEW.id AND u.email_confirmed_at IS NOT NULL
  AND nullif(lower(btrim(NEW.email)),'')=lower(btrim(u.email))
 ) THEN RETURN NEW; END IF;
 UPDATE public.projects SET client_id=NEW.id
 WHERE client_id IS NULL AND nullif(lower(btrim(client_email)),'')=lower(btrim(NEW.email));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.link_projects_to_new_user() FROM PUBLIC,anon,authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
