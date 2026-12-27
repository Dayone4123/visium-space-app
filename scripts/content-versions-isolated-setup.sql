\set ON_ERROR_STOP on
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid
$$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.role', true),'')
$$;

CREATE PUBLICATION supabase_realtime;

CREATE TABLE public.profiles(
  id uuid PRIMARY KEY, role text NOT NULL, organization_id uuid, org_role text,
  permissions jsonb NOT NULL DEFAULT '[]', blocked_at timestamptz
);
CREATE TABLE public.projects(
  id uuid PRIMARY KEY, name text NOT NULL, client_id uuid REFERENCES public.profiles(id),
  designer_id uuid REFERENCES public.profiles(id), organization_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.files(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL, url text, type text NOT NULL, tab_id text NOT NULL,
  storage_path text, thumbnail_storage_path text, size bigint, uploader_id uuid REFERENCES public.profiles(id),
  upload_date timestamptz NOT NULL DEFAULT clock_timestamp(), version integer NOT NULL DEFAULT 1,
  approval_status text NOT NULL DEFAULT 'pending', client_comment text,
  approval_status_version bigint NOT NULL DEFAULT 0,
  content_validation_status text NOT NULL DEFAULT 'LEGACY', content_validation_details jsonb NOT NULL DEFAULT '{}',
  content_sha256 text
);
CREATE TABLE public.file_comments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id), body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.file_approval_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), file_id uuid NOT NULL,
  project_id uuid NOT NULL, organization_id uuid,
  actor_user_id uuid, actor_role text NOT NULL, approval_status text NOT NULL,
  approval_version bigint NOT NULL, client_comment text, file_name text NOT NULL,
  storage_path text, file_uploaded_at timestamptz, content_validation_status text,
  content_sha256 text, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(file_id,approval_version)
);
CREATE TABLE public.activity_logs(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid, project_id uuid,
  user_id uuid, action text, entity_type text, entity_id text, details jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.project_questionnaires(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid UNIQUE REFERENCES public.projects(id) ON DELETE CASCADE,
  is_completed boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.app_notifications(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_type text NOT NULL, entity_key text NOT NULL, category text NOT NULL DEFAULT 'GENERAL',
  title text NOT NULL, message text NOT NULL DEFAULT '', project_id text, tab text,
  item_names text[] NOT NULL DEFAULT '{}', read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(recipient_user_id,event_type,entity_key)
);
CREATE TABLE storage.objects(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL,
  owner_id text, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(bucket_id,name)
);
CREATE TABLE public.storage_object_validations(
  storage_object_id uuid PRIMARY KEY REFERENCES storage.objects(id) ON DELETE CASCADE,
  bucket_id text NOT NULL, object_name text NOT NULL, uploaded_by uuid,
  status text NOT NULL DEFAULT 'PENDING', sha256 text, byte_size bigint,
  details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  validated_at timestamptz, UNIQUE(bucket_id,object_name)
);

CREATE OR REPLACE FUNCTION public.is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='ADMIN')
$$;
CREATE OR REPLACE FUNCTION public.session_is_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND blocked_at IS NULL)
$$;
CREATE OR REPLACE FUNCTION public.can_view_project_tab(p_project_id uuid,p_tab_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.projects p JOIN public.profiles a ON a.id=auth.uid()
 WHERE p.id=p_project_id AND a.blocked_at IS NULL AND
 (upper(a.role)='ADMIN' OR p.client_id=auth.uid() OR p.designer_id=auth.uid()
  OR (a.organization_id IS NOT NULL AND a.organization_id=p.organization_id)))
$$;
CREATE OR REPLACE FUNCTION public.can_edit_project_tab(p_project_id uuid,p_tab_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.projects p JOIN public.profiles a ON a.id=auth.uid()
 WHERE p.id=p_project_id AND a.blocked_at IS NULL AND
 (upper(a.role)='ADMIN' OR p.designer_id=auth.uid()
  OR (a.organization_id IS NOT NULL AND a.organization_id=p.organization_id AND upper(a.role)<>'CLIENT')
  OR (p.client_id=auth.uid() AND upper(p_tab_id) IN ('QUESTIONNAIRE','CONTACT'))))
