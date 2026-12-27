-- Studio/independent designer directory. Only whitelisted public data enters proposals.
BEGIN;
CREATE TABLE public.procurement_shops (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
 organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
 CHECK ((owner_id IS NOT NULL AND organization_id IS NULL) OR (owner_id IS NULL AND organization_id IS NOT NULL)),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
 categories text NOT NULL DEFAULT '', website text NOT NULL DEFAULT '',
 address text NOT NULL DEFAULT '', contact text NOT NULL DEFAULT '',
 instructions text NOT NULL DEFAULT '', client_terms text NOT NULL DEFAULT '',
 partner_reward boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.procurement_shop_internal (
 shop_id uuid PRIMARY KEY REFERENCES public.procurement_shops(id) ON DELETE CASCADE,
 reward_kind text NOT NULL DEFAULT 'none' CHECK(reward_kind IN ('none','percent','fixed')),
 reward_amount numeric CHECK(reward_amount>=0 AND reward_amount<=100000000),
 confirmation text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
 CHECK(reward_kind<>'percent' OR reward_amount<=100)
);
CREATE FUNCTION public.procurement_shop_staff(p_owner uuid,p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.session_is_active() AND EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=auth.uid()
  AND a.role::text='DESIGNER' AND ((p_org IS NULL AND a.id=p_owner AND a.organization_id IS NULL)
   OR (p_org IS NOT NULL AND a.organization_id=p_org AND
    (a.org_role::text IN ('ORG_DIRECTOR','LEAD_DESIGNER') OR coalesce(a.permissions,'[]'::jsonb)?'edit:procurement'))))
$$;
REVOKE ALL ON FUNCTION public.procurement_shop_staff(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_shop_staff(uuid,uuid) TO authenticated;
ALTER TABLE public.procurement_shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_shop_internal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.procurement_shops,public.procurement_shop_internal FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.procurement_shops,public.procurement_shop_internal TO authenticated;
CREATE POLICY shop_staff_read ON public.procurement_shops FOR SELECT TO authenticated
 USING(public.procurement_shop_staff(owner_id,organization_id));
CREATE POLICY shop_internal_staff_read ON public.procurement_shop_internal FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.procurement_shops s WHERE s.id=shop_id AND public.procurement_shop_staff(s.owner_id,s.organization_id)));

CREATE FUNCTION public.procurement_shop_scope(p_project_id uuid) RETURNS public.projects
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects;
BEGIN
 SELECT * INTO p FROM public.projects WHERE id=p_project_id;
 IF NOT FOUND OR NOT public.can_edit_project_tab(p_project_id,'PROCUREMENT')
  OR NOT public.procurement_shop_staff(p.designer_id,p.organization_id) THEN
  RAISE EXCEPTION 'shop_directory_forbidden' USING ERRCODE='42501'; END IF;
 RETURN p;
END $$;
REVOKE ALL ON FUNCTION public.procurement_shop_scope(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.procurement_shop_list(p_project_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects; result jsonb;
BEGIN
 p:=public.procurement_shop_scope(p_project_id);
 SELECT coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('internal',to_jsonb(i)-'shop_id') ORDER BY s.name),'[]'::jsonb)
 INTO result FROM public.procurement_shops s JOIN public.procurement_shop_internal i ON i.shop_id=s.id
 WHERE (p.organization_id IS NOT NULL AND s.organization_id=p.organization_id)
  OR (p.organization_id IS NULL AND s.organization_id IS NULL AND s.owner_id=p.designer_id);
 RETURN result;
END $$;

