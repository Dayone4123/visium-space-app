\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION public.test_hold_version_lock(p_id uuid,p_seconds numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN PERFORM 1 FROM public.file_versions WHERE id=p_id FOR UPDATE; PERFORM pg_sleep(p_seconds); END $$;
GRANT EXECUTE ON FUNCTION public.test_hold_version_lock(uuid,numeric) TO authenticated;
UPDATE public.projects SET client_id='20000000-0000-4000-8000-000000000001' WHERE id='40000000-0000-4000-8000-000000000001';
INSERT INTO storage.objects(id,bucket_id,name,owner_id,metadata) VALUES
 ('82000000-0000-4000-8000-000000000001','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/race-approval.pdf','10000000-0000-4000-8000-000000000001','{"size":401}'),
 ('82000000-0000-4000-8000-000000000002','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/race-remark.pdf','10000000-0000-4000-8000-000000000001','{"size":402}');
INSERT INTO public.storage_object_validations(storage_object_id,bucket_id,object_name,uploaded_by,status,sha256,byte_size,validated_at) VALUES
 ('82000000-0000-4000-8000-000000000001','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/race-approval.pdf','10000000-0000-4000-8000-000000000001','FORMAT_VERIFIED',repeat('1',64),401,clock_timestamp()),
 ('82000000-0000-4000-8000-000000000002','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/race-remark.pdf','10000000-0000-4000-8000-000000000001','FORMAT_VERIFIED',repeat('2',64),402,clock_timestamp());
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
INSERT INTO public.files(id,project_id,name,type,tab_id,storage_path,size,uploader_id,content_validation_status,content_sha256) VALUES
 ('62000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','race-approval.pdf','pdf','VISUALIZATIONS','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/race-approval.pdf',401,'10000000-0000-4000-8000-000000000001','FORMAT_VERIFIED',repeat('1',64)),
 ('62000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000001','race-remark.pdf','pdf','VISUALIZATIONS','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/race-remark.pdf',402,'10000000-0000-4000-8000-000000000001','FORMAT_VERIFIED',repeat('2',64));
SELECT public.submit_file_version_for_review(current_version_id) FROM public.files WHERE id='62000000-0000-4000-8000-000000000001';
SELECT public.submit_file_version_for_review(current_version_id) FROM public.files WHERE id='62000000-0000-4000-8000-000000000002';
RESET ROLE;
