#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const fail = (message) => { throw new Error(`content-versions-selftest: ${message}`); };
const migration = read('supabase/migrations/20261008120000_content_versions_remarks_actions.sql');
for (const required of [
  'CREATE TABLE IF NOT EXISTS public.file_versions',
  'current_version_id', 'review_version_id', 'MIGRATED_BASELINE',
  'submit_file_version_for_review', 'review_version_superseded',
  'open_remarks_block_approval', 'file_remarks', 'file_remark_events',
  'storage_object_already_registered', 'files_hide_unsubmitted_materials',
  'file_comments_version_insert', 'files_protect_version_managed_fields',
  'get_next_required_action', "'OPEN_REMARK'", "'MATERIAL_REVIEW'", "'QUESTIONNAIRE'",
]) if (!migration.includes(required)) fail(`migration missing ${required}`);
if (!migration.includes('UPDATE public.file_versions SET review_state = \'SUPERSEDED\'')) fail('previous submitted version is not superseded');
if (!migration.includes('content_sha256') || !migration.includes('storage_path')) fail('immutable content evidence missing');
if (!migration.includes('CREATE UNIQUE INDEX IF NOT EXISTS file_versions_storage_path_unique')) fail('storage object is not unique per content version');
if (!migration.includes('AND e.actor_user_id = auth.uid()') || !migration.includes('AND e.remark_id = p_remark_id')) fail('remark idempotency is not actor and target bound');
if (!migration.includes("p_status = 'edits'") || !migration.includes("'CREATED', NULL, 'OPEN'")) fail('revision comment is not registered as an open remark');if (!migration.includes('remark_reopen_requires_active_review') || !migration.includes('WHERE id = p_file_version_id FOR UPDATE')) fail('remark/approval concurrency guard is missing');
if (!migration.includes('file_approval_events_version_fk') || !migration.includes('ON DELETE SET NULL')) fail('approval snapshot blocks content deletion');

const deletion = read('supabase/functions/approve-file-deletion/index.ts');
for (const required of [".from('file_versions')", ".select('storage_path, thumbnail_storage_path')", "import { deletionObjectPaths } from './paths.ts'", 'deletionObjectPaths(String(file.project_id)', 'version.storage_path', 'version.thumbnail_storage_path', 'offset += 100', '.remove(objectPaths.slice(offset, offset + 100))']) {
  if (!deletion.includes(required)) fail(`file deletion does not cover content versions: ${required}`);
}
const deletionPaths = read('supabase/functions/approve-file-deletion/paths.ts');
if (!deletionPaths.includes('new Set(values.map') || !deletionPaths.includes('parts[2] !== projectId')) fail('deletion path deduplication or project binding missing');
const deepLinks = read('supabase/migrations/20261008121000_notification_deep_links.sql');
for (const required of ['app_deep_links', 'resolve_own_app_deep_link', 'recipient_user_id = auth.uid()', 'can_view_project_tab', 'v.client_visible_at IS NOT NULL']) {
  if (!deepLinks.includes(required)) fail(`deep-link guard missing ${required}`);
}
const outbound = read('supabase/functions/_shared/maxOutbound.ts');
if (!outbound.includes('/#/open/${link.id}')) fail('MAX does not use opaque deep link');
if (/\/#\/open\/\$\{projectId\}/.test(outbound)) fail('project id leaks into MAX URL');
if (!outbound.includes('access_revoked')) fail('MAX send lacks current access check');

const workspace = read('components/dashboards/ProjectWorkspace.tsx');
if (workspace.includes('requestFilesTelegramNotify(uploadedFileIds)')) fail('upload still sends automatic client notification');
for (const required of ['RequiredActionCard', 'onVersionsChanged', 'projectFileAtVersion']) {
  if (!workspace.includes(required)) fail(`workspace missing ${required}`);
}
const panel = read('components/FileVersionReviewPanel.tsx');
for (const required of ['На согласование', 'submitFileVersionForReview(', 'Новая версия', 'В других версиях', 'onSelectVersion(remark.fileVersionId)', 'Открыть снова']) {
  if (!panel.includes(required)) fail(`version UI missing ${required}`);
}
const header = read('components/AppHeader.tsx');
const auth = read('components/Auth.tsx');
if (header.includes('telegramBotUrl') || auth.includes('telegramBotUrl')) fail('active Telegram support link remains in UI');
const uploader = read('components/FileUploader.tsx');
if (uploader.includes('проверка антивирусом')) fail('unsupported antivirus promise remains');

console.log('content-versions-selftest OK');
