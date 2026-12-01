import { useEffect, useSyncExternalStore } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { supabasePublishable, supabaseUrl } from '../account-config';

type Identity = { id: string; email: string };
type Status = { phase: 'loading' | 'error' | 'guest' } | { phase: 'member'; user: Identity };
let snapshot: Status = { phase: 'loading' };
let session: Session | null = null;
let loading: Promise<SupabaseClient> | undefined;
let failed = false;
let access: { token: string; client: SupabaseClient } | undefined;
const listeners = new Set<() => void>();
const subscribe = (listen: () => void) => { listeners.add(listen); return () => { listeners.delete(listen); }; };
const getSnapshot = () => snapshot;
export const accountScope = import.meta.env.DEV ? 'preview' : 'live';

function publish(next: Status) {
  if (next.phase === snapshot.phase && (next.phase !== 'member' || snapshot.phase === 'member' && next.user.id === snapshot.user.id && next.user.email === snapshot.user.email)) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

export function authClient() {
  loading ??= import('@supabase/supabase-js').then(({ createClient }) => {
    const client = createClient(supabaseUrl, supabasePublishable, { auth: { flowType: 'pkce', storageKey: `clover-${accountScope}-auth` } });
    client.auth.onAuthStateChange((_event, value) => {
      failed = false;
      session = value;
      if (access?.token !== value?.access_token) access = undefined;
      publish(value ? { phase: 'member', user: { id: value.user.id, email: value.user.email ?? '' } } : { phase: 'guest' });
    });
    return client;
  }).catch(error => { failed = true; publish({ phase: 'error' }); throw error; });
  return loading;
}

export function useAccount() {
  const status = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => { void authClient().catch(() => {}); }, []);
  return status;
}

export function retryAccount() {
  if (failed) { loading = undefined; publish({ phase: 'loading' }); }
  void authClient().catch(() => {});
}

export const currentAccountId = () => session?.user.id;

export async function accountData(owner: string) {
  const captured = session;
  if (!captured || captured.user.id !== owner) throw new Error('계정이 바뀌었어요.');
  if (access?.token === captured.access_token) return access.client;
  const { createClient } = await import('@supabase/supabase-js');
  if (session?.user.id !== owner) throw new Error('계정이 바뀌었어요.');
  const client = createClient(supabaseUrl, supabasePublishable, { accessToken: async () => {
    if (session?.user.id !== owner) throw new Error('계정이 바뀌었어요.');
    return session.access_token;
  } });
  access = { token: captured.access_token, client };
  return client;
}

export const accountHeaders = (json = false) => ({ ...(session?.access_token ? { authorization: `Bearer ${session.access_token}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}) });

export async function legacyEmailLogin(email: string, password: string) {
  const { auth } = await authClient();
  const result = await auth.signInWithPassword({ email, password });
  if (result.error) throw new Error('기존 이메일과 비밀번호를 확인해 주세요.');
}

export const usernameHint = '영문·숫자·밑줄 4~24자. 대소문자를 구분하지 않아요.';
const normalizeUsername = (value: string) => value.trim().toLowerCase();
const usernameValid = (value: string) => /^[a-z0-9_]{4,24}$/.test(normalizeUsername(value));
const taken = '이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.';

async function usernameRequest(action: 'check' | 'signup' | 'login', username: string, password?: string) {
  if (!usernameValid(username)) throw new Error(usernameHint);
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/clover-account`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20_000),
      headers: { apikey: supabasePublishable, 'content-type': 'application/json' },
      body: JSON.stringify({ action, username: normalizeUsername(username), password }),
    });
  } catch { throw new Error('계정에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
  const result = await response.json().catch(() => ({}));
  if (response.ok) return result;
  if (response.status === 429) throw new Error('시도 횟수가 많아요. 잠시 뒤 다시 시도해 주세요.');
  if (result.code === 'taken') throw new Error(taken);
  if (result.code === 'credentials') throw new Error('아이디 또는 비밀번호가 맞지 않아요.');
  if (result.code === 'password') throw new Error(action === 'signup' ? '비밀번호는 12자 이상으로 입력해 주세요. 한글이나 이모지를 길게 쓰면 더 짧게 입력해 주세요.' : '비밀번호 길이를 확인해 주세요.');
  throw new Error('계정에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
}

export async function usernameAvailable(username: string) {
  return (await usernameRequest('check', username)).available === true;
}

export async function usernameSignIn(username: string, password: string, signup: boolean) {
  const result = await usernameRequest(signup ? 'signup' : 'login', username, password);
  if (signup) return;
  const { auth } = await authClient();
  const { data, error } = await auth.setSession({ access_token: result.access_token, refresh_token: result.refresh_token });
  if (error || !data.session) throw new Error('로그인을 완료하지 못했어요. 다시 시도해 주세요.');
}

export async function myUsername(owner: string) {
  const { data, error } = await (await accountData(owner)).rpc('clover_my_username').abortSignal(AbortSignal.timeout(12_000));
  if (error) throw new Error('아이디를 불러오지 못했어요.');
  return typeof data === 'string' ? data : null;
}

export async function linkUsername(owner: string, username: string) {
  if (!usernameValid(username)) throw new Error(usernameHint);
  const { data, error } = await (await accountData(owner)).rpc('clover_link_username', { requested: normalizeUsername(username) }).abortSignal(AbortSignal.timeout(12_000));
  if (error?.code === '23505') throw new Error(taken);
  if (error || typeof data !== 'string') throw new Error('아이디를 연결하지 못했어요. 다시 시도해 주세요.');
  return data;
}

export async function signOutAccount() {
  const result = await (await authClient()).auth.signOut({ scope: 'local' });
  if (result.error) throw new Error('로그아웃을 끝내지 못했어요. 다시 시도해 주세요.');
}
