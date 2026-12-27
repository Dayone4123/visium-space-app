// Retain Supabase Auth's native session handling; route only password grants
// through the shared server budgets. Refresh/PKCE/MFA keep their native paths.
export const createPasswordAuthFetch = (backendUrl: string, transport: typeof fetch = fetch): typeof fetch => async (input, init) => {
  const source = input instanceof Request ? input.url : String(input);
  const target = new URL(source);
  const backend = new URL(backendUrl);
  const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (target.origin === backend.origin && target.pathname === `${backend.pathname.replace(/\/$/, '')}/auth/v1/token` && target.searchParams.get('grant_type') === 'password' && method === 'POST') {
    const route = `${backendUrl.replace(/\/$/, '')}/functions/v1/password-login`;
    return input instanceof Request ? transport(new Request(route, input), init) : transport(route, init);
  }
  return transport(input, init);
};
