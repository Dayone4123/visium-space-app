import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from '../_shared/cors.ts';
import { hashIpKey, trustedClientIp } from '../_shared/clientIp.ts';
import { ADMIN_FANOUT_RECIPIENT, claimAndSendTelegram, consumeAbuseBudget } from '../_shared/notifyCommon.ts';
import { validateFileContent } from '../_shared/fileContentValidation.mjs';
declare const Deno: any;

const BUCKET = 'chat-attachments';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const forbiddenExtension = /\.(exe|dll|bat|cmd|com|scr|msi|ps1|m?js|cjs|vbs|wsf|jar|apk|sh|php|html?|xhtml|svgz?|wasm)(\.|$)/i;
const forbiddenMime =
  /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript|application\/x-javascript|text\/xml|application\/xml)\b/i;
const FORBIDDEN_SEND_KEYS = new Set([
  'sender_type', 'user_id', 'guest_notice_version', 'role', 'id', 'created_by',
]);
const SEND_KEYS = new Set(['action', 'guestId', 'secret', 'text', 'attachmentUrl', 'contactInfo']);
const START_KEYS = new Set(['action']);
const SESSION_KEYS = new Set(['action', 'guestId', 'secret']);
const SIGN_UPLOAD_KEYS = new Set(['action', 'guestId', 'secret', 'fileName', 'size', 'contentType']);
const SIGN_DOWNLOAD_KEYS = new Set(['action', 'guestId', 'secret', 'storageRef']);
const VALIDATE_UPLOAD_KEYS = new Set(['action', 'guestId', 'secret', 'storageRef']);

