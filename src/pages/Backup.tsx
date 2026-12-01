import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CloudUpload, Copy, X } from 'lucide-react';
import type { useBackup } from '../lib/use-backup';

export function BackupDialog({ backup, hasTurns, canCreate, onClose }: { backup: ReturnType<typeof useBackup>; hasTurns: boolean; canCreate: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState('');
  const [restoredTurns, setRestoredTurns] = useState<number>();
  const busy = backup.status === 'busy';
  useEffect(() => { dialog.current?.showModal(); }, []);

  async function restore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRestoredTurns(await backup.pair('restore', code));
  }

  async function copy() {
    if (!backup.code) return;
    try { await navigator.clipboard.writeText(backup.code); setCopied('복원 코드를 복사했어요.'); }
    catch { codeField.current?.select(); setCopied('선택한 코드를 길게 눌러 복사해 주세요.'); }
  }

  return <dialog ref={dialog} className="profile backup-dialog" aria-labelledby="backup-title" onClose={onClose} onCancel={e => { if (busy) e.preventDefault(); }}>
    <section className="backup-inner">
      <button className="icon-button profile-close" aria-label="대화 백업 닫기" type="button" disabled={busy} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      <span className="studio-emblem"><CloudUpload size={20} aria-hidden="true" /></span>
      <h2 id="backup-title">대화 백업</h2>
      <p>{import.meta.env.DEV ? '미리보기 백업이에요. 공개 앱에서 만든 코드는 공개 앱에서만 복원할 수 있어요.' : '공개 앱 백업이에요. 다른 기기에서도 이 공개 주소를 열어 복원해 주세요.'}</p>
      {backup.code ? <>
        <p>다른 기기에서 대화, 내 프로필 사진, 유저노트와 기억을 불러오려면 이 코드를 보관해 주세요. 코드를 가진 사람은 백업을 열 수 있어요.</p>
        <label className="studio-field">복원 코드<input name="saved-code" autoComplete="off" spellCheck={false} className="code-field" ref={codeField} value={backup.code} readOnly onFocus={e => e.currentTarget.select()} /></label>
        <div className="studio-actions"><button type="button" className="studio-button" onClick={copy}><Copy size={16} aria-hidden="true" /> 코드 복사</button><button type="button" className="studio-secondary" onClick={() => void backup.refresh()} disabled={busy}>지금 동기화</button></div>
        {copied && <p className="studio-toast" role="status">{copied}</p>}
      </> : <>
        <p>백업을 켜면 대화, 내 프로필 사진, 유저노트와 기억을 암호화해 저장해요. 다른 기기에서는 같은 앱을 열고 코드로 불러올 수 있어요.</p>
        <button type="button" className="studio-button" disabled={busy || !canCreate} onClick={() => void backup.pair('create')}>대화 백업 켜기</button>
        <form className="restore-form" onSubmit={restore}>
          <label className="studio-field">이미 복원 코드가 있나요?<input name="restore-code" value={code} onChange={e => setCode(e.target.value)} placeholder="복원 코드 붙여넣기…" autoCapitalize="none" autoComplete="off" spellCheck={false} required /></label>
          {hasTurns && <p>불러오면 이 방의 대화와 설정이 백업 기록으로 바뀌어요. 지금 내용을 보관하려면 새 방에서 불러와 주세요.</p>}
          <p>복원한 방은 백업을 만들었던 캐릭터의 폴더에 들어가요.</p>
          <button type="submit" className="studio-secondary" disabled={busy}>대화 불러오기</button>
        </form>
      </>}
      {busy && <p className="studio-toast" role="status">대화 기록을 확인하는 중…</p>}
      {backup.notice && <p className="studio-toast" role="alert">{backup.notice}</p>}
      {backup.code && backup.status === 'done' && <p className="studio-toast" role="status">{restoredTurns === undefined ? '대화와 설정을 백업했어요.' : restoredTurns ? `대화 ${restoredTurns.toLocaleString('ko-KR')}턴을 불러왔어요.` : '시작 장면과 저장된 설정을 불러왔어요. 이 백업에는 아직 답장이 없어요.'}</p>}
      {restoredTurns !== undefined && <button type="button" className="studio-button" disabled={busy} onClick={() => dialog.current?.close()}>복원한 채팅방 보기</button>}
    </section>
  </dialog>;
}
