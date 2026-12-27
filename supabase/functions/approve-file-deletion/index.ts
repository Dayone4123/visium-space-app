import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from '../_shared/cors.ts';
import { deletionObjectPaths } from './paths.ts';

declare const Deno: any;

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const headers = { ...corsHeadersFor(req), 'Content-Type': 'application/json' };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

  try {
    const url = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const authorization = req.headers.get('Authorization') || '';
    const token = authorization.replace(/^Bearer\s+/i, '');
    const admin = createClient(url, serviceKey);
    const clientInfo = req.headers.get('x-client-info') || '';
    const userDb = createClient(url, anonKey, { global: { headers: { Authorization: authorization, 'x-client-info': clientInfo } } });
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: 'unauthorized' }, 401);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'invalid_payload' }, 400);
    const keys = Object.keys(body);
    if (keys.length !== 1 || keys[0] !== 'fileId') return json({ error: 'invalid_payload' }, 400);
    const fileId = String((body as { fileId?: unknown }).fileId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) {
      return json({ error: 'invalid_payload' }, 400);
    }
    const { data: allowed, error: permissionError } = await userDb.rpc('can_approve_file_deletion');
    if (permissionError || !allowed) return json({ error: 'forbidden' }, 403);
    // Reject an incompatible caller before irreversible Storage side effects.
    const { data: releaseState, error: releaseError } = await userDb.rpc('get_client_release_state');
    if (releaseError || !releaseState) return json({ error: 'release_state_unavailable' }, 503);
    const clientProtocol = Number(clientInfo.match(new RegExp('vizium-protocol/([0-9]+)'))?.[1] || 0);
    if (releaseState.writeMode !== 'OPEN' || clientProtocol < Number(releaseState.minimumProtocol || 0)) {
      return json({ error: 'VIZIUM_CLIENT_UPGRADE_REQUIRED' }, 409);
    }

    const { data: file, error: fileError } = await admin
      .from('files')
      .select('id, project_id, storage_path, thumbnail_storage_path, lifecycle_status')
      .eq('id', fileId)
      .maybeSingle();
    if (fileError) throw fileError;
    if (!file) return json({ success: true });
    if (file.lifecycle_status !== 'PENDING_DELETION') return json({ error: 'deletion_not_requested' }, 409);

    // Retain a shared product photo referenced by any saved proposal or decision.
    const { data: photoReferenced, error: referenceError } = await admin.rpc('procurement_photo_is_referenced', { p_file_id: fileId });
    if (referenceError) throw referenceError;
    if (photoReferenced) return json({ error: 'photo_used_by_procurement_history' }, 409);

    const { data: canTouch } = await userDb.rpc('staff_can_touch_project', { p_project_id: file.project_id });
    if (!canTouch) return json({ error: 'forbidden' }, 403);

    const { data: project, error: projectError } = await admin
      .from('projects')
      .select('id, client_id, designer_id')
      .eq('id', file.project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return json({ error: 'forbidden' }, 403);

    const { data: versions, error: versionsError } = await admin
      .from('file_versions')
      .select('storage_path, thumbnail_storage_path')
      .eq('file_id', fileId);
    if (versionsError) throw versionsError;

    let objectPaths: string[] = [];
    try {
      objectPaths = deletionObjectPaths(String(file.project_id), [
        file.storage_path,
        file.thumbnail_storage_path,
        ...(versions || []).flatMap((version: { storage_path?: unknown; thumbnail_storage_path?: unknown }) => [
          version.storage_path,
          version.thumbnail_storage_path,
        ]),
      ]);
    } catch {
      return json({ error: 'path_mismatch' }, 409);
    }

    for (let offset = 0; offset < objectPaths.length; offset += 100) {
      const { error: removeError } = await admin.storage
        .from('project-files')
        .remove(objectPaths.slice(offset, offset + 100));
      if (removeError) throw removeError;
    }

    const { error: finalizeError } = await userDb.rpc('approve_file_deletion', { p_file_id: fileId });
    if (finalizeError) throw finalizeError;
    return json({ success: true });
  } catch {
    return json({ error: 'Не удалось завершить удаление файла' }, 500);
  }
});
