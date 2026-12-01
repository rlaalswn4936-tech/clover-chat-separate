import { useEffect, useId, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { newPasswordError, newPasswordHint, passwordMinimum, recoveryRequest, recoveryStatus, validNewPassword } from '../lib/recovery';

export function PasswordField({ label, value, onChange, disabled, purpose, reveal = false }: {
  label: string; value: string; onChange: (value: string) => void; disabled: boolean;
  purpose: 'current-password' | 'new-password'; reveal?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  const showHint = purpose === 'new-password' && label !== '비밀번호 확인';
  return <div className="studio-field">
    <label htmlFor={id}>{label}</label>
    <div className="account-password">
      <input id={id} name={label === '비밀번호 확인' ? 'password-confirm' : 'password'} type={visible ? 'text' : 'password'} autoComplete={purpose} autoCapitalize="none" spellCheck={false} minLength={purpose === 'new-password' ? passwordMinimum : 1} maxLength={72} aria-describedby={showHint ? `${id}-hint` : undefined} value={value} onChange={event => onChange(event.target.value)} disabled={disabled} required />
      {reveal && <button className="studio-secondary" type="button" aria-label={`${label} 보기`} aria-pressed={visible} aria-controls={id} disabled={disabled} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff aria-hidden="true" size={19} /> : <Eye aria-hidden="true" size={19} />}</button>}
    </div>
    {showHint && <p id={`${id}-hint`}>{newPasswordHint}</p>}
  </div>;
}

export function RecoveryEmailField({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  return <label className="studio-field">복구용 이메일<input name="recovery-email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={value} onChange={e => onChange(e.target.value)} disabled={disabled} required /></label>;
}

export function RecoverySettings({ owner }: { owner: string }) {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof recoveryStatus>> | 'error'>();
  const [retry, setRetry] = useState(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let ignore = false;
    void recoveryStatus(owner).then(value => { if (!ignore) setStatus(value); }).catch(() => { if (!ignore) setStatus('error'); });
    return () => { ignore = true; };
  }, [owner, retry]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await recoveryRequest({ action: 'set-email', owner, email, password });
      setPassword('');
      if (result.pending) setStatus('pending');
      if (result.sent) setMessage('확인 메일을 보냈어요. 받은 편지함에서 링크를 열어 주세요.');
      else setError('확인 메일을 보내지 못했어요. 잠시 뒤 다시 요청해 주세요.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : '확인 메일을 보내지 못했어요.'); }
    finally { setBusy(false); }
  }
  return <section className="studio-panel studio-stack">
    <h2>복구용 이메일</h2>
    <p role="status">{status === 'verified' ? '확인된 이메일이 있어요. 다른 주소를 확인하면 기존 주소를 대신해요.' : status === 'pending' ? '확인 대기 중인 주소가 있어요. 다시 보내려면 이메일을 입력해 주세요.' : status === 'none' ? '이메일을 확인해 두면 비밀번호를 잊었을 때 재설정할 수 있어요.' : status === 'error' ? '이메일 확인 상태를 불러오지 못했어요.' : '이메일 확인 상태를 불러오는 중이에요.'}</p>
    {status === 'error' && <div className="studio-actions"><button className="studio-secondary" type="button" onClick={() => { setStatus(undefined); setRetry(value => value + 1); }}>확인 상태 다시 불러오기</button></div>}
    <form className="studio-stack" onSubmit={submit}>
      <RecoveryEmailField value={email} onChange={setEmail} disabled={busy} />
      <PasswordField label="현재 비밀번호" value={password} onChange={setPassword} disabled={busy} purpose="current-password" />
      <div className="studio-actions"><button className="studio-button" type="submit" disabled={busy || status === undefined}>{busy ? '보내는 중…' : '확인 메일 보내기'}</button></div>
    </form>
    {message && <p role="status">{message}</p>}
    {error && <p className="studio-error" role="alert">{error}</p>}
  </section>;
}

export type RecoveryLink = { action: 'verify' | 'reset'; token: string };
export function recoveryLink(hash: string): RecoveryLink | undefined {
  const parsed = /^#(verify|reset)=(.*)$/.exec(hash);
  if (parsed) return { action: parsed[1] as RecoveryLink['action'], token: parsed[2] };
}

export function RecoveryLinkPanel({ link, onClose }: { link: RecoveryLink; onClose: () => void }) {
  const verify = link.action === 'verify';
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[a-f0-9]{64}$/.test(link.token);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !valid || done) return;
    if (!verify && !validNewPassword(password)) { setError(newPasswordError); return; }
    if (!verify && password !== confirmation) { setError('두 비밀번호가 달라요. 다시 입력해 주세요.'); return; }
    setBusy(true); setError('');
    try {
      await recoveryRequest(verify ? { action: 'verify', token: link.token } : { action: 'reset', token: link.token, password });
      setPassword(''); setConfirmation(''); setDone(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '다시 시도해 주세요.'); }
    finally { setBusy(false); }
  }
  return <section className="studio-panel studio-stack">
    <h2>{verify ? '복구용 이메일 확인' : '새 비밀번호 설정'}</h2>
    {done ? <p role="status">{verify ? '복구용 이메일을 확인했어요. 이제 아이디와 이 주소로 비밀번호 재설정을 요청할 수 있어요.' : '비밀번호를 바꿨어요. 새 비밀번호로 다시 로그인해 주세요.'}</p> : !valid ? <p className="studio-error" role="alert">올바른 링크가 아니에요. 새 메일을 요청해 주세요.</p> :
      <form className="studio-stack" onSubmit={submit}>
        {verify ? <p>이메일 주소를 계정의 복구용 주소로 확인해요.</p> : <>
          <PasswordField label="새 비밀번호" value={password} onChange={setPassword} disabled={busy} purpose="new-password" reveal />
          <PasswordField label="비밀번호 확인" value={confirmation} onChange={setConfirmation} disabled={busy} purpose="new-password" reveal />
        </>}
        <div className="studio-actions"><button className="studio-button" type="submit" disabled={busy}>{busy ? '처리 중…' : verify ? '이메일 확인' : '비밀번호 변경'}</button></div>
      </form>}
    {error && <p className="studio-error" role="alert">{error}</p>}
    <div className="studio-actions"><button className="studio-secondary" type="button" disabled={busy} onClick={onClose}>내 계정으로 돌아가기</button></div>
  </section>;
}
