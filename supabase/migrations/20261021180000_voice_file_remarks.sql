BEGIN;
ALTER TABLE public.file_remarks
  ADD COLUMN IF NOT EXISTS audio_path text,
  ADD COLUMN IF NOT EXISTS audio_duration_seconds integer,
  ADD COLUMN IF NOT EXISTS voice_request_id uuid,
  ADD COLUMN IF NOT EXISTS transcript text,
  ADD COLUMN IF NOT EXISTS transcription_status text,
  ADD COLUMN IF NOT EXISTS transcription_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS transcription_requested_by uuid,
  ADD COLUMN IF NOT EXISTS transcription_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS transcription_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transcription_error text;
CREATE UNIQUE INDEX IF NOT EXISTS file_remark_voice_request_unique ON public.file_remarks(voice_request_id) WHERE voice_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS file_remark_voice_path_unique ON public.file_remarks(audio_path) WHERE audio_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS file_remark_transcription_queue ON public.file_remarks(transcription_status,transcription_requested_at)
 WHERE transcription_status IN ('PENDING','PROCESSING');
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.file_remarks'::regclass AND conname='file_remark_voice_shape') THEN
ALTER TABLE public.file_remarks ADD CONSTRAINT file_remark_voice_shape CHECK (
 (audio_path IS NULL AND audio_duration_seconds IS NULL AND transcription_status IS NULL)
 OR (audio_path IS NOT NULL AND audio_duration_seconds BETWEEN 1 AND 300
 AND transcription_status IN ('IDLE','PENDING','PROCESSING','DONE','FAILED')));
END IF;
IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.file_remarks'::regclass AND conname='file_remark_transcript_size') THEN
ALTER TABLE public.file_remarks ADD CONSTRAINT file_remark_transcript_size CHECK (transcript IS NULL OR char_length(transcript)<=24000);
END IF; END $$;

