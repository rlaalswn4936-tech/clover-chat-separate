import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const base = Deno.env.get('SUPABASE_URL')!;
const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
const mailKey = Deno.env.get('CLOVER_RESEND_KEY')?.trim() ?? '';
const mailFrom = Deno.env.get('CLOVER_MAIL_FROM')?.trim() ?? '';
const live = 'https://cloverchat.baze.cloud';
const preview = Deno.env.get('CLOVER_PREVIEW_ORIGIN') || 'https://5173-c01fe77c-4ac0-4228-9445-924be0f2e174.preview-ncp.baze.cloud';
const senderAddress = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
const namedSender = /^[^<>\r\n]+ <([^<>\r\n]+)>$/.exec(mailFrom);
const ready = /^re_[\w-]+$/.test(mailKey) && senderAddress.test(namedSender?.[1] ?? mailFrom);
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'apikey, authorization, content-type', 'cache-control': 'no-store' };
const reply = (status: number, body: object) => Response.json(body, { status, headers });
const bad = (status: number, code: string) => reply(status, { code });
const encoder = new TextEncoder();
const hex = (value: Uint8Array) => Array.from(value, byte => byte.toString(16).padStart(2, '0')).join('');
const hash = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
const makeToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const validPassword = (value: string, minimum: number) => [...value].length >= minimum && !value.includes('\0') && encoder.encode(value).length <= 72;
const validEmail = (value: string) => value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) && !value.endsWith('.invalid');

async function readInput(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2048) { void reader.cancel().catch(() => {}); return; }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as Record<string, unknown> | null;
}

