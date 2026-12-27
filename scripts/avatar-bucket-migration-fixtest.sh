#!/bin/bash
# Throwaway Postgres only. Never targets the production supabase-db container.
set -euo pipefail
cd "$(dirname "$0")/.."
name="vizium-avatar-fixtest"
if [[ "$name" == "supabase-db" ]]; then
  echo "FAIL refused production database" >&2
  exit 1
fi
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16 >/dev/null
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
for _ in $(seq 1 40); do
  if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec "$name" pg_isready -U postgres >/dev/null
docker cp supabase/migrations/20260925120000_avatars_private.sql "$name":/tmp/avatars_private.sql

run_sql() {
  docker exec -i "$name" psql -q -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

base_schema() {
  run_sql <<'SQL'
DROP SCHEMA IF EXISTS storage CASCADE;
DROP TABLE IF EXISTS public.audit;
DROP TABLE IF EXISTS public.profiles;
DROP FUNCTION IF EXISTS public.mark_bucket();
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY,
  public boolean NOT NULL,
  file_size_limit bigint,
  allowed_mime_types text[]
);
CREATE TABLE storage.objects (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bucket_id text NOT NULL,
  name text NOT NULL
);
CREATE TABLE public.profiles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  avatar_url text
);
INSERT INTO public.profiles (avatar_url) VALUES ('keep-me');
INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'fixture-object');
CREATE TABLE public.audit (n integer);
CREATE FUNCTION public.mark_bucket() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.audit(n) VALUES (1);
  RETURN NEW;
END $$;
CREATE TRIGGER mark_bucket BEFORE UPDATE ON storage.buckets
FOR EACH ROW EXECUTE FUNCTION public.mark_bucket();
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon;
  END IF;
END $$;
SQL
}

add_policies() {
  run_sql <<'SQL'
DROP POLICY IF EXISTS auth_read_vizium_objects ON storage.objects;
DROP POLICY IF EXISTS users_own_storage_prefix ON storage.objects;
DROP POLICY IF EXISTS admins_manage_storage ON storage.objects;
CREATE POLICY auth_read_vizium_objects ON storage.objects FOR SELECT TO authenticated USING (true);
CREATE POLICY users_own_storage_prefix ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY admins_manage_storage ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
SQL
}

expect_fail() {
  local label="$1"
  if docker exec -i "$name" psql -q -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/avatars_private.sql >/tmp/vizium-fixtest.out 2>/tmp/vizium-fixtest.err; then
    echo "FAIL ${label} committed" >&2
    exit 1
  fi
}

echo "CASE success"
base_schema
add_policies
run_sql <<'SQL'
INSERT INTO storage.buckets (id, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', true, 1, ARRAY['image/gif']::text[]),
  ('projects', false, 1048576, NULL);
SQL
run_sql -f /tmp/avatars_private.sql
run_sql -f /tmp/avatars_private.sql
run_sql <<'SQL'
DO $$
DECLARE
  is_public boolean;
  other_public boolean;
  other_limit bigint;
  kept text;
  objects bigint;
  audit_rows bigint;
BEGIN
  SELECT public INTO is_public FROM storage.buckets WHERE id = 'avatars';
  SELECT public, file_size_limit INTO other_public, other_limit FROM storage.buckets WHERE id = 'projects';
  SELECT avatar_url INTO kept FROM public.profiles;
  SELECT count(*) INTO objects FROM storage.objects;
  SELECT count(*) INTO audit_rows FROM public.audit;
  IF is_public IS DISTINCT FROM false THEN RAISE EXCEPTION 'avatars stayed public'; END IF;
  IF other_public IS DISTINCT FROM false OR other_limit IS DISTINCT FROM 1048576 THEN
    RAISE EXCEPTION 'other bucket changed';
  END IF;
  IF kept IS DISTINCT FROM 'keep-me' OR objects <> 1 OR audit_rows <> 2 THEN
    RAISE EXCEPTION 'profiles objects or committed audit changed';
  END IF;
END $$;
SQL
echo "PASS success_idempotent"

echo "CASE missing_policy"
base_schema
run_sql <<'SQL'
INSERT INTO storage.buckets (id, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', true, 1, ARRAY['image/gif']::text[]);
SQL
expect_fail missing_policy
run_sql <<'SQL'
DO $$
DECLARE
  is_public boolean;
  audit_rows bigint;
BEGIN
  SELECT public INTO is_public FROM storage.buckets WHERE id = 'avatars';
  SELECT count(*) INTO audit_rows FROM public.audit;
  IF is_public IS DISTINCT FROM true THEN RAISE EXCEPTION 'missing policy did not roll back'; END IF;
  IF audit_rows <> 0 THEN RAISE EXCEPTION 'missing policy left audit rows'; END IF;
END $$;
SQL
echo "PASS missing_policy_rollback"

echo "CASE zero_rows"
base_schema
add_policies
run_sql <<'SQL'
INSERT INTO storage.buckets (id, public, file_size_limit)
VALUES ('projects', true, 1048576);
SQL
if docker exec -i "$name" psql -q -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
UPDATE storage.buckets SET public = false WHERE id = 'projects';
\i /tmp/avatars_private.sql
SQL
then
  echo "FAIL zero_rows committed" >&2
  exit 1
fi
run_sql <<'SQL'
DO $$
DECLARE
  other_public boolean;
  objects bigint;
  kept text;
  audit_rows bigint;
BEGIN
  SELECT public INTO other_public FROM storage.buckets WHERE id = 'projects';
  SELECT count(*) INTO objects FROM storage.objects;
  SELECT avatar_url INTO kept FROM public.profiles;
  SELECT count(*) INTO audit_rows FROM public.audit;
  IF other_public IS DISTINCT FROM true THEN RAISE EXCEPTION 'zero rows did not roll back'; END IF;
  IF objects <> 1 OR kept IS DISTINCT FROM 'keep-me' OR audit_rows <> 0 THEN
    RAISE EXCEPTION 'zero rows changed fixtures';
  END IF;
END $$;
SQL
echo "PASS zero_rows_rollback"
echo "avatar-bucket-migration-fixtest OK"
