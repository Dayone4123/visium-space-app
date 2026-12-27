begin;

create table if not exists public.max_notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  disabled_categories text[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint max_notification_preferences_categories_check check (
    disabled_categories <@ array[
      'support', 'registration', 'deletion', 'moderation', 'studio',
      'files', 'comments', 'decisions', 'chat', 'project'
    ]::text[]
  )
);

alter table public.max_notification_preferences enable row level security;
revoke all on table public.max_notification_preferences from public, anon, authenticated;
grant all on table public.max_notification_preferences to service_role;

comment on table public.max_notification_preferences is
  'Server-managed per-profile filters for future MAX bot notifications.';

commit;
