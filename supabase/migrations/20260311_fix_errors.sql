-- Исправление функции вебхука (исправление 401 Unauthorized)
create or replace function public.webhook_gdrive_backup()
returns trigger as $$
declare
  webhook_url text;
  request_body jsonb;
begin
  -- Используем жестко заданный URL вашего проекта
  webhook_url := 'https://wgvvcvakgzzybrlxiaow.supabase.co/functions/v1/backup-to-gdrive';

  request_body := jsonb_build_object(
    'type', TG_OP,
    'table', TG_TABLE_NAME,
    'schema', TG_TABLE_SCHEMA,
    'record', row_to_json(NEW)
  );

  -- Отправляем запрос без JWT (мы отключили его проверку для этой функции)
  perform net.http_post(
    url := webhook_url,
    body := request_body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json'
    )
  );
  
  return NEW;
end;
$$ language plpgsql security definer;