async function sendMail(address: string, origin: string, action: 'verify' | 'reset', token: string) {
  if (!ready) return false;
  const link = `${origin}/account#${action}=${token}`;
  const verify = action === 'verify';
  try {
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { authorization: `Bearer ${mailKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: mailFrom, to: [address], subject: verify ? 'Clover Chat 복구 이메일 확인' : 'Clover Chat 비밀번호 재설정',
        text: `${verify ? '복구용 이메일을 확인' : '새 비밀번호를 설정'}하려면 아래 링크를 열어 주세요. 링크는 ${verify ? '1시간' : '30분'} 동안 사용할 수 있어요.\n\n${link}\n\n직접 요청하지 않았다면 이 메일을 무시해 주세요.` }),
    });
    await sent.body?.cancel().catch(() => {});
    return sent.ok;
  } catch { return false; }
}

export const serveRecovery = (validNewPassword: (password: string) => boolean) => Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json')) return bad(400, 'invalid');
  const data = await readInput(req).catch(() => null);
  const action = data?.action;
  if (action !== 'signup' && action !== 'set-email' && action !== 'verify' && action !== 'recover' && action !== 'reset') return bad(400, 'invalid');
  const username = typeof data?.username === 'string' ? data.username.trim().toLowerCase() : '';
  const address = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
  const password = typeof data?.password === 'string' ? data.password : '';
  const token = typeof data?.token === 'string' ? data.token : '';
  const origin = req.headers.get('origin');
  // Email targets are never taken from a caller-supplied URL.
  const returnOrigin = origin === preview || origin === 'http://localhost:5173' || origin === 'http://127.0.0.1:5173' ? preview : live;
  if ((action === 'signup' || action === 'recover' || action === 'set-email') && !validEmail(address)) return bad(400, 'email');
  if ((action === 'signup' || action === 'recover') && !/^[a-z0-9_]{4,24}$/.test(username)) return bad(400, 'username');
  if ((action === 'verify' || action === 'reset') && !/^[a-f0-9]{64}$/.test(token)) return bad(400, 'expired');
  if ((action === 'signup' || action === 'reset') && !validNewPassword(password)) return bad(400, 'password');
  if (action === 'set-email' && !validPassword(password, 1)) return bad(400, 'password');
  if (action === 'recover' && !ready) return bad(503, 'mail-unavailable');

  try {
    const admin = createClient(base, secret, options);
    const auth = createClient(base, anon, options).auth;
    const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'unknown';
    const limit = await admin.rpc('clover_account_limit', { bucket: `recovery:${action}:${await hash(`${secret}:${ip.slice(0, 64)}`)}`, maximum: action === 'verify' || action === 'reset' ? 30 : 8 });
    if (limit.error) return bad(503, 'unavailable');
    if (!limit.data) return bad(429, 'limited');

    if (action === 'verify') {
      const verified = await admin.rpc('clover_recovery_confirm', { digest: await hash(token) });
      if (verified.error) return bad(503, 'unavailable');
      return verified.data ? reply(200, { verified: true }) : bad(400, 'expired');
    }
    if (action === 'reset') {
      const consumed = await admin.rpc('clover_recovery_consume', { digest: await hash(token) }).maybeSingle<{ owner_id: string; auth_email: string }>();
      if (consumed.error) return bad(503, 'unavailable');
      if (!consumed.data) return bad(400, 'expired');
      // Issue and redeem a provider recovery credential internally. No session or reset credential is returned to the browser.
      const link = await admin.auth.admin.generateLink({ type: 'recovery', email: consumed.data.auth_email });
      if (link.error || link.data.user.id !== consumed.data.owner_id) return bad(503, 'reset-failed');
      const recovered = await auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'recovery' });
      if (recovered.error || recovered.data.user?.id !== consumed.data.owner_id) return bad(503, 'reset-failed');
      const changed = await auth.updateUser({ password });
      if (changed.error) {
        await auth.signOut({ scope: 'local' });
        return bad(400, 'reset-failed');
      }
      const signedOut = await auth.signOut({ scope: 'global' });
      if (signedOut.error) {
        await auth.signOut({ scope: 'local' });
        return bad(503, 'reset-failed');
      }
      return reply(200, { changed: true });
    }

    if (action === 'recover') {
      // Defer all email-dependent work so the response does not disclose whether an account matched.
      EdgeRuntime.waitUntil((async () => {
        const contact = await admin.rpc('clover_account_limit', { bucket: `recovery-contact:${await hash(`${secret}:${address}`)}`, maximum: 3 });
        if (contact.error || !contact.data) return;
        const resetToken = makeToken();
        const issued = await admin.rpc('clover_recovery_issue', { requested: username, address, digest: await hash(resetToken) });
        if (!issued.error && issued.data) await sendMail(address, returnOrigin, 'reset', resetToken);
      })().catch(() => {}));
      return reply(202, { accepted: true });
    }

    let owner: string;
    if (action === 'signup') {
      const lookup = () => admin.rpc('clover_username_email', { requested: username });
      const existing = await lookup();
      if (existing.error) return bad(503, 'unavailable');
      if (existing.data) return bad(409, 'taken');
      const created = await admin.auth.admin.createUser({ email: `${crypto.randomUUID()}@accounts.cloverchat.invalid`, password, email_confirm: true, app_metadata: { clover_username: username } });
      if (created.error) return (await lookup()).data ? bad(409, 'taken') : bad(503, 'unavailable');
      owner = created.data.user.id;
    } else {
      const bearer = req.headers.get('authorization')?.match(/^Bearer ([\w.-]{20,4096})$/)?.[1];
      if (!bearer) return bad(401, 'credentials');
      const member = await auth.getUser(bearer);
      const user = member.data.user;
      if (member.error || user?.is_anonymous || !user?.email || !user.email_confirmed_at) return bad(401, 'credentials');
      const memberLimit = await admin.rpc('clover_account_limit', { bucket: `recovery-owner:${user.id}`, maximum: 5 });
      if (memberLimit.error) return bad(503, 'unavailable');
      if (!memberLimit.data) return bad(429, 'limited');
      const confirmed = await auth.signInWithPassword({ email: user.email, password });
      if (confirmed.error?.status === 429) return bad(429, 'limited');
      if (confirmed.error || confirmed.data.user?.id !== user.id) return bad(401, 'credentials');
      await auth.signOut({ scope: 'local' });
      owner = user.id;
    }

    const verifyToken = makeToken();
    const pending = await admin.rpc('clover_recovery_pending', { owner_id: owner, address, digest: await hash(verifyToken) });
    if (pending.error) return action === 'signup' ? reply(201, { created: true, pending: false, sent: false }) : bad(503, 'unavailable');
    let sent = false;
    if (ready) {
      const contact = await admin.rpc('clover_account_limit', { bucket: `verification-contact:${await hash(`${secret}:${address}`)}`, maximum: 5 });
      if (!contact.error && contact.data) sent = await sendMail(address, returnOrigin, 'verify', verifyToken);
    }
    return reply(action === 'signup' ? 201 : 200, { created: action === 'signup', pending: true, sent });
  } catch { return bad(503, 'unavailable'); }
});
