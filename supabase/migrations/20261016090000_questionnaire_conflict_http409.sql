-- Optimistic version conflicts are permanent for the submitted payload.
-- SQLSTATE 40001 makes PostgREST 14 retry them without returning to the client.
-- Keep the existing authorization, revision checks and immutable answers intact.
BEGIN;
DO $patch$
DECLARE signature text; definition text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.questionnaire_save_answers(uuid,jsonb,integer,boolean,bigint)',
    'public.questionnaire_request_restart(uuid,bigint)',
    'public.questionnaire_confirm_restart(uuid,text)'
  ] LOOP
    definition := pg_get_functiondef(signature::regprocedure);
    IF position('ERRCODE=''40001''' IN definition) > 0 THEN
      EXECUTE replace(definition, 'ERRCODE=''40001''', 'ERRCODE=''PT409''');
    ELSIF position('ERRCODE=''PT409''' IN definition) = 0 THEN
      RAISE EXCEPTION 'unexpected_questionnaire_conflict_definition: %', signature;
    END IF;
  END LOOP;
END $patch$;
COMMIT;
NOTIFY pgrst, 'reload schema';