const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
};
const sha256Bytes = async (value: Uint8Array) => {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const safeName = (value: string) => {
  const base = value.replace(/\\/g, '/').split('/').pop() || 'file';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').slice(-160) || 'file';
};

const objectPathFromValue = (value: string) => {
  const decoded = decodeURIComponent(value.split('?')[0]);
  const markers = [
    `/storage/v1/object/public/${BUCKET}/`,
    `/storage/v1/object/sign/${BUCKET}/`,
    `/storage/v1/object/authenticated/${BUCKET}/`,
  ];
  for (const marker of markers) {
    const index = decoded.indexOf(marker);
    if (index >= 0) return decoded.slice(index + marker.length);
  }
  return decoded.replace(new RegExp(`^${BUCKET}/`), '');
};

Deno.serve(async (req: Request) => {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const headers = { ...corsHeadersFor(req), 'Content-Type': 'application/json' };
  const json = (body: unknown, status = 200, extra?: Record<string, string>) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, ...(extra || {}) } });

  try {
    const url = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const db = createClient(url, serviceKey);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'invalid_payload' }, 400);
    }
    const action = String((body as { action?: unknown }).action || '');
    const keys = Object.keys(body);
    if (keys.some((key) => FORBIDDEN_SEND_KEYS.has(key))) {
      return json({ error: 'invalid_payload' }, 400);
    }

    const ipHash = await hashIpKey(trustedClientIp(req));

    if (action === 'start') {
      if (keys.some((key) => !START_KEYS.has(key))) return json({ error: 'invalid_payload' }, 400);
      const startOk = await consumeAbuseBudget(db, 'guest_start_ip', ipHash, 8, 3600, true);
      if (startOk !== 'ok') return json({ error: 'rate_limited' }, 429, { 'Retry-After': '3600' });
      const secretBytes = crypto.getRandomValues(new Uint8Array(32));
      const secret = toBase64Url(secretBytes);
      const { data, error } = await db.from('guest_support_sessions')
        .insert({ secret_hash: await sha256(secret) })
        .select('id, expires_at')
        .single();
      if (error || !data) throw error || new Error('session_create_failed');
      return json({ guestId: data.id, secret, expiresAt: data.expires_at });
    }

    const guestId = String(body?.guestId || '');
    const secret = String(body?.secret || '');
    if (!/^[0-9a-f-]{36}$/i.test(guestId) || secret.length < 32) return json({ error: 'unauthorized' }, 401);
    const { data: session } = await db.from('guest_support_sessions')
      .select('secret_hash, expires_at')
      .eq('id', guestId)
      .maybeSingle();
    if (!session || session.secret_hash !== await sha256(secret) || Date.parse(session.expires_at) <= Date.now()) {
      return json({ error: 'unauthorized' }, 401);
    }
    await db.from('guest_support_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', guestId);
    const prefix = `guests/${guestId}/support/`;

    if (action === 'list') {
      if (keys.some((key) => !SESSION_KEYS.has(key))) return json({ error: 'invalid_payload' }, 400);
      const { data, error } = await db.from('support_messages')
        .select('id, created_at, payload, attachment_url, sender_type, contact_info, guest_notice_version')
        .eq('guest_id', guestId).is('user_id', null).order('created_at', { ascending: true }).limit(500);
      if (error) throw error;
      return json({ messages: data || [] });
    }

    if (action === 'send') {
      if (keys.some((key) => !SEND_KEYS.has(key))) return json({ error: 'invalid_payload' }, 400);
      const sendOk = await consumeAbuseBudget(db, 'guest_send_ip', ipHash, 20, 3600, true);
      if (sendOk !== 'ok') return json({ error: 'rate_limited' }, 429, { 'Retry-After': '3600' });
      const text = String(body?.text || '').trim().slice(0, 4000);
      const attachmentUrl = body?.attachmentUrl ? String(body.attachmentUrl) : null;
      const contactInfo = String(body?.contactInfo || '').replace(/\s+/g, ' ').trim().slice(0, 400);
      const attachmentPath = attachmentUrl ? objectPathFromValue(attachmentUrl) : '';
      if (!text && !attachmentUrl) return json({ error: 'empty_message' }, 400);
      if (attachmentUrl && (attachmentPath.includes('..') || !attachmentPath.startsWith(prefix))) {
        return json({ error: 'invalid_attachment' }, 400);
      }
      if (attachmentUrl) {
        const { data: validation } = await db.from('storage_object_validations')
          .select('status').eq('bucket_id', BUCKET).eq('object_name', attachmentPath).maybeSingle();
        if (!['FORMAT_VERIFIED', 'SCREENED'].includes(String(validation?.status || ''))) {
          return json({ error: 'attachment_not_verified' }, 409);
        }
      }
      const { data, error } = await db.from('support_messages').insert({
        user_id: null,
        guest_id: guestId,
        payload: text,
        attachment_url: attachmentUrl,
        sender_type: 'user',
        guest_notice_version: 1,
        ...(contactInfo ? { contact_info: contactInfo } : {}),
      }).select('id, created_at, payload, attachment_url, sender_type, contact_info, guest_notice_version').single();
      if (error) throw error;
      if (Number(data?.guest_notice_version) === 1 && data?.id) {
        const lines = ['Роль: Посетитель'];
        if (attachmentUrl) lines.push('Есть вложение');
        const attachmentName = attachmentPath.split('/').pop()?.replace(/^[0-9a-f-]{36}_/i, '') || '';
        await claimAndSendTelegram(
          db,
          url,
          serviceKey,
          'GUEST_SUPPORT_MESSAGE',
          data.id,
          ADMIN_FANOUT_RECIPIENT,
          {
            category: 'SUPPORT',
            title: 'Новое обращение с сайта',
            message: lines.join('\n'),
            supportBody: data.payload,
            contactInfo: data.contact_info,
            itemNames: attachmentName ? [attachmentName] : [],
          },
          { omitUserId: true },
        ).catch(() => undefined);
      }
      await fetch(`${url}/functions/v1/notify-chat-moderation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: Deno.env.get('SUPABASE_ANON_KEY') || '',
          Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        },
        body: JSON.stringify({ message_id: data.id }),
      }).catch(() => undefined);
      return json({ message: data });
    }

    if (action === 'sign-upload') {
      if (keys.some((key) => !SIGN_UPLOAD_KEYS.has(key))) return json({ error: 'invalid_payload' }, 400);
      const uploadOk = await consumeAbuseBudget(db, 'guest_upload_ip', ipHash, 10, 3600, true);
      if (uploadOk !== 'ok') return json({ error: 'rate_limited' }, 429, { 'Retry-After': '3600' });
      const fileName = safeName(String(body?.fileName || 'file'));
      const size = Number(body?.size || 0);
      const contentType = String(body?.contentType || '').trim().toLowerCase();
      if (
        !Number.isFinite(size) ||
        size <= 0 ||
        size > MAX_FILE_BYTES ||
        forbiddenExtension.test(fileName) ||
        (contentType && forbiddenMime.test(contentType))
      ) {
        return json({ error: 'invalid_file' }, 400);
      }
      const path = `${prefix}${crypto.randomUUID()}_${fileName}`;
      const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data) throw error || new Error('upload_sign_failed');
      return json({ path, token: data.token, storedUrl: `${BUCKET}/${path}` });
    }

    if (action === 'validate-upload') {
      if (keys.some((key) => !VALIDATE_UPLOAD_KEYS.has(key))) return json({ error: 'invalid_payload' }, 400);
      const path = objectPathFromValue(String(body?.storageRef || ''));
      if (path.includes('..') || path.includes('//') || !path.startsWith(prefix)) return json({ error: 'forbidden' }, 403);
      const { data: object, error } = await db.storage.from(BUCKET).download(path);
      if (error || !object) return json({ error: 'not_found' }, 404);
      const content = new Uint8Array(await object.arrayBuffer());
      const validation = validateFileContent(path.split('/').pop() || 'file', content, object.type);
      const digest = await sha256Bytes(content);
      const status = !validation.ok
        ? 'REJECTED'
        : validation.code === 'safe_unrecognized_format' ? 'SCREENED' : 'FORMAT_VERIFIED';
      const details = {
        code: validation.code,
        method: 'server_full_sha256_and_format_v3',
        checked_at: new Date().toISOString(),
        antivirus_scanned: false,
      };
      const { error: updateError } = await db.from('storage_object_validations').update({
        status, sha256: digest, byte_size: content.byteLength, details, validated_at: new Date().toISOString(),
      }).eq('bucket_id', BUCKET).eq('object_name', path);
      if (updateError) throw updateError;
      if (!validation.ok) {
        await db.storage.from(BUCKET).remove([path]).catch(() => undefined);
        return json({ error: 'file_content_rejected', code: validation.code }, 422);
      }
      return json({ status, sha256: digest, antivirusScanned: false });
    }

    if (action === 'sign-download') {
      if (keys.some((key) => !SIGN_DOWNLOAD_KEYS.has(key))) return json({ error: 'invalid_payload' }, 400);
      const path = objectPathFromValue(String(body?.storageRef || ''));
      if (path.includes('..') || path.includes('//') || !path.startsWith(prefix)) {
        return json({ error: 'forbidden' }, 403);
      }
      const { data: validation } = await db.from('storage_object_validations')
        .select('status').eq('bucket_id', BUCKET).eq('object_name', path).maybeSingle();
      if (!validation || !['FORMAT_VERIFIED', 'SCREENED', 'LEGACY'].includes(validation.status)) {
        return json({ error: 'not_found' }, 404);
      }
      const downloadName = safeName(path.split('/').pop() || 'attachment');
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 300, { download: downloadName });
      if (error || !data?.signedUrl) return json({ error: 'not_found' }, 404);
      return json({ url: data.signedUrl });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (error) {
    console.error('guest-support failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'guest_support_failed' }, 500);
  }
});
