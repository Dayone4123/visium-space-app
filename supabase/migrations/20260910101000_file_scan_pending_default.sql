ALTER TABLE public.files
  ALTER COLUMN scan_status SET DEFAULT 'PENDING';

UPDATE public.files
SET scan_status = 'PENDING'
WHERE scan_status = 'CLEAN'
  AND COALESCE(scan_details->>'tip', '') IN ('skipped', 'error');

COMMENT ON COLUMN public.files.scan_status IS
  'PENDING до подтвержденной внешней проверки, CLEAN только после чистого verdict, REJECTED при обнаружении угрозы.';