CREATE FUNCTION public.procurement_shop_save(p_project_id uuid,p_shop_id uuid,p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects; s public.procurement_shops; sid uuid; k text; t text; amount numeric; kind text;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 p:=public.procurement_shop_scope(p_project_id);
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>20000
  OR length(btrim(coalesce(p_data->>'name',''))) NOT BETWEEN 1 AND 200 THEN
  RAISE EXCEPTION 'invalid_shop_name' USING ERRCODE='22023'; END IF;
 FOREACH k IN ARRAY ARRAY['categories','website','address','contact','instructions','client_terms'] LOOP
  t:=coalesce(p_data->>k,'');
  IF length(t)>2000 THEN RAISE EXCEPTION 'shop_field_too_long' USING ERRCODE='22023';END IF;
 END LOOP;
 IF coalesce(p_data->>'website','')<>'' AND p_data->>'website' !~ '^https?://' THEN
  RAISE EXCEPTION 'invalid_shop_website' USING ERRCODE='22023'; END IF;
 kind:=coalesce(p_data->'internal'->>'reward_kind','none');
 amount:=nullif(p_data->'internal'->>'reward_amount','')::numeric;
 IF kind NOT IN ('none','percent','fixed') OR amount<0 OR amount>100000000
  OR (kind='percent' AND amount>100) OR (kind<>'none' AND amount IS NULL)
  OR length(coalesce(p_data->'internal'->>'confirmation',''))>4000
  OR length(coalesce(p_data->'internal'->>'notes',''))>4000 THEN
  RAISE EXCEPTION 'invalid_shop_internal_terms' USING ERRCODE='22023'; END IF;
 IF p_shop_id IS NOT NULL THEN
  SELECT * INTO s FROM public.procurement_shops WHERE id=p_shop_id FOR UPDATE;
  IF NOT FOUND OR NOT public.procurement_shop_staff(s.owner_id,s.organization_id)
   OR s.organization_id IS DISTINCT FROM p.organization_id
   OR (p.organization_id IS NULL AND s.owner_id<>p.designer_id) THEN
   RAISE EXCEPTION 'shop_directory_forbidden' USING ERRCODE='42501';END IF;
  sid:=s.id;
 ELSE
  INSERT INTO public.procurement_shops(owner_id,organization_id,name) VALUES(CASE WHEN p.organization_id IS NULL THEN p.designer_id END,p.organization_id,btrim(p_data->>'name')) RETURNING id INTO sid;
 END IF;
 UPDATE public.procurement_shops SET name=btrim(p_data->>'name'),categories=coalesce(p_data->>'categories',''),
  website=coalesce(p_data->>'website',''),address=coalesce(p_data->>'address',''),contact=coalesce(p_data->>'contact',''),
  instructions=coalesce(p_data->>'instructions',''),client_terms=coalesce(p_data->>'client_terms',''),
  partner_reward=(coalesce((p_data->>'partner_reward')::boolean,false) OR kind<>'none'),updated_at=clock_timestamp() WHERE id=sid;
 INSERT INTO public.procurement_shop_internal(shop_id,reward_kind,reward_amount,confirmation,notes)
  VALUES(sid,kind,CASE WHEN kind='none' THEN NULL ELSE amount END,coalesce(p_data->'internal'->>'confirmation',''),coalesce(p_data->'internal'->>'notes',''))
 ON CONFLICT(shop_id) DO UPDATE SET reward_kind=excluded.reward_kind,reward_amount=excluded.reward_amount,confirmation=excluded.confirmation,notes=excluded.notes;
 INSERT INTO public.activity_logs(project_id,user_id,action,entity_type,entity_id,details)
 VALUES(p_project_id,auth.uid(),'PROCUREMENT_SHOP_SAVED','PROCUREMENT_SHOP',sid::text,'{}');
 RETURN sid;
END $$;

-- Never accepts caller-supplied shop fields. No internal record can enter a snapshot.
CREATE FUNCTION public.procurement_shop_snapshot(p_project_id uuid,p_shop_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects; s public.procurement_shops;
BEGIN
 IF nullif(p_shop_id,'') IS NULL THEN RETURN NULL;END IF;
 p:=public.procurement_shop_scope(p_project_id);
 SELECT * INTO s FROM public.procurement_shops WHERE id=p_shop_id::uuid
  AND ((p.organization_id IS NOT NULL AND organization_id=p.organization_id)
   OR (p.organization_id IS NULL AND organization_id IS NULL AND owner_id=p.designer_id));
 IF NOT FOUND THEN RAISE EXCEPTION 'shop_directory_forbidden' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',s.id,'name',s.name,'categories',s.categories,'website',s.website,'address',s.address,
  'contact',s.contact,'instructions',s.instructions,'clientTerms',s.client_terms,'partnerReward',s.partner_reward);
END $$;
REVOKE ALL ON FUNCTION public.procurement_shop_snapshot(uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.procurement_shop_list(uuid),public.procurement_shop_save(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_shop_list(uuid),public.procurement_shop_save(uuid,uuid,jsonb) TO authenticated;

-- Extend the existing canonical writer; preserve file validation, identity and immutable versions.
DO $$ DECLARE body text; needle text; BEGIN
 SELECT pg_get_functiondef('public.procurement_save(uuid,uuid,uuid,jsonb)'::regprocedure) INTO body;
 needle:='''photoVersionId'',nullif(o->>''photoVersionId'',''''),''itemKey''';
 IF position(needle IN body)=0 THEN RAISE EXCEPTION 'procurement_save_shape_changed';END IF;
 body:=replace(body,needle,'''photoVersionId'',nullif(o->>''photoVersionId'',''''),''shopId'',nullif(o->>''shopId'',''''),''shop'',public.procurement_shop_snapshot(p_project_id,o->>''shopId''),''itemKey''');
 body:=replace(body,'ARRAY[''id'',''itemKey'',''price'',''checkedAt'',''photoVersionId'']','ARRAY[''id'',''itemKey'',''price'',''checkedAt'',''photoVersionId'',''shopId'',''shop'']');
 body:=replace(body,'ARRAY[''id'',''itemKey'',''reuseVersionId'',''reuseOptionId'',''price'',''checkedAt'',''photoVersionId'']','ARRAY[''id'',''itemKey'',''reuseVersionId'',''reuseOptionId'',''price'',''checkedAt'',''photoVersionId'',''shopId'',''shop'']');
 EXECUTE body;
END $$;
COMMIT;
NOTIFY pgrst,'reload schema';
