-- First-party aggregate landing statistics.
-- No visitor identifier, IP address, user agent, referrer or event row is stored.

CREATE TABLE IF NOT EXISTS public.public_site_daily_stats (
  visit_date date PRIMARY KEY,
  landing_views bigint NOT NULL DEFAULT 0 CHECK (landing_views >= 0),
  start_clicks bigint NOT NULL DEFAULT 0 CHECK (start_clicks >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.public_site_daily_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.public_site_daily_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.public_site_daily_stats TO service_role;

CREATE OR REPLACE FUNCTION public.record_public_site_event(p_event text)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_day date := (clock_timestamp() AT TIME ZONE 'Europe/Moscow')::date;
BEGIN
  IF p_event NOT IN ('landing_view', 'start_click') THEN
    RAISE EXCEPTION 'unsupported public site event' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.public_site_daily_stats (
    visit_date,
    landing_views,
    start_clicks,
    updated_at
  )
  VALUES (
    v_day,
    CASE WHEN p_event = 'landing_view' THEN 1 ELSE 0 END,
    CASE WHEN p_event = 'start_click' THEN 1 ELSE 0 END,
    clock_timestamp()
  )
  ON CONFLICT (visit_date) DO UPDATE
  SET landing_views = public.public_site_daily_stats.landing_views
        + CASE WHEN p_event = 'landing_view' THEN 1 ELSE 0 END,
      start_clicks = public.public_site_daily_stats.start_clicks
        + CASE WHEN p_event = 'start_click' THEN 1 ELSE 0 END,
      updated_at = clock_timestamp();
END;
$$;

REVOKE ALL ON FUNCTION public.record_public_site_event(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_public_site_event(text) TO anon, authenticated, service_role;

COMMENT ON TABLE public.public_site_daily_stats IS
  'Daily aggregate landing views and start-button clicks. Contains no visitor-level rows or identifiers.';
COMMENT ON FUNCTION public.record_public_site_event(text) IS
  'Increments a Moscow-day aggregate counter without accepting or storing visitor identifiers.';

NOTIFY pgrst, 'reload schema';
