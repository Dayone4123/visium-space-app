-- Не класть токены/пароли/IP в activity_logs. IP для 152-ФЗ живёт только в consent_logs.

CREATE OR REPLACE FUNCTION public.sanitize_activity_details()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  k text;
BEGIN
  IF NEW.details IS NULL OR jsonb_typeof(NEW.details) <> 'object' THEN
    NEW.details := '{}'::jsonb;
    RETURN NEW;
  END IF;
  FOREACH k IN ARRAY ARRAY[
    'password', 'passwd', 'token', 'secret', 'authorization', 'cookie', 'jwt',
    'refresh_token', 'access_token', 'api_key', 'apikey', 'backup_password',
    'otp', 'invite_token', 'session', 'ip', 'ip_address'
  ]
  LOOP
    IF NEW.details ? k THEN
      NEW.details := NEW.details || jsonb_build_object(k, '[redacted]');
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS activity_logs_sanitize_details ON public.activity_logs;
CREATE TRIGGER activity_logs_sanitize_details
  BEFORE INSERT OR UPDATE ON public.activity_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.sanitize_activity_details();
