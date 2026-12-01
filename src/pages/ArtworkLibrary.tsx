import { useEffect, useState, type FormEvent } from 'react';
import { FolderOpen, FolderPlus, ImagePlus, Trash2 } from 'lucide-react';
import { artworkAddress, type ArtworkFolder, type ArtworkItem, type ArtworkLibrary as Library, type ArtworkUse } from '../artwork';
import { accountImageAccept, prepareImage } from '../lib/account-images';
import { ArtworkError, artworkRequest } from '../lib/artwork';
import { ArtworkUses } from './ArtworkUses';

export function ArtworkLibrary({ onLibrary, onLocate }: { onLibrary: (library: Library) => void; onLocate: (tab: ArtworkUse['tab']) => void }) {
  const [data, setData] = useState<Library>();
  const [folder, setFolder] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [selected, setSelected] = useState('');
  const [moveTo, setMoveTo] = useState('');
  const [uses, setUses] = useState<ArtworkUse[]>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: true }>();
  const [revision, setRevision] = useState(0);
  const image = data?.images.find(item => item.id === selected);
  const visible = data?.images.filter(item => (item.folderId ?? '') === folder) ?? [];

  useEffect(() => {
    if (busy) return;
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      const active = new AbortController();
      request = active;
      void artworkRequest<Library>('', 'GET', undefined, active.signal).then(library => {
        if (!active.signal.aborted) { setData(library); onLibrary(library); }
      }).catch(() => {
        if (!active.signal.aborted) setFeedback({ text: '이미지 보관함을 불러오지 못했어요.', error: true });
      });
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => { request?.abort(); window.removeEventListener('focus', refresh); };
  }, [busy, revision, onLibrary]);

  function select(item?: ArtworkItem) {
    setSelected(item?.id ?? ''); setMoveTo(item?.folderId ?? ''); setUses(undefined); setFeedback(undefined);
  }
  async function change(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setFeedback(undefined);
    try { await action(); }
    catch (error) {
      if (error instanceof ArtworkError && error.uses) setUses(error.uses);
      setFeedback({ text: error instanceof Error && error.name !== 'TimeoutError' ? error.message : '이미지 관리에 연결하지 못했어요. 다시 시도해 주세요.', error: true });
    } finally { setBusy(false); }
  }
  function createFolder(event: FormEvent) {
    event.preventDefault();
    void change(async () => {
      const created = await artworkRequest<ArtworkFolder>('/folders', 'POST', { label: newFolder.trim() });
      select(); setFolder(created.id); setNewFolder(''); setFeedback({ text: '폴더를 만들었어요.' });
    });
  }
  function upload(file: File) {
    void change(async () => {
      const contents = await prepareImage(file);
      const label = Array.from(file.name.replace(/\.[^.]*$/, '').trim()).slice(0, 45).join('') || '새 이미지';
      const query = new URLSearchParams({ label, folder });
      const item = await artworkRequest<ArtworkItem>(`/images?${query}`, 'POST', contents);
      select(item); setFeedback({ text: '공개 이미지를 등록했어요. 편집 탭에서 골라 쓸 수 있어요.' });
    });
  }
  function move(item: ArtworkItem) {
    void change(async () => {
      const moved = await artworkRequest<ArtworkItem>(`/images/${item.id}`, 'PATCH', { folderId: moveTo || null });
      setFolder(moved.folderId ?? ''); select(moved); setFeedback({ text: '폴더를 옮겼어요. 연결된 화면에는 같은 그림이 계속 표시돼요.' });
    });
  }
  function inspect(item: ArtworkItem, remove = false) {
    void change(async () => {
      const result = await artworkRequest<{ uses: ArtworkUse[] }>(`/images/${item.id}/uses`);
      setUses(result.uses);
      if (!remove || result.uses.length) return;
      if (!window.confirm(`‘${item.label}’ 공개 이미지를 삭제할까요? 이전 주소로도 열 수 없고, 되돌릴 수 없어요.`)) return;
      await artworkRequest(`/images/${item.id}`, 'DELETE');
      const updated = data && { ...data, images: data.images.filter(current => current.id !== item.id) };
      if (updated) { setData(updated); onLibrary(updated); }
      select(); setFeedback({ text: '공개 이미지 파일을 삭제했어요.' });
    });
  }

  return <section className="studio-panel studio-stack" aria-labelledby="artwork-library-title">
    <h2 id="artwork-library-title"><ImagePlus size={19} aria-hidden="true" /> 공개 이미지 보관함</h2>
    <p>표지와 배너에 쓸 그림을 등록해요. 등록한 그림은 누구나 주소로 열 수 있어요.</p>
    {!data && !feedback?.error && <p role="status">보관함을 불러오는 중…</p>}
    {data && <>
      <div className="artwork-toolbar">
        <label className="studio-field"><span><FolderOpen size={15} aria-hidden="true" /> 보고 있는 폴더</span><select name="artwork-folder" disabled={busy} value={folder} onChange={event => { setFolder(event.target.value); select(); }}>
          <option value="">폴더 없음</option>{data.folders.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <form className="artwork-folder-form" onSubmit={createFolder}>
          <label className="studio-field">새 폴더 이름<input name="new-artwork-folder" maxLength={48} autoComplete="off" required value={newFolder} onChange={event => setNewFolder(event.target.value)} /></label>
          <button type="submit" className="studio-secondary" disabled={busy || !newFolder.trim()}><FolderPlus size={17} aria-hidden="true" /> 폴더 만들기</button>
        </form>
      </div>
      <label className="studio-field">새 공개 이미지 등록 (최대 5MB)<input name="new-artwork-image" type="file" accept={accountImageAccept} disabled={busy} onChange={event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) upload(file);
      }} /></label>
      {visible.length ? <ul className="studio-image-library artwork-grid">{visible.map(item => <li key={item.id}>
        <button type="button" aria-pressed={selected === item.id} onClick={() => select(item)} disabled={busy}>
          <img src={artworkAddress(item.id)} alt="" width="120" height="72" loading="lazy" decoding="async" /><strong>{item.label}</strong>
        </button>
      </li>)}</ul> : <p className="studio-empty">이 폴더에 등록된 그림이 없어요.</p>}
      {image && <div className="artwork-details studio-stack">
        <h3>{image.label}</h3>
        <div className="artwork-folder-form">
          <label className="studio-field">이동할 폴더<select name="artwork-move-to" value={moveTo} disabled={busy} onChange={event => setMoveTo(event.target.value)}><option value="">폴더 없음</option>{data.folders.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <button type="button" className="studio-secondary" disabled={busy || moveTo === (image.folderId ?? '')} onClick={() => move(image)}>폴더로 이동</button>
        </div>
        <div className="studio-actions">
          <button type="button" className="studio-secondary" disabled={busy} onClick={() => inspect(image)}>연결된 곳 확인</button>
          <button type="button" className="studio-remove" disabled={busy} onClick={() => inspect(image, true)}><Trash2 size={16} aria-hidden="true" /> 공개 이미지 삭제</button>
        </div>
        {uses && <ArtworkUses uses={uses} onLocate={onLocate} />}
      </div>}
    </>}
    {busy && <p role="status">이미지 보관함을 처리하는 중…</p>}
    {feedback && <p className={feedback.error ? 'studio-toast studio-error' : 'studio-toast'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}{feedback.error && !data && <> <button type="button" className="studio-secondary" onClick={() => { setFeedback(undefined); setRevision(value => value + 1); }}>다시 불러오기</button></>}</p>}
  </section>;
}
