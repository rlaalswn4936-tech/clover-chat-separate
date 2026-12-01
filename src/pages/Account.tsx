import { useEffect, useId, useState, type FormEvent } from 'react';
import { ChevronLeft, Clover, KeyRound } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { legacyEmailLogin, linkUsername, myUsername, retryAccount, signOutAccount, useAccount, usernameAvailable, usernameHint, usernameSignIn } from '../lib/account';
import { legacyBatch, migrateLegacyRooms, restoreToAccount } from '../lib/account-import';
import { closeAccountRooms, currentRoomList, openAccountRooms, retryRoomSync, useRoomSync } from '../lib/account-rooms';
import { BackupNotFound, validCode } from '../lib/vault';
import { useCreatorSession } from '../lib/creator-session';
import { AccountImages } from './AccountImages';
import { RoomSyncNotice } from './AccountGate';
import { PasswordField, RecoveryEmailField, RecoveryLinkPanel, RecoverySettings, recoveryLink } from './AccountRecovery';
import { newPasswordError, recoveryRequest, validNewPassword } from '../lib/recovery';
import '../story.css';
import '../studio.css';
import '../account.css';

function UsernameField({ value, onChange, disabled, showCheck }: { value: string; onChange: (value: string) => void; disabled: boolean; showCheck: boolean }) {
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<{ value: string; text: string; error?: boolean }>();
  const hint = useId();
  return <div className="studio-stack">
    <label className="studio-field">아이디<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={4} maxLength={24} pattern="[A-Za-z0-9_]{4,24}" aria-describedby={showCheck ? hint : undefined} value={value} onChange={e => { setCheck(undefined); onChange(e.target.value); }} disabled={disabled} required /></label>
    {showCheck && <><p id={hint}>{usernameHint}</p><div className="studio-actions"><button className="studio-secondary" type="button" disabled={disabled || checking || value.length < 4} onClick={async () => {
      setChecking(true); setCheck(undefined);
      try {
        const available = await usernameAvailable(value);
        setCheck({ value, text: available ? '사용할 수 있는 아이디예요.' : '이미 사용 중인 아이디예요.', error: !available });
      } catch (error) { setCheck({ value, text: error instanceof Error ? error.message : '다시 확인해 주세요.', error: true }); }
      finally { setChecking(false); }
    }}>{checking ? '확인 중…' : '중복 확인'}</button></div>
    {check?.value === value && <p role="status" className={check.error ? 'studio-error' : undefined}>{check.text}</p>}</>}
  </div>;
}