$$;
CREATE OR REPLACE FUNCTION public.apply_file_storage_validation_on_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.protect_file_storage_path() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.can_delete_vizium_storage(p_bucket text,p_name text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;

CREATE OR REPLACE FUNCTION public.bump_file_approval_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF OLD.approval_status IS DISTINCT FROM NEW.approval_status THEN NEW.approval_status_version=OLD.approval_status_version+1; END IF; RETURN NEW; END $$;
CREATE TRIGGER files_bump_approval_status_version BEFORE UPDATE OF approval_status ON public.files FOR EACH ROW EXECUTE FUNCTION public.bump_file_approval_version();
CREATE OR REPLACE FUNCTION public.record_file_approval_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF OLD.approval_status IS NOT DISTINCT FROM NEW.approval_status THEN RETURN NEW; END IF;
 INSERT INTO public.file_approval_events(file_id,project_id,organization_id,actor_user_id,actor_role,approval_status,approval_version,client_comment,file_name,storage_path,file_uploaded_at,content_validation_status,content_sha256)
 SELECT NEW.id,NEW.project_id,p.organization_id,auth.uid(),pr.role,NEW.approval_status,NEW.approval_status_version,NEW.client_comment,NEW.name,NEW.storage_path,NEW.upload_date,NEW.content_validation_status,NEW.content_sha256
 FROM public.projects p JOIN public.profiles pr ON pr.id=auth.uid() WHERE p.id=NEW.project_id;
 RETURN NEW;
END $$;
CREATE TRIGGER files_record_approval_event AFTER UPDATE OF approval_status ON public.files FOR EACH ROW WHEN(OLD.approval_status IS DISTINCT FROM NEW.approval_status) EXECUTE FUNCTION public.record_file_approval_event();
CREATE TRIGGER files_validate_storage BEFORE INSERT ON public.files FOR EACH ROW EXECUTE FUNCTION public.apply_file_storage_validation_on_insert();
CREATE TRIGGER files_protect_storage BEFORE UPDATE ON public.files FOR EACH ROW EXECUTE FUNCTION public.protect_file_storage_path();

ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_approval_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY files_select_base ON public.files FOR SELECT TO authenticated USING(public.can_view_project_tab(project_id,tab_id));
CREATE POLICY files_insert_base ON public.files FOR INSERT TO authenticated WITH CHECK(public.can_edit_project_tab(project_id,tab_id));
CREATE POLICY files_update_base ON public.files FOR UPDATE TO authenticated USING(public.can_edit_project_tab(project_id,tab_id)) WITH CHECK(public.can_edit_project_tab(project_id,tab_id));
CREATE POLICY comments_select_base ON public.file_comments FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.files f WHERE f.id=file_id AND public.can_view_project_tab(f.project_id,f.tab_id)));
CREATE POLICY approval_events_select_base ON public.file_approval_events FOR SELECT TO authenticated USING(public.can_view_project_tab(project_id,'VISUALIZATIONS'));
CREATE POLICY comments_insert_base ON public.file_comments FOR INSERT TO authenticated WITH CHECK(author_id=auth.uid() AND EXISTS(SELECT 1 FROM public.files f WHERE f.id=file_id AND public.can_view_project_tab(f.project_id,f.tab_id)));
CREATE POLICY storage_project_select_base ON storage.objects FOR SELECT TO authenticated USING(bucket_id<>'project-files' OR EXISTS(
 SELECT 1 FROM public.projects p WHERE storage.objects.name LIKE '%/projects/'||p.id::text||'/%' AND public.can_view_project_tab(p.id,split_part(storage.objects.name,'/',5))));
CREATE POLICY notifications_select_base ON public.app_notifications FOR SELECT TO authenticated USING(recipient_user_id=auth.uid());
GRANT USAGE ON SCHEMA public,storage,auth TO authenticated,anon,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.files,public.file_comments TO authenticated;
GRANT SELECT ON public.profiles,public.projects,public.project_questionnaires,public.app_notifications,public.file_approval_events,storage.objects TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public,auth TO authenticated;

INSERT INTO public.profiles(id,role) VALUES
 ('10000000-0000-4000-8000-000000000001','DESIGNER'),
 ('10000000-0000-4000-8000-000000000002','DESIGNER'),
 ('20000000-0000-4000-8000-000000000001','CLIENT'),
 ('20000000-0000-4000-8000-000000000002','CLIENT'),
 ('30000000-0000-4000-8000-000000000001','ADMIN');
INSERT INTO public.projects(id,name,designer_id,client_id,organization_id) VALUES
 ('40000000-0000-4000-8000-000000000001','P1','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001'),
 ('40000000-0000-4000-8000-000000000002','P2','10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002');
INSERT INTO public.files(id,project_id,name,type,tab_id,storage_path,size,uploader_id,version,approval_status,approval_status_version,content_validation_status,content_sha256,client_comment,upload_date) VALUES
 ('60000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','approved-old.pdf','pdf','VISUALIZATIONS','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/approved-old.pdf',111,'10000000-0000-4000-8000-000000000001',1,'approved',1,'LEGACY','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','old decision','2026-10-01T10:00:00Z'),
 ('60000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000001','pending-old.pdf','pdf','VISUALIZATIONS','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/pending-old.pdf',112,'10000000-0000-4000-8000-000000000001',1,'pending',0,'LEGACY','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',NULL,'2026-10-02T10:00:00Z'),
 ('60000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000002','other-project.pdf','pdf','VISUALIZATIONS','users/10000000-0000-4000-8000-000000000002/projects/40000000-0000-4000-8000-000000000002/VISUALIZATIONS/other-project.pdf',113,'10000000-0000-4000-8000-000000000002',1,'pending',0,'LEGACY','cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',NULL,'2026-10-03T10:00:00Z');
INSERT INTO public.file_approval_events(id,file_id,project_id,organization_id,actor_user_id,actor_role,approval_status,approval_version,client_comment,file_name,storage_path,file_uploaded_at,content_validation_status,content_sha256,occurred_at) VALUES
 ('70000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','CLIENT','approved',1,'old decision','approved-old.pdf','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/approved-old.pdf','2026-10-01T10:00:00Z','LEGACY','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','2026-10-01T11:00:00Z');
INSERT INTO public.project_questionnaires(project_id,is_completed) VALUES
 ('40000000-0000-4000-8000-000000000001',false),('40000000-0000-4000-8000-000000000002',false);