-- This name is reserved for version-bound recordings, not ordinary documents.
CREATE OR REPLACE FUNCTION public.can_read_voice_remark_object(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_name NOT LIKE '%/voice-remarks/%' OR (
 public.session_is_active() AND EXISTS (
 SELECT 1 FROM public.file_remarks r JOIN public.files f ON f.id=r.file_id
 JOIN public.file_versions v ON v.id=r.file_version_id JOIN public.projects p ON p.id=f.project_id
 JOIN public.profiles a ON a.id=auth.uid()
 WHERE r.audio_path=p_name AND public.can_view_project_tab(f.project_id,f.tab_id)
 AND (upper(a.role)<>'CLIENT' OR (p.client_id=auth.uid() AND v.client_visible_at IS NOT NULL))
 ));
$$;
REVOKE ALL ON FUNCTION public.can_read_voice_remark_object(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_read_voice_remark_object(text) TO authenticated,service_role;
DROP POLICY IF EXISTS voice_remark_private_read ON storage.objects;
CREATE POLICY voice_remark_private_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING (bucket_id<>'project-files' OR public.can_read_voice_remark_object(name));
CREATE OR REPLACE FUNCTION public.voice_remark_object_is_attached(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.file_remarks WHERE audio_path=p_name);
$$;
REVOKE ALL ON FUNCTION public.voice_remark_object_is_attached(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.voice_remark_object_is_attached(text) TO authenticated,service_role;
DROP POLICY IF EXISTS voice_remark_keep_recording ON storage.objects;
CREATE POLICY voice_remark_keep_recording ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING (bucket_id<>'project-files' OR NOT public.voice_remark_object_is_attached(name));

CREATE OR REPLACE FUNCTION public.create_voice_file_remark(p_file_version_id uuid,p_audio_path text,p_duration integer,p_request_id uuid)
RETURNS public.file_remarks LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE f public.files%ROWTYPE; r public.file_remarks%ROWTYPE;
BEGIN
 IF NOT public.session_is_active() OR p_request_id IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 SELECT * INTO r FROM public.file_remarks WHERE voice_request_id=p_request_id;
 IF FOUND THEN
   IF r.author_user_id<>auth.uid() OR r.file_version_id<>p_file_version_id OR r.audio_path<>p_audio_path
   OR NOT EXISTS(SELECT 1 FROM public.files fl JOIN public.projects pr ON pr.id=fl.project_id
     WHERE fl.id=r.file_id AND pr.client_id=auth.uid() AND public.can_view_project_tab(fl.project_id,fl.tab_id))
   THEN RAISE EXCEPTION 'voice_request_conflict' USING ERRCODE='42501'; END IF;
   RETURN r;
 END IF;
 SELECT fl.* INTO f FROM public.files fl JOIN public.file_versions v ON v.file_id=fl.id WHERE v.id=p_file_version_id;
 IF f.id IS NULL OR f.tab_id NOT IN ('VISUALIZATIONS','LAYOUTS')
 OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='CLIENT')
 OR p_duration IS NULL OR p_duration NOT BETWEEN 1 AND 300 OR p_audio_path IS NULL
 OR p_audio_path NOT IN (
 auth.uid()::text||'/projects/'||f.project_id::text||'/'||f.tab_id||'/voice-remarks/'||p_request_id::text||'.webm',
 auth.uid()::text||'/projects/'||f.project_id::text||'/'||f.tab_id||'/voice-remarks/'||p_request_id::text||'.m4a',
 auth.uid()::text||'/projects/'||f.project_id::text||'/'||f.tab_id||'/voice-remarks/'||p_request_id::text||'.ogg')
 THEN RAISE EXCEPTION 'voice_remark_forbidden' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.storage_object_validations val WHERE val.bucket_id='project-files'
 AND val.object_name=p_audio_path AND val.status IN ('FORMAT_VERIFIED','SCREENED') AND val.byte_size BETWEEN 400 AND 10485760)
 THEN RAISE EXCEPTION 'voice_not_verified' USING ERRCODE='23514'; END IF;
 -- Reuse current version, client, tab permissions and approval serialization.
 r:=public.create_file_remark(p_file_version_id,'Голосовое замечание',NULL);
 UPDATE public.file_remarks SET audio_path=p_audio_path,audio_duration_seconds=p_duration,
 voice_request_id=p_request_id,transcription_status='IDLE' WHERE id=r.id RETURNING * INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.create_voice_file_remark(uuid,text,integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_voice_file_remark(uuid,text,integer,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_voice_remark_transcription(p_remark_id uuid)
RETURNS public.file_remarks LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.file_remarks%ROWTYPE; f public.files%ROWTYPE;
BEGIN
 IF NOT public.session_is_active() THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.file_remarks WHERE id=p_remark_id FOR UPDATE;
 SELECT * INTO f FROM public.files WHERE id=r.file_id;
 IF r.id IS NULL OR r.audio_path IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=auth.uid() AND upper(a.role)='DESIGNER')
 OR NOT public.can_view_project_tab(f.project_id,f.tab_id) OR NOT public.can_edit_project_tab(f.project_id,f.tab_id)
 THEN RAISE EXCEPTION 'transcription_forbidden' USING ERRCODE='42501'; END IF;
 IF r.transcription_status IN ('PENDING','PROCESSING','DONE') THEN RETURN r; END IF;
 IF r.transcription_attempts>=3 THEN RAISE EXCEPTION 'transcription_attempt_limit' USING ERRCODE='54000'; END IF;
 IF (SELECT count(*) FROM public.file_remarks WHERE transcription_requested_by=auth.uid() AND transcription_requested_at>now()-interval '1 hour')>=20
 THEN RAISE EXCEPTION 'transcription_rate_limit' USING ERRCODE='54000'; END IF;
 UPDATE public.file_remarks SET transcription_status='PENDING',transcription_error=NULL,
 transcription_requested_at=clock_timestamp(),transcription_requested_by=auth.uid(),transcription_attempts=transcription_attempts+1
 WHERE id=r.id RETURNING * INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.request_voice_remark_transcription(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_voice_remark_transcription(uuid) TO authenticated;

DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='vizium_voice_worker') THEN CREATE ROLE vizium_voice_worker NOLOGIN; END IF; END $$;
GRANT USAGE ON SCHEMA public TO vizium_voice_worker;
CREATE OR REPLACE FUNCTION public.claim_voice_remark_transcription()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r public.file_remarks%ROWTYPE; digest text;
BEGIN
 UPDATE public.file_remarks SET transcription_status='FAILED',transcription_error='worker_interrupted'
 WHERE transcription_status='PROCESSING' AND transcription_started_at<now()-interval '15 minutes';
 SELECT vr.* INTO r FROM public.file_remarks vr WHERE vr.transcription_status='PENDING'
 ORDER BY vr.transcription_requested_at FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=r.transcription_requested_by AND upper(a.role)='DESIGNER' AND a.blocked_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.files f WHERE f.id=r.file_id AND public.can_receive_max_project_target(r.transcription_requested_by,f.project_id,f.tab_id,f.id,r.file_version_id))
 THEN UPDATE public.file_remarks SET transcription_status='FAILED',transcription_error='access_revoked' WHERE id=r.id; RETURN NULL; END IF;
 SELECT sha256 INTO digest FROM public.storage_object_validations WHERE bucket_id='project-files' AND object_name=r.audio_path AND status IN ('FORMAT_VERIFIED','SCREENED') AND byte_size BETWEEN 400 AND 10485760;
 IF digest IS NULL THEN UPDATE public.file_remarks SET transcription_status='FAILED',transcription_error='audio_unavailable' WHERE id=r.id; RETURN NULL; END IF;
 UPDATE public.file_remarks SET transcription_status='PROCESSING',transcription_started_at=clock_timestamp() WHERE id=r.id;
 RETURN jsonb_build_object('id',r.id,'path',r.audio_path,'sha256',digest);
END $$;
CREATE OR REPLACE FUNCTION public.finish_voice_remark_transcription(p_id uuid,p_text text,p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE public.file_remarks SET transcript=CASE WHEN p_error IS NULL THEN left(p_text,24000) ELSE NULL END,
 transcription_status=CASE WHEN p_error IS NULL AND length(btrim(p_text))>0 THEN 'DONE' ELSE 'FAILED' END,
 transcription_error=CASE WHEN p_error IS NULL AND length(btrim(p_text))>0 THEN NULL ELSE 'recognition_failed' END
 WHERE id=p_id AND transcription_status='PROCESSING';
END $$;
REVOKE ALL ON FUNCTION public.claim_voice_remark_transcription() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.finish_voice_remark_transcription(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_voice_remark_transcription(),public.finish_voice_remark_transcription(uuid,text,text) TO vizium_voice_worker;
-- Keep the author's normal project prefix in the existing archive manifest even
-- after the designer has replaced the project's client. Never collect other projects.
DO $$ DECLARE definition text; needle text:='SELECT v.uploader_id FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id=p_project_id';
BEGIN
 definition:=pg_get_functiondef('public.project_deletion_collect_sources(uuid)'::regprocedure);
 IF position('voice_remark_authors' in definition)=0 THEN
   IF position(needle in definition)=0 THEN RAISE EXCEPTION 'voice_archive_collector_shape_changed'; END IF;
   definition:=replace(definition,needle,needle||E'\n    UNION\n    SELECT vr.author_user_id FROM public.file_remarks vr WHERE vr.project_id=p_project_id AND vr.audio_path IS NOT NULL -- voice_remark_authors');
   EXECUTE definition;
 END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
