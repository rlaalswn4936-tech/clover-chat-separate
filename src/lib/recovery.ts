import { supabasePublishable, supabaseUrl } from '../account-config';
import { accountData, accountHeaders, currentAccountId } from './account';
export { passwordMinimum, validNewPassword } from '../../supabase/functions/_shared/password';

export const newPasswordHint = '영문 소문자, 숫자, 특수문자를 각각 하나 이상 넣어 10자 이상으로 입력해 주세요.';
export const newPasswordError = `${newPasswordHint} 한글이나 이모지를 많이 썼다면 더 짧게 입력해 주세요.`;

type Request = { action: 'signup'; username: string; email: string; password: string }
  | { action: 'set-email'; email: string; password: string; owner: string }
  | { action: 'recover'; username: string; email: string }
  | { action: 'verify'; token: string }
  | { action: 'reset'; token: string; password: string };

const unavailable = '지금은 계정 설정에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
const messages: Record<string, string> = {
  taken: '이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.',
  email: '메일을 받을 수 있는 이메일 주소를 입력해 주세요.',
  username: '아이디 형식을 확인해 주세요. 영문·숫자·밑줄 4~24자예요.',
  password: newPasswordError,
  credentials: '현재 비밀번호와 로그인 상태를 확인해 주세요.',
  limited: '시도 횟수가 많아요. 잠시 뒤 다시 시도해 주세요.',
  expired: '이미 사용했거나 만료된 링크예요. 새 메일을 요청해 주세요.',
  'reset-failed': '재설정을 마치지 못했어요. 새 비밀번호로 로그인을 시도하고, 로그인이 안 되면 비밀번호 찾기에서 새 링크를 요청해 주세요.',
  'mail-unavailable': '현재 복구 메일을 발송할 수 없어요. 잠시 뒤 다시 시도해 주세요.',
};

export async function recoveryRequest(input: Request) {
  const owner = input.action === 'set-email' ? input.owner : undefined;
  if (owner && owner !== currentAccountId()) throw new Error('계정이 바뀌었어요. 다시 로그인해 주세요.');
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/clover-recovery-v2`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20_000),
      headers: { apikey: supabasePublishable, 'content-type': 'application/json', ...(owner ? accountHeaders() : {}) },
      body: JSON.stringify({ ...input, owner: undefined }),
    });
  } catch { throw new Error(unavailable); }
  const result = await response.json().catch(() => null);
  if (response.ok && result && typeof result === 'object') return { sent: result.sent === true, pending: result.pending === true };
  const code = result?.code;
  if (input.action === 'set-email' && code === 'password') throw new Error('현재 비밀번호를 확인해 주세요.');
  throw new Error(typeof code === 'string' && Object.hasOwn(messages, code) ? messages[code] : unavailable);
}

export async function recoveryStatus(owner: string) {
  const { data, error } = await (await accountData(owner)).rpc('clover_recovery_status').abortSignal(AbortSignal.timeout(12_000));
  if (error || (data !== 'verified' && data !== 'pending' && data !== 'none')) throw new Error(unavailable);
  return data as 'verified' | 'pending' | 'none';
}
