import { useCallback, useEffect, useRef, useState } from 'react';
import { accountHeaders } from '../lib/account';

type Creator = { user_id: string; username: string | null; is_root: boolean };
type Found = { user_id: string; username: string; is_creator: boolean; is_root: boolean };
type Log = { at: string; actor_name: string | null; target_name: string | null; action: 'grant' | 'revoke' | 'denied' };
const actionLabel = { grant: '제작자 권한 부여', revoke: '제작자 권한 해제', denied: '최상위 관리자 변경 시도 차단' } as const;

async function call<T>(path: string, init?: { method: 'POST'; body: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/studio/admin/${path}`, {
      cache: 'no-store', method: init?.method ?? 'GET', signal: AbortSignal.timeout(15_000),
      headers: accountHeaders(Boolean(init)), body: init ? JSON.stringify(init.body) : undefined,
    });
  } catch { throw new Error('인터넷 연결을 확인해 주세요.'); }
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || data === null) throw new Error(data?.error ?? '연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  return data;
}

export async function readRoot(): Promise<boolean> {
  try { return (await call<{ root: boolean }>('session')).root === true; } catch { return false; }
}

export function StudioAccess() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<Found[]>();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useRef(0);

  const load = useCallback(async () => {
    try {
      const [list, audit] = await Promise.all([call<Creator[]>('creators'), call<Log[]>('audit')]);
      setCreators(list); setLogs(audit);
    } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : '불러오지 못했어요.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function search(event: React.FormEvent) {
    event.preventDefault();
    const id = ++live.current;
    if (term.trim().length < 2) { setFailed(true); setMessage('아이디를 두 글자 이상 입력해 주세요.'); return; }
    setBusy(true); setFailed(false); setMessage('');
    try { const rows = await call<Found[]>(`accounts?q=${encodeURIComponent(term.trim())}`); if (id === live.current) setFound(rows); }
    catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : '검색하지 못했어요.'); }
    setBusy(false);
  }

  async function change(account: { user_id: string; username: string | null }, creator: boolean) {
    const name = account.username ?? '이 계정';
    if (!window.confirm(creator ? `‘${name}’에게 제작자 권한을 줄까요?\n제작자는 홈, 게시글, 캐릭터, 이미지를 바꿀 수 있어요.` : `‘${name}’의 제작자 권한을 해제할까요?\n이 계정의 대화와 이미지는 그대로 남아요.`)) return;
    setBusy(true); setFailed(false);
    try {
      await call('set', { method: 'POST', body: { target: account.user_id, creator } });
      setMessage(creator ? `${name}에게 제작자 권한을 줬어요.` : `${name}의 제작자 권한을 해제했어요.`);
      setFound(rows => rows?.map(row => row.user_id === account.user_id ? { ...row, is_creator: creator } : row));
      await load();
    } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : '바꾸지 못했어요.'); }
    setBusy(false);
  }

  return <div className="studio-stack">
    <section className="studio-panel studio-stack" aria-labelledby="access-creators"><h2 id="access-creators">현재 제작자</h2>
      <ul className="access-list">{creators.map(item => <li key={item.user_id}><strong>{item.username ?? '(아이디 없음)'}</strong>
        {item.is_root ? <span className="access-badge">최상위 관리자</span> : <button type="button" className="studio-remove" disabled={busy} aria-label={`${item.username ?? '계정'} 제작자 권한 해제`} onClick={() => void change(item, false)}>권한 해제</button>}</li>)}</ul>
    </section>
    <section className="studio-panel studio-stack" aria-labelledby="access-search"><h2 id="access-search">계정 찾기</h2>
      <form className="studio-stack" onSubmit={e => void search(e)}>
        <label className="studio-field">아이디<input name="account-search" value={term} maxLength={24} autoComplete="off" onChange={e => setTerm(e.target.value)} placeholder="아이디 일부 (두 글자 이상)" /></label>
        <div className="studio-actions"><button type="submit" className="studio-button" disabled={busy}>검색</button></div>
      </form>
      {found && (found.length === 0 ? <p>일치하는 계정이 없어요.</p> : <ul className="access-list">{found.map(item => <li key={item.user_id}><span><strong>{item.username}</strong> <span className="access-badge" data-on={item.is_creator || undefined}>{item.is_root ? '최상위 관리자' : item.is_creator ? '제작자' : '일반 사용자'}</span></span>
        {!item.is_root && (item.is_creator
          ? <button type="button" className="studio-remove" disabled={busy} onClick={() => void change(item, false)}>권한 해제</button>
          : <button type="button" className="studio-button" disabled={busy} onClick={() => void change(item, true)}>제작자로 지정</button>)}</li>)}</ul>)}
    </section>
    {message && <p role={failed ? 'alert' : 'status'} className={failed ? 'studio-toast studio-error' : 'studio-toast'}>{message}</p>}
    <section className="studio-panel studio-stack" aria-labelledby="access-log"><h2 id="access-log">권한 변경 이력</h2>
      {logs.length === 0 ? <p>아직 변경 이력이 없어요.</p> : <ul className="access-list">{logs.map((log, i) => <li key={i}><span>{new Date(log.at).toLocaleString('ko-KR')} · {log.actor_name ?? '알 수 없음'} → <strong>{log.target_name ?? '알 수 없음'}</strong></span><span>{actionLabel[log.action]}</span></li>)}</ul>}
    </section>
  </div>;
}
