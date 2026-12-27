-- 1. Сначала мы убедимся, что включено расширение для HTTP запросов из базы данных
create extension if not exists pg_net;

-- 2. Создаем саму функцию, которая будет отправлять данные
create or replace function public.webhook_gdrive_backup()
returns trigger as $$
declare
  webhook_url text;
  request_body jsonb;
begin
  -- Supabase предоставляет переменную для вызова Edge-функции локально или в облаке
  webhook_url := current_setting('pgrst.external_url', true) || '/functions/v1/backup-to-gdrive';

  -- Собираем данные (какой файл был вставлен)
  request_body := jsonb_build_object(
    'type', TG_OP,
    'table', TG_TABLE_NAME,
    'schema', TG_TABLE_SCHEMA,
    'record', row_to_json(NEW)
  );

  -- Отправляем запрос!
  perform net.http_post(
    url := webhook_url,
    body := request_body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      -- ВАЖНО: Мы берем внутренний токен текущего пользователя для авторизации вызова
      'Authorization', 'Bearer ' || current_setting('request.jwt.claim.role', true)
    )
  );
  
  return NEW;
end;
$$ language plpgsql security definer;

-- 3. Удаляем старый триггер, если он был
drop trigger if exists trigger_gdrive_backup on public.files;

-- 4. Вешаем триггер на таблицу files, чтобы он срабатывал после каждой загрузки (INSERT)
create trigger trigger_gdrive_backup
  after insert on public.files
  for each row
  execute function public.webhook_gdrive_backup();
