import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const base = Deno.env.get('SUPABASE_URL')!;
const adminKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const publicKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const headers = {
  'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'apikey, content-type', 'cache-control': 'no-store',
};
const reply = (status: number, body: object) => Response.json(body, { status, headers });
const bad = (status: number, code: string) => reply(status, { code });

async function input(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2048) { void reader.cancel().catch(() => {}); return; }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as Record<string, unknown> | null;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json')) return bad(400, 'invalid');
  const data = await input(req).catch(() => null);
  const action = data?.action;
  if (action !== 'check' && action !== 'signup' && action !== 'login') return bad(400, 'invalid');
  const username = typeof data?.username === 'string' ? data.username.trim().toLowerCase() : '';
  if (!/^[a-z0-9_]{4,24}$/.test(username)) return bad(400, 'username');
  const password = typeof data?.password === 'string' ? data.password : '';
  const encoder = new TextEncoder();
  if (action !== 'check' && (!password || encoder.encode(password).length > 72 || password.includes('\0') || (action === 'signup' && [...password].length < 12))) return bad(400, 'password');

  try {
    const admin = createClient(base, adminKey, options);
    const forwarded = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
    const ip = req.headers.get('cf-connecting-ip') ?? forwarded ?? 'unknown';
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${adminKey}:${ip.slice(0, 64)}`)));
    const hostKey = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
    const limit = await admin.rpc('clover_account_limit', { bucket: `${action}:${hostKey}`, maximum: action === 'signup' ? 8 : 40 });
    if (limit.error) return bad(503, 'unavailable');
    if (!limit.data) return bad(429, 'limited');
    if (action === 'login') {
      const perName = await admin.rpc('clover_account_limit', { bucket: `login-pair:${hostKey}:${username}`, maximum: 10 });
      if (perName.error) return bad(503, 'unavailable');
      if (!perName.data) return bad(429, 'limited');
    }

    const lookup = () => admin.rpc('clover_username_email', { requested: username });
    const found = await lookup();
    if (found.error) return bad(503, 'unavailable');
    if (action === 'check') return reply(200, { available: !found.data });
    let email = found.data as string | null;
    if (action === 'signup') {
      if (email) return bad(409, 'taken');
      email = `${crypto.randomUUID()}@accounts.cloverchat.invalid`;
      const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { clover_username: username } });
      if (created.error) return (await lookup()).data ? bad(409, 'taken') : bad(503, 'unavailable');
      // Separate session creation from signup, so a transient login failure can't hide a successful signup.
      return reply(201, { created: true });
    }

    const client = createClient(base, publicKey, options);
    const signed = await client.auth.signInWithPassword({ email: email ?? 'missing@accounts.cloverchat.invalid', password });
    if (signed.error?.status === 429) return bad(429, 'limited');
    if (signed.error && (signed.error.status ?? 500) >= 500) return bad(503, 'unavailable');
    if (!email || signed.error || !signed.data.session) return bad(401, 'credentials');
    const { access_token, refresh_token } = signed.data.session;
    return reply(200, { access_token, refresh_token });
  } catch { return bad(503, 'unavailable'); }
});
