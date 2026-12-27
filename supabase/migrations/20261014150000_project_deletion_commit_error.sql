-- Diagnostic state only. Does not start or execute any deletion.
BEGIN;
ALTER TABLE public.project_deletion_jobs ADD COLUMN run_token uuid, ADD COLUMN run_expires_at timestamptz;
CREATE FUNCTION public.project_deletion_acquire_run(p_job_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE token uuid:=gen_random_uuid(); BEGIN
 PERFORM public.project_deletion_require_admin();
 -- Longer than the existing workerTimeoutMs=10 minutes; a live worker never loses its lease.
 UPDATE public.project_deletion_jobs SET run_token=token,run_expires_at=clock_timestamp()+interval '12 minutes'
 WHERE id=p_job_id AND (run_token IS NULL OR run_expires_at<=clock_timestamp());
 IF NOT FOUND THEN RETURN NULL;END IF;RETURN token;
END $$;
CREATE FUNCTION public.project_deletion_release_run(p_job_id uuid,p_token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM public.project_deletion_require_admin();
 UPDATE public.project_deletion_jobs SET run_token=NULL,run_expires_at=NULL WHERE id=p_job_id AND run_token=p_token;
END $$;
REVOKE ALL ON FUNCTION public.project_deletion_acquire_run(uuid),public.project_deletion_release_run(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_acquire_run(uuid),public.project_deletion_release_run(uuid,uuid) TO authenticated;
CREATE FUNCTION public.project_deletion_record_commit_error(p_job_id uuid,p_error_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM public.project_deletion_require_admin();
 IF p_error_code NOT IN ('client_upgrade_required','database_delete_failed') THEN RAISE EXCEPTION 'project_deletion_bad_input';END IF;
 PERFORM 1 FROM public.project_deletion_jobs WHERE id=p_job_id FOR UPDATE;
 UPDATE public.project_deletion_jobs SET error_code=p_error_code WHERE id=p_job_id AND status='ready_for_database_delete';
END $$;
REVOKE ALL ON FUNCTION public.project_deletion_record_commit_error(uuid,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_record_commit_error(uuid,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
