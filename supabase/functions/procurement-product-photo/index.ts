import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { corsHeadersFor, rejectUnwantedRequest, jsonResponse } from '../_shared/cors.ts';
import { trustedClientIp, hashIpKey } from '../_shared/clientIp.ts';
import { fetchProductPhoto, ProductPhotoError, photoShop } from '../_shared/productPhoto.ts';
import { validateFileContent } from '../_shared/fileContentValidation.mjs';

let active = 0;
Deno.serve(async req => {
  const rejected = rejectUnwantedRequest(req, 4096); if (rejected) return rejected;
  const authorization = req.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return jsonResponse(req, { error: 'unauthorized' }, 401);
  try {
    const reader = req.body?.getReader(); if (!reader) return jsonResponse(req, { error: 'invalid_request' }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 4096) return jsonResponse(req, { error: 'payload_too_large' }, 413); chunks.push(value); } }
    finally { await reader.cancel().catch(() => {}); }
    const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body.projectId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.projectId)) return jsonResponse(req, { error: 'invalid_request' }, 400);
    const userDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: authorization, 'x-client-info': req.headers.get('x-client-info') || '' } } });
    const { data: user, error: authError } = await userDb.auth.getUser();
    if (authError || !user.user) return jsonResponse(req, { error: 'unauthorized' }, 401);
    const [session, access] = await Promise.all([userDb.rpc('session_is_active'), userDb.rpc('can_edit_project_tab', { p_project_id: body.projectId, p_tab_id: 'PROCUREMENT' })]);
    if (session.error || session.data !== true || access.error || access.data !== true) return jsonResponse(req, { error: 'forbidden' }, 403);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    if (body.action === 'discard') {
      if (Object.keys(body).sort().join(',') !== 'action,fileId,projectId' || !/^[0-9a-f-]{36}$/i.test(body.fileId || '')) return jsonResponse(req, { error: 'invalid_request' }, 400);
      const budget = await admin.rpc('consume_abuse_budget', { p_bucket: 'procurement_photo_cleanup', p_key: user.user.id, p_limit: 60, p_window_seconds: 60 });
      if (budget.error || budget.data !== true) return jsonResponse(req, { error: 'rate_limited' }, 429);
      const args = { p_project_id: body.projectId, p_file_id: body.fileId };
      const { data: paths, error } = await userDb.rpc('discard_temporary_procurement_photo', { ...args, p_finalize: false });
      if (error) return jsonResponse(req, { error: 'photo_not_temporary' }, 409);
      if (paths?.length) { const { error: removeError } = await admin.storage.from('project-files').remove(paths); if (removeError) return jsonResponse(req, { error: 'cleanup_incomplete' }, 503); }
      const { error: finalizeError } = await userDb.rpc('discard_temporary_procurement_photo', { ...args, p_finalize: true });
      if (finalizeError) return jsonResponse(req, { error: 'cleanup_incomplete' }, 503);
      return jsonResponse(req, { success: true }, 200, { 'Cache-Control': 'no-store' });
    }
    const details = body.action === 'product';
    if (Object.keys(body).sort().join(',') !== (details ? 'action,link,projectId' : 'link,projectId') || typeof body.link !== 'string' || !photoShop(body.link)) return jsonResponse(req, { error: 'unsupported_link' }, 400);
    const budgets = await Promise.all([
      admin.rpc('consume_abuse_budget', { p_bucket: 'procurement_photo_user_minute', p_key: user.user.id, p_limit: 6, p_window_seconds: 60 }),
      admin.rpc('consume_abuse_budget', { p_bucket: 'procurement_photo_user_hour', p_key: user.user.id, p_limit: 40, p_window_seconds: 3600 }),
      admin.rpc('consume_abuse_budget', { p_bucket: 'procurement_photo_ip', p_key: await hashIpKey(trustedClientIp(req)), p_limit: 20, p_window_seconds: 60 }),
    ]);
    if (budgets.some(b => b.error || b.data !== true) || active >= 2) return jsonResponse(req, { error: 'rate_limited' }, 429, { 'Retry-After': '60' });
    active++;
    try {
      const photo = await fetchProductPhoto(body.link, { fetch, resolve: async host => {
        const records = await Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')]);
        return records.flatMap(r => r.status === 'fulfilled' ? r.value : []);
      } });
      const extension = photo.mime === 'image/jpeg' ? 'jpg' : photo.mime === 'image/png' ? 'png' : 'webp';
      if (!validateFileContent(`product.${extension}`, photo.bytes, photo.mime).ok) throw new ProductPhotoError('invalid_image');
      if(details){
        let binary='';
        for(let offset=0;offset<photo.bytes.length;offset+=8192) binary+=String.fromCharCode(...photo.bytes.subarray(offset,offset+8192));
        return jsonResponse(req,{image:btoa(binary),mime:photo.mime,price:photo.price},200,{'Cache-Control':'no-store'});
      }
      return new Response(photo.bytes, { headers: { ...corsHeadersFor(req), 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    } finally { active--; }
  } catch (error) {
    return jsonResponse(req, { error: error instanceof ProductPhotoError ? error.message : 'photo_unavailable' }, 422, { 'Cache-Control': 'no-store' });
  }
});
