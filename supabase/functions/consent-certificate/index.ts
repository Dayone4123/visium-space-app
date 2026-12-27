import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from '../_shared/cors.ts';
import { createConsentCertificatePdf, sha256Hex } from '../_shared/consentCertificate.ts';
import { adminMfaSatisfied } from '../_shared/adminMfa.ts';
declare const Deno: any;

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const headers = { ...corsHeadersFor(req), 'Content-Type': 'application/json' };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
    const authorization = req.headers.get('Authorization') || '';
    const token = authorization.replace(/^Bearer\s+/i, '');
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return json({ error: 'unauthorized' }, 401);
    const { data: actor, error: actorError } = await db.from('profiles').select('role, blocked_at').eq('id', user.id).single();
    if (actorError || actor?.blocked_at) return json({ error: 'forbidden' }, 403);
    if (!await adminMfaSatisfied(authorization, actor?.role)) return json({ error: 'mfa_required' }, 403);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'invalid_payload' }, 400);
    const keys = Object.keys(body);
    if (keys.length !== 1 || keys[0] !== 'logId') return json({ error: 'invalid_payload' }, 400);
    const logId = String((body as { logId?: unknown }).logId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(logId)) {
      return json({ error: 'invalid_payload' }, 400);
    }
    const { data: log, error } = await db.from('consent_logs').select('*').eq('id', logId).single();
    if (error || !log) return json({ error: 'not_found' }, 404);
    if (log.user_id !== user.id && actor.role !== 'ADMIN') return json({ error: 'forbidden' }, 403);

    // Historical records stay immutable. Current certificates are rendered from the
    // recorded timestamp and verified payload, never from today's profile or documents.
    let bucket = log.source === 'legacy_legal_log' ? 'project-files' : 'consent-logs';
    let path = String(log.pdf_path || '').replace(new RegExp('^' + bucket + '/'), '');
    if (log.source === 'legacy_legal_log') {
      if (!path) {
        return json({ error: 'Исходный сертификат этой исторической записи отсутствует. Автоматически восстановить доказательство согласия невозможно.' }, 409);
      }
      const existing = await db.storage.from(bucket).download(path);
      if (existing.error || !existing.data) {
        return json({ error: 'Исходный сертификат этой исторической записи отсутствует. Автоматически восстановить доказательство согласия невозможно.' }, 409);
      }
    } else {
      if (!log.payload_canonical) return json({ error: 'Каноническая запись согласия отсутствует.' }, 409);
      if (await sha256Hex(log.payload_canonical) !== log.sha256_hash) {
        return json({ error: 'Контрольная сумма записи не совпадает. Требуется проверка реестра.' }, 409);
      }
      const bytes = await createConsentCertificatePdf({
        fullName: log.full_name || '', email: log.email || '', ipAddress: log.ip_address,
        consentType: log.consent_type, documentVersion: log.document_version,
        documentSha256: log.document_sha256, effectiveFrom: log.document_effective_from,
        timestampIso: log.created_at, sha256Hash: log.sha256_hash, payload: log.payload_canonical,
      });
      bucket = 'consent-logs';
      path = `${log.user_id || 'archived'}/certificates/${log.id}.pdf`;
      const upload = await db.storage.from(bucket).upload(path, bytes, { contentType: 'application/pdf', upsert: true });
      if (upload.error) throw upload.error;
    }
    const { data: signed, error: signError } = await db.storage.from(bucket).createSignedUrl(path, 300, { download: `consent_${log.id}.pdf` });
    if (signError || !signed?.signedUrl) throw signError || new Error('Не удалось подготовить сертификат');
    const publicUrl = new URL(signed.signedUrl);
    const publicOrigin = new URL(
      Deno.env.get('SUPABASE_PUBLIC_URL') || 'https://api.vizium-space.ru',
    );
    publicUrl.protocol = publicOrigin.protocol;
    publicUrl.host = publicOrigin.host;
    publicUrl.port = publicOrigin.port;
    return json({ url: publicUrl.toString() });
  } catch (error) {
    console.error('consent-certificate failed');
    return json({ error: 'Не удалось подготовить сертификат. Попробуйте позже.' }, 500);
  }
});
