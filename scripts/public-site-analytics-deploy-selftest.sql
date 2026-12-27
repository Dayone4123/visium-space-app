BEGIN;

DO $$
DECLARE
  v_day date := (clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date;
  v_before_views bigint;
  v_before_clicks bigint;
  v_after_views bigint;
  v_after_clicks bigint;
BEGIN
  IF to_regclass('public.public_site_daily_stats') IS NULL THEN
    RAISE EXCEPTION 'public_site_daily_stats missing';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.public_site_daily_stats'::regclass) THEN
    RAISE EXCEPTION 'public_site_daily_stats RLS disabled';
  END IF;
  IF has_table_privilege('anon', 'public.public_site_daily_stats', 'SELECT')
     OR has_table_privilege('authenticated', 'public.public_site_daily_stats', 'SELECT') THEN
    RAISE EXCEPTION 'public site aggregates exposed to browser roles';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.public_site_daily_stats', 'SELECT') THEN
    RAISE EXCEPTION 'service role cannot read public site aggregates';
  END IF;
  IF NOT has_function_privilege('anon', 'public.record_public_site_event(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anonymous aggregate recorder unavailable';
  END IF;

  SELECT COALESCE(landing_views, 0), COALESCE(start_clicks, 0)
    INTO v_before_views, v_before_clicks
  FROM public.public_site_daily_stats
  WHERE visit_date = v_day;
  v_before_views := COALESCE(v_before_views, 0);
  v_before_clicks := COALESCE(v_before_clicks, 0);

  PERFORM public.record_public_site_event('landing_view');
  PERFORM public.record_public_site_event('landing_view');
  PERFORM public.record_public_site_event('start_click');

  SELECT landing_views, start_clicks
    INTO v_after_views, v_after_clicks
  FROM public.public_site_daily_stats
  WHERE visit_date = v_day;

  IF v_after_views <> v_before_views + 2 OR v_after_clicks <> v_before_clicks + 1 THEN
    RAISE EXCEPTION 'aggregate counters changed unexpectedly';
  END IF;

  BEGIN
    PERFORM public.record_public_site_event('unsupported');
    RAISE EXCEPTION 'unsupported event accepted';
  EXCEPTION
    WHEN SQLSTATE '22023' THEN NULL;
  END;
END
$$;

ROLLBACK;

SELECT 'PUBLIC_SITE_ANALYTICS_DEPLOY_SELFTEST_OK' AS result;