function SignIn() {
  const [mode, setMode] = useState<'login' | 'signup' | 'legacy' | 'recover'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const signup = mode === 'signup';
  const legacy = mode === 'legacy';
  const recover = mode === 'recover';

  function switchMode(next: typeof mode) {
    setMode(next); setEmail(''); setPassword(''); setConfirmation(''); setError(''); setMessage('');
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (signup && !validNewPassword(password)) { setMessage(''); setError(newPasswordError); return; }
    if (signup && password !== confirmation) { setMessage(''); setError('두 비밀번호가 달라요. 다시 입력해 주세요.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      if (signup) {
        const result = await recoveryRequest({ action: 'signup', username, email, password });
        switchMode('login');
        setMessage(result.sent ? '계정을 만들고 확인 메일을 보냈어요. 받은 편지함에서 링크를 열어 주세요.' : '계정을 만들었지만 확인 메일은 보내지 못했어요. 로그인 후 복구용 이메일에서 다시 요청할 수 있어요.');
      } else if (recover) {
        await recoveryRequest({ action: 'recover', username, email });
        setMessage('재설정 요청을 받았어요. 입력한 정보가 확인된 계정과 일치하는 경우에만 링크를 보내요. 받은 편지함과 스팸함을 확인해 주세요.');
      } else if (legacy) await legacyEmailLogin(email.trim(), password);
      else await usernameSignIn(username, password, false);
      setPassword('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : '계정에 연결하지 못했어요.'); }
    finally { setBusy(false); }
  }
  return <section className="studio-panel studio-stack" aria-labelledby="account-form-title">
    <h2 id="account-form-title">{signup ? '아이디로 가입' : recover ? '비밀번호 찾기' : legacy ? '기존 이메일 계정 연결' : '아이디로 로그인'}</h2>
    <p>{signup ? '로그인에는 아이디를 써요. 복구용 이메일은 비밀번호를 잊었을 때 쓸 수 있도록 메일로 확인해요.' : recover ? '아이디와 확인을 마친 복구용 이메일을 입력해 주세요.' : legacy ? '이미 쓰던 이메일 계정으로 로그인한 뒤 아이디를 연결하면 기존 기록을 그대로 이어 쓸 수 있어요.' : '다른 기기에서도 같은 아이디로 대화와 이미지를 이어서 볼 수 있어요.'}</p>
    <form className="studio-stack" onSubmit={submit}>
      {legacy ? <label className="studio-field">이메일<input name="email" type="email" autoComplete="username" spellCheck={false} maxLength={254} value={email} onChange={e => setEmail(e.target.value)} disabled={busy} required /></label> :
        <UsernameField key={mode} value={username} onChange={setUsername} disabled={busy} showCheck={signup} />}
      {(signup || recover) && <RecoveryEmailField value={email} onChange={setEmail} disabled={busy} />}
      {!recover && <PasswordField key={`password-${mode}`} label="비밀번호" value={password} onChange={setPassword} disabled={busy} purpose={signup ? 'new-password' : 'current-password'} reveal={signup} />}
      {signup && <PasswordField label="비밀번호 확인" value={confirmation} onChange={setConfirmation} disabled={busy} purpose="new-password" reveal />}
      <div className="studio-actions"><button className="studio-button" type="submit" disabled={busy}>{busy ? '처리 중…' : signup ? '가입하기' : recover ? '재설정 링크 요청' : legacy ? '이메일로 로그인' : '로그인'}</button>
        <button className="studio-secondary" type="button" disabled={busy} onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? '새 계정 만들기' : '로그인으로 돌아가기'}</button></div>
    </form>
    {mode === 'login' && <div className="studio-actions"><button className="studio-secondary" type="button" disabled={busy} onClick={() => switchMode('recover')}>비밀번호 찾기</button><button className="studio-secondary" type="button" disabled={busy} onClick={() => switchMode('legacy')}>기존 이메일 계정 연결</button></div>}
    {message && <p role="status">{message}</p>}
    {error && <p className="studio-error" role="alert">{error}</p>}
  </section>;
}

function LinkUsername({ owner, onLinked }: { owner: string; onLinked: (username: string) => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="studio-stack" onSubmit={async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { onLinked(await linkUsername(owner, value)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '다시 시도해 주세요.'); }
    finally { setBusy(false); }
  }}>
    <p>아이디를 한 번 연결하면 다음부터 같은 비밀번호로 로그인할 수 있어요. 기존 기록은 그대로 남고 아이디는 바꿀 수 없어요.</p>
    <UsernameField value={value} onChange={setValue} disabled={busy} showCheck />
    <div className="studio-actions"><button className="studio-button" type="submit" disabled={busy}>{busy ? '연결 중…' : '아이디 연결'}</button></div>
    {error && <p className="studio-error" role="alert">{error}</p>}
  </form>;
}

function AccountLibrary({ owner, email, back }: { owner: string; email: string; back: string }) {
  const creator = useCreatorSession();
  const sync = useRoomSync(owner);
  const [count, setCount] = useState(() => legacyBatch(owner).length);
  const [progress, setProgress] = useState(0);
  const [work, setWork] = useState<'import' | 'restore' | 'logout'>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [migrationFailed, setMigrationFailed] = useState(false);
  const [username, setUsername] = useState<string | null>();
  const [usernameError, setUsernameError] = useState(false);
  const [usernameRetry, setUsernameRetry] = useState(0);
  const label = username ?? (email.endsWith('@accounts.cloverchat.invalid') ? '' : email);
  const progressLabel = useId();
  useEffect(() => { void openAccountRooms(owner); }, [owner]);
  useEffect(() => {
    let ignore = false;
    void myUsername(owner).then(value => { if (!ignore) setUsername(value); }).catch(() => { if (!ignore) setUsernameError(true); });
    return () => { ignore = true; };
  }, [owner, usernameRetry]);
  useEffect(() => {
    if (work !== 'import') return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [work]);

  async function migrate(tabOnly = false) {
    if (work) return;
    if (tabOnly && !window.confirm('암호화 백업은 빼고 이 탭에 남아 있는 기록만 가져올까요? 원래 백업은 그대로 남아요.')) return;
    setWork('import'); setProgress(0); setError(''); setNotice('');
    try {
      await migrateLegacyRooms(owner, setProgress, tabOnly);
      setNotice(`기존 채팅방 ${count}개를 이 계정에서 확인할 수 있어요. 이 탭의 원본은 그대로 두었어요.`);
      setCount(0);
    } catch (failure) { setMigrationFailed(true); setError(failure instanceof Error ? failure.message : '이전을 마치지 못했어요. 원본은 남아 있어요.'); }
    finally { setWork(undefined); }
  }

  async function restore(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (work || !sync.ready) return;
    const value = code.trim();
    if (!validCode.test(value)) { setError('복원 코드 43자를 그대로 붙여넣어 주세요.'); return; }
    setWork('restore'); setError(''); setNotice('');
    try {
      const result = await restoreToAccount(owner, value, currentRoomList().next);
      setCode('');
      setNotice(result.existed ? '이 백업은 이미 이 계정으로 가져왔어요. 중복으로 만들지 않았어요.' : `대화 ${result.turns}턴을 새 채팅방으로 가져왔어요.`);
    } catch (failure) { setError(failure instanceof BackupNotFound ? '이 앱에서 해당 백업을 찾지 못했어요. 복원 코드를 만든 주소에서 열어 주세요.' : '백업을 가져오지 못했어요. 복원 코드를 확인한 뒤 다시 시도해 주세요.'); }
    finally { setWork(undefined); }
  }
  async function logout() {
    if (work || sync.pending) return;
    setWork('logout'); setError('');
    try { await signOutAccount(); closeAccountRooms(); }
    catch { setError('로그아웃하지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
    finally { setWork(undefined); }
  }
  return <>
    <section className="studio-panel studio-stack">
      <h2>로그인한 계정</h2>{label && <p className="account-email">{label}</p>}
      {usernameError ? <div role="status">아이디를 불러오지 못했어요. <button className="studio-secondary" type="button" onClick={() => { setUsernameError(false); setUsernameRetry(value => value + 1); }}>다시 불러오기</button></div> :
        username === undefined ? <p role="status">아이디를 확인하는 중이에요.</p> : username === null && <LinkUsername owner={owner} onLinked={value => { setUsername(value); setNotice('기존 계정에 아이디를 연결했어요.'); }} />}
      <div className="studio-actions"><Link className="studio-button" to={notice.startsWith('기존 채팅방') ? '/chats' : back}>채팅 서재 열기</Link>{creator && <Link className="studio-secondary" to="/studio">제작자 모드</Link>}
        <button type="button" className="studio-secondary" onClick={() => void logout()} disabled={Boolean(work) || sync.pending}>로그아웃</button></div>
      {sync.pending && <RoomSyncNotice />}
      {!sync.ready && sync.error && <><p role="status">서재를 아직 불러오지 못했어요.</p><button type="button" className="studio-secondary" onClick={() => void retryRoomSync()}>서재 다시 불러오기</button></>}
    </section>
    {username && <RecoverySettings owner={owner} />}
    {count > 0 && <section className="studio-panel studio-stack account-migration">
      <h2>이 탭의 기존 채팅방 {count}개</h2>
      <p>{label ? <><strong className="account-email">{label}</strong> 계정</> : '현재 계정'}으로 제목, 대화, 사진, 초안과 기억을 한 번에 가져와요. 방마다 복원 코드를 입력하지 않아도 돼요.</p>
      <div className="studio-actions"><button type="button" className="studio-button" disabled={Boolean(work)} onClick={() => void migrate()}>{work === 'import' ? '가져오는 중…' : migrationFailed ? '이 계정으로 이어서 가져오기' : '이 계정으로 가져오기'}</button>
        {migrationFailed && <button type="button" className="studio-secondary" disabled={Boolean(work)} onClick={() => void migrate(true)}>이 탭의 기록만 가져오기</button>}</div>
      {(work === 'import' || migrationFailed) && <><p id={progressLabel} role="status">{count}개 중 {progress}개 확인했어요.</p><progress value={progress} max={count} aria-labelledby={progressLabel} /></>}
    </section>}
    {notice && <p className="studio-toast" role="status">{notice}</p>}
    {error && <p className="studio-toast studio-error" role="alert">{error}</p>}
    <AccountImages owner={owner} />
    <details className="studio-panel account-restore">
      <summary>예전 복원 코드로 방 가져오기</summary>
      <form className="studio-stack" onSubmit={restore}>
        <p>이 탭에는 없고 복원 코드만 가지고 있는 방을 새 채팅방으로 불러올 수 있어요. 예전 백업은 수정하지 않아요.</p>
        <label className="studio-field">복원 코드<input name="legacy-restore-code" value={code} onChange={e => setCode(e.target.value)} required maxLength={48} autoComplete="off" spellCheck={false} /></label>
        <button type="submit" className="studio-button" disabled={Boolean(work) || !sync.ready || sync.pending}>{work === 'restore' ? '가져오는 중…' : '이 계정으로 백업 가져오기'}</button>
      </form>
    </details>
  </>;
}

export default function Account() {
  const account = useAccount();
  const { state, hash } = useLocation();
  const [link, setLink] = useState(() => recoveryLink(hash));
  useEffect(() => {
    const incoming = recoveryLink(hash);
    if (incoming) {
      setLink(incoming);
      window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`);
    }
  }, [hash]);
  const back = typeof state?.from === 'string' && /^\/chats(?:[/?]|$)/.test(state.from) ? state.from : '/chats';
  return <main className="story-shell studio account-view">
    <a className="skip-chat" href="#account-content">내 계정 내용으로 건너뛰기</a>
    <header className="messenger-bar"><Link className="icon-button" to="/" aria-label="표지로 돌아가기"><ChevronLeft aria-hidden="true" /></Link><span className="wordmark" translate="no"><Clover size={17} aria-hidden="true" /> Clover Chat</span></header>
    <div className="studio-content account-sheet" id="account-content" tabIndex={-1}>
      <div className="studio-title"><span className="studio-emblem"><KeyRound size={21} aria-hidden="true" /></span><h1>내 계정</h1><p>나만의 채팅 서재와 이미지를 보관해요.</p></div>
      {link ? <RecoveryLinkPanel key={`${link.action}:${link.token}`} link={link} onClose={() => setLink(undefined)} /> : <>
      {account.phase === 'loading' && <p className="studio-toast" role="status">로그인 상태를 확인하고 있어요.</p>}
      {account.phase === 'error' && <section className="studio-panel studio-stack"><p role="status">로그인 상태를 확인하지 못했어요.</p><button className="studio-secondary" type="button" onClick={retryAccount}>다시 연결</button></section>}
      {account.phase === 'guest' && <SignIn />}
      {account.phase === 'member' && <AccountLibrary key={account.user.id} owner={account.user.id} email={account.user.email} back={back} />}
      </>}
    </div>
  </main>;
}
