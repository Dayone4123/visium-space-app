\set ON_ERROR_STOP on
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.test_hold_version_lock((SELECT current_version_id FROM public.files WHERE id='62000000-0000-4000-8000-000000000001'),2);
SELECT public.record_file_version_decision((SELECT current_version_id FROM public.files WHERE id='62000000-0000-4000-8000-000000000001'),'approved',NULL);
COMMIT;
