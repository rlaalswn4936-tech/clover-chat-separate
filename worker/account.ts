import { supabasePublishable, supabaseUrl } from '../src/account-config';

const bearer = (value?: string) => Boolean(value && /^Bearer [\w.-]{20,4096}$/.test(value));
// Do not forward the session to a redirect. The worker accepts manual, not error.
const redirect = 'manual';

export async function accountMember(authorization?: string) {
  if (!authorization || !bearer(authorization)) return false;
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      redirect, signal: AbortSignal.timeout(5000), headers: { authorization, apikey: supabasePublishable },
    });
    if (!response.ok) return false;
    const user: { id?: string; email_confirmed_at?: string; is_anonymous?: boolean } = await response.json();
    return Boolean(user.id && user.email_confirmed_at && !user.is_anonymous);
  } catch { return false; }
}

export async function accountCreator(authorization?: string): Promise<boolean> {
  if (!authorization || !bearer(authorization)) return false;
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/clover_is_creator`, {
      method: 'POST', redirect, signal: AbortSignal.timeout(5000),
      headers: { authorization, apikey: supabasePublishable, 'content-type': 'application/json' }, body: '{}',
    });
    return response.ok && await response.json() === true;
  } catch { return false; }
}
