\set ON_ERROR_STOP on
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.create_file_remark((SELECT current_version_id FROM public.files WHERE id='62000000-0000-4000-8000-000000000002'),'winning concurrent remark',NULL);
SELECT pg_sleep(2);
COMMIT;
