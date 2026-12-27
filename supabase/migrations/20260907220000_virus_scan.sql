-- Антивирус: очередь заданий на ClamAV. Сам скан делает vizium-scan на VPS.
-- Типы файлов не сужаем — режем только вредоносное содержимое.

CREATE TABLE IF NOT EXISTS public.virus_scan_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  object_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'clean', 'infected', 'error')),
  signature text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS virus_scan_jobs_pending_idx
  ON public.virus_scan_jobs (created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS virus_scan_jobs_object_idx
  ON public.virus_scan_jobs (bucket_id, object_name, created_at DESC);

ALTER TABLE public.virus_scan_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.virus_scan_jobs FROM anon, authenticated;
GRANT SELECT ON public.virus_scan_jobs TO authenticated, anon;

DROP POLICY IF EXISTS virus_scan_jobs_select_own ON public.virus_scan_jobs;
CREATE POLICY virus_scan_jobs_select_own
  ON public.virus_scan_jobs
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR split_part(object_name, '/', 1) = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.files f
      WHERE f.storage_path = virus_scan_jobs.object_name
        AND f.uploader_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS virus_scan_jobs_select_guest ON public.virus_scan_jobs;
CREATE POLICY virus_scan_jobs_select_guest
  ON public.virus_scan_jobs
  FOR SELECT
  TO anon
  USING (split_part(object_name, '/', 1) = 'guests');

CREATE OR REPLACE FUNCTION storage.enqueue_virus_scan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = storage, public
AS $$
BEGIN
  IF NEW.bucket_id NOT IN ('project-files', 'chat-attachments', 'avatars', 'projects') THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.virus_scan_jobs (bucket_id, object_name)
  VALUES (NEW.bucket_id, NEW.name);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS objects_enqueue_virus_scan ON storage.objects;
CREATE TRIGGER objects_enqueue_virus_scan
  AFTER INSERT ON storage.objects
  FOR EACH ROW
  EXECUTE FUNCTION storage.enqueue_virus_scan();

NOTIFY pgrst, 'reload schema';
