-- A project client may themselves have a DESIGNER account. That is not authority
-- to manage somebody else's brief; require designer/studio authority in this project.
BEGIN;
CREATE OR REPLACE FUNCTION public.questionnaire_can_manage(p_project_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.session_is_active() AND public.can_edit_project_tab(p_project_id,'QUESTIONNAIRE')
  AND EXISTS(SELECT 1 FROM public.profiles a JOIN public.projects p ON p.id=p_project_id
   WHERE a.id=auth.uid() AND a.role::text='DESIGNER' AND p.client_id IS DISTINCT FROM auth.uid()
    AND ((p.designer_id=auth.uid() AND a.organization_id IS NULL)
     OR (p.organization_id IS NOT NULL AND p.organization_id=a.organization_id
      AND (a.org_role::text IN ('ORG_DIRECTOR','LEAD_DESIGNER')
       OR coalesce(a.permissions,'[]'::jsonb)?'edit:questionnaire'))))
$$;
COMMIT;
NOTIFY pgrst,'reload schema';
