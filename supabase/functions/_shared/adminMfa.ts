export const adminMfaSatisfied = async (authorization: string | null, role?: string | null) => {
  if (String(role || '').toUpperCase() !== 'ADMIN') return true;
  const token = String(authorization || '').replace(/^Bearer\s+/i, '');
  const payload = token.split('.')[1] || '';
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const claims = JSON.parse(atob(normalized));
    if (claims?.aal !== 'aal2' || !claims?.session_id) return false;
    const url = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!url || !anonKey) return false;
    const response = await fetch(`${url}/rest/v1/rpc/admin_session_authority_active`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    if (!response.ok) return false;
    return await response.json().catch(() => false) === true;
  } catch {
    return false;
  }
};
