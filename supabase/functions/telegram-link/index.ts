import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { corsHeadersFor } from '../_shared/cors.ts';
import { readTelegramOutboundEnabled, TELEGRAM_OUTBOUND_PAUSE_LOG } from '../_shared/telegramOutbound.ts';

declare const Deno: any;

const sha256Hex = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
};

Deno.serve(async (req: Request) => {
  const headers = { ...corsHeadersFor(req), 'Content-Type': 'application/json' };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  try {
    const db = createClient(
      Deno.env.get('SUPABASE_URL') || '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
    );
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user }, error } = await db.auth.getUser(token);
    if (error || !user) return json({ error: 'unauthorized' }, 401);
    if (!readTelegramOutboundEnabled()) {
      console.log(TELEGRAM_OUTBOUND_PAUSE_LOG);
      return json({ error: 'telegram_paused' }, 409);
    }

    const raw = crypto.randomUUID();
    const tokenHash = await sha256Hex(raw);
    await db.from('telegram_link_tokens').delete().eq('user_id', user.id);
    const { error: insertError } = await db.from('telegram_link_tokens').insert({
      token_hash: tokenHash,
      user_id: user.id,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) throw insertError;

    return json({ url: `https://t.me/vizium_bot?start=${encodeURIComponent(raw)}` });
  } catch {
    return json({ error: 'Не удалось подготовить безопасную ссылку Telegram' }, 500);
  }
});
