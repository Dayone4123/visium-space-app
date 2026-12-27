import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { rejectUnwantedRequest, jsonResponse } from '../_shared/cors.ts';
import { isSupportedShortLink } from '../_shared/procurementIdentity.ts';

import { resolveProductShortLink as resolve } from '../_shared/productShortLink.ts';
export { allowedTarget } from '../_shared/productShortLink.ts';

Deno.serve(async req => {
  const rejected = rejectUnwantedRequest(req, 2048); if (rejected) return rejected;
  const authorization = req.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return jsonResponse(req, { error: 'unauthorized' }, 401);
  try {
    const body = await req.text(); if (body.length > 2048) return jsonResponse(req, { error: 'payload_too_large' }, 413);
    const { projectId, offset = 0 } = JSON.parse(body);
    if (typeof projectId !== 'string' || !/^[0-9a-f-]{36}$/i.test(projectId) || !Number.isSafeInteger(offset) || offset < 0) return jsonResponse(req, { error: 'invalid_project' }, 400);
    const auth = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: user, error: authError } = await auth.auth.getUser();
    if (authError || !user.user) return jsonResponse(req, { error: 'unauthorized' }, 401);
    // Existing RPC checks access and projects only the proposals this caller may see.
    const { data, error } = await auth.rpc('procurement_read_snapshot', { p_project_id: projectId });
    if (error) return jsonResponse(req, { error: 'forbidden' }, 403);
    const links = new Set<string>();
    for (const version of data?.versions || []) for (const option of version.procurement_snapshot?.options || []) if (typeof option.link === 'string' && option.link.length <= 2000 && isSupportedShortLink(option.link)) links.add(option.link);
    const result: Record<string,string> = {};
    // Cap work per request. Remaining links stay unverified rather than guessed.
    await Promise.all([...links].sort().slice(offset, offset + 12).map(async link => { const value = await resolve(link); if (value) result[link] = value; }));
    return jsonResponse(req, { links: result }, 200, { 'Cache-Control': 'no-store' });
  } catch { return jsonResponse(req, { error: 'invalid_request' }, 400); }
});
