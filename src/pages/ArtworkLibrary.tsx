import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Check, Copy, FolderOpen, FolderPlus, ImagePlus, Search, Trash2, Upload } from 'lucide-react';
import { artworkAddress, folderPath, folderWithChildren, maxArtwork, maxArtworkBytes, orderedFolders, recommendedFolders, type ArtworkFolder, type ArtworkItem, type ArtworkLibrary as Library, type ArtworkUse } from '../artwork';
import { accountImageAccept, prepareImage } from '../lib/account-images';
import { ArtworkError, artworkRequest } from '../lib/artwork';
import { ArtworkUses } from './ArtworkUses';
import { Modal } from './Modal';

type Scope = 'all' | 'none' | string;
type Upload = { key: string; file: File; state: 'wait' | 'busy' | 'ok' | 'fail'; error?: string };
type Feedback = { text: string; error?: true };
type Sort = 'new' | 'old' | 'name' | 'size';
type UseFilter = 'all' | 'used' | 'unused';
const accepted = accountImageAccept.split(',');
const bytes = (value = 0) => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(value / 1024))}KB`;
const message = (error: unknown) => error instanceof Error && error.name !== 'TimeoutError' ? error.message : '이미지 관리에 연결하지 못했어요. 다시 시도해 주세요.';

export function ArtworkLibrary({ onLibrary, onLocate, active = true }: { onLibrary: (library: Library) => void; onLocate: (tab: ArtworkUse['tab']) => void; active?: boolean }) {
  const [data, setData] = useState<Library>();
  const [scope, setScope] = useState<Scope>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [usage, setUsage] = useState<UseFilter>('all');
  const [checked, setChecked] = useState<string[]>([]);
  const [detail, setDetail] = useState('');
  const [queue, setQueue] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [revision, setRevision] = useState(0);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [newFolder, setNewFolder] = useState('');
  const [newParent, setNewParent] = useState('');
  const [rename, setRename] = useState('');
  const [bulkTo, setBulkTo] = useState('');
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const folders = data?.folders ?? [];
  const images = data?.images ?? [];
  const tree = useMemo(() => orderedFolders(folders), [folders]);
  const folderIds = new Set(folders.map(item => item.id));
  const current = folders.find(item => item.id === scope);
  const image = images.find(item => item.id === detail);

  useEffect(() => { if (active) setRevision(value => value + 1); }, [active]);
  useEffect(() => {
    if (busy || uploading) return;
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      const next = new AbortController();
      request = next;
      void artworkRequest<Library>('', 'GET', undefined, next.signal).then(library => {
        if (!next.signal.aborted) { setData(library); onLibrary(library); }
      }).catch(() => {
        if (!next.signal.aborted) setFeedback({ text: '이미지 보관함을 불러오지 못했어요.', error: true });
      });
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => { request?.abort(); window.removeEventListener('focus', refresh); };
  }, [busy, uploading, revision, onLibrary]);
  useEffect(() => { setRename(current?.label ?? ''); }, [current?.id, current?.label]);
  useEffect(() => { if (scope !== 'all' && scope !== 'none' && data && !folderIds.has(scope)) setScope('all'); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const inScope = (item: ArtworkItem) => scope === 'all' ? true
    : scope === 'none' ? !item.folderId || !folderIds.has(item.folderId)
    : Boolean(item.folderId) && folderWithChildren(folders, scope).includes(item.folderId as string);
  const countOf = (id: string) => images.filter(item => item.folderId && folderWithChildren(folders, id).includes(item.folderId)).length;
  const visible = images.filter(item => inScope(item)
    && item.label.toLowerCase().includes(query.trim().toLowerCase())
    && (usage === 'all' || (usage === 'used') === Boolean(item.useCount))).sort((a, b) => sort === 'name' ? a.label.localeCompare(b.label, 'ko')
    : sort === 'size' ? (b.size ?? 0) - (a.size ?? 0)
    : sort === 'old' ? (a.createdAt ?? '').localeCompare(b.createdAt ?? '') : (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const checkedItems = images.filter(item => checked.includes(item.id));
  const changed = (next: Library) => { setData(next); onLibrary(next); };

  async function change(action: () => Promise<void>) {
    if (busy || uploading) return;
    setBusy(true); setFeedback(undefined);
    try { await action(); }
    catch (error) { setFeedback({ text: message(error), error: true }); }
    finally { setBusy(false); }
  }

  async function process(items: Upload[], folderId: string) {
    setUploading(true); setFeedback(undefined);
    const mark = (key: string, state: Upload['state'], error?: string) => setQueue(list => list.map(item => item.key === key ? { ...item, state, error } : item));
    let done = 0;
    for (const item of items) {
      mark(item.key, 'busy');
      try {
        if (!accepted.includes(item.file.type)) throw new Error('JPG, PNG, WebP 형식만 올릴 수 있어요.');
        if (!item.file.size || item.file.size > maxArtworkBytes) throw new Error('파일이 5MB를 넘어요. 5MB 이하로 올려 주세요.');
        const contents = await prepareImage(item.file);
        const label = Array.from(item.file.name.replace(/\.[^.]*$/, '').trim()).slice(0, 45).join('') || '새 이미지';
        await artworkRequest<ArtworkItem>(`/images?${new URLSearchParams({ label, folder: folderId })}`, 'POST', contents);
        mark(item.key, 'ok'); done += 1;
      } catch (error) { mark(item.key, 'fail', message(error)); }
    }
    setUploading(false);
    setFeedback(done === items.length ? { text: `이미지 ${done}장을 등록했어요. 아래 목록에서 바로 골라 쓸 수 있어요.` } : { text: `${items.length}장 중 ${done}장을 등록했어요. 실패한 파일은 다시 올릴 수 있어요.`, error: done === 0 ? true : undefined });
  }
  function start(files: File[]) {
    if (!files.length || uploading || busy) return;
    const items = files.map(file => ({ key: crypto.randomUUID(), file, state: 'wait' as const }));
    setQueue(items);
    void process(items, scope === 'all' || scope === 'none' ? '' : scope);
  }
  function retry() {
    const failed = queue.filter(item => item.state === 'fail');
    setQueue(list => list.map(item => item.state === 'fail' ? { ...item, state: 'wait', error: undefined } : item));
    void process(failed, scope === 'all' || scope === 'none' ? '' : scope);
  }
  function drop(event: DragEvent) {
    event.preventDefault(); setDragging(false);
    start([...event.dataTransfer.files]);
  }

  function createFolder(event: FormEvent) {
    event.preventDefault();
    void change(async () => {
      const created = await artworkRequest<ArtworkFolder>('/folders', 'POST', { label: newFolder.trim(), parentId: newParent || null });
      setScope(created.id); setNewFolder(''); setFeedback({ text: '폴더를 만들었어요.' });
    });
  }
  function renameFolder(event: FormEvent) {
    event.preventDefault();
    if (!current || !rename.trim() || rename.trim() === current.label) return;
    void change(async () => {
      await artworkRequest(`/folders/${current.id}`, 'PATCH', { label: rename.trim() });
      setFeedback({ text: '폴더 이름을 바꿨어요. 이미지 주소와 연결은 그대로예요.' });
    });
  }
  function deleteFolder() {
    if (!current) return;
    if (countOf(current.id) || folders.some(item => item.parentId === current.id)) {
      setFeedback({ text: '폴더 안에 이미지나 하위 폴더가 남아 있어요. 먼저 다른 폴더로 옮겨 주세요. 이미지는 삭제되지 않았어요.', error: true }); return;
    }
    if (!window.confirm(`‘${current.label}’ 폴더를 삭제할까요? 빈 폴더만 지워지고 이미지에는 영향이 없어요.`)) return;
    void change(async () => {
      await artworkRequest(`/folders/${current.id}`, 'DELETE');
      setScope('all'); setFeedback({ text: '빈 폴더를 삭제했어요.' });
    });
  }
  function recommended() {
    void change(async () => {
      let made = 0;
      const found = new Map(folders.map(item => [item.label, item]));
      for (const group of recommendedFolders) {
        let parent = found.get(group.label);
        if (!parent) { parent = await artworkRequest<ArtworkFolder>('/folders', 'POST', { label: group.label }); found.set(group.label, parent); made += 1; }
        for (const child of group.children) {
          if (found.has(child)) continue;
          found.set(child, await artworkRequest<ArtworkFolder>('/folders', 'POST', { label: child, parentId: parent.id })); made += 1;
        }
      }
      setFeedback({ text: made ? `추천 폴더 ${made}개를 만들었어요. 기존 이미지는 옮기지 않았어요.` : '추천 폴더가 이미 모두 있어요.' });
    });
  }

  async function patchImage(item: ArtworkItem, fields: { label?: string; folderId?: string | null }) {
    const saved = await artworkRequest<ArtworkItem>(`/images/${item.id}`, 'PATCH', fields);
    return { ...item, ...saved };
  }
  function moveChecked() {
    void change(async () => {
      const target = bulkTo || null;
      let next = data as Library, moved = 0;
      for (const item of checkedItems) {
        if ((item.folderId ?? null) === target) continue;
        const saved = await patchImage(item, { folderId: target });
        next = { ...next, images: next.images.map(other => other.id === saved.id ? saved : other) }; moved += 1;
      }
      changed(next); setChecked([]);
      setFeedback({ text: `${moved}장을 옮겼어요. 연결된 화면에는 같은 그림이 계속 표시돼요.` });
    });
  }
  function deleteChecked() {
    const free = checkedItems.filter(item => !item.useCount), used = checkedItems.length - free.length;
    if (!free.length) { setFeedback({ text: '선택한 이미지가 모두 사용 중이라 삭제할 수 없어요. 사용처에서 먼저 바꿔 주세요.', error: true }); return; }
    if (!window.confirm(`사용하지 않는 ${free.length}장을 삭제할까요? 되돌릴 수 없어요.${used ? ` 사용 중인 ${used}장은 삭제하지 않아요.` : ''}`)) return;
    void change(async () => {
      let next = data as Library, removed = 0, blocked = 0;
      for (const item of free) {
        try { await artworkRequest(`/images/${item.id}`, 'DELETE'); next = { ...next, images: next.images.filter(other => other.id !== item.id) }; removed += 1; }
        catch (error) { if (error instanceof ArtworkError && error.uses) blocked += 1; else throw error; }
      }
      changed(next); setChecked(list => list.filter(id => next.images.some(other => other.id === id)));
      setFeedback({ text: `${removed}장을 삭제했어요.${used + blocked ? ` 사용 중인 ${used + blocked}장은 그대로 두었어요.` : ''}` });
    });
  }

  const folderButton = (id: Scope, label: string, count: number, depth = 0) => <li key={id}><button type="button" className="lib-folder" data-depth={depth} aria-current={scope === id ? 'true' : undefined} onClick={() => { setScope(id); setFoldersOpen(false); setChecked([]); }}>
    <span>{label}</span><small>{count}</small></button></li>;
  const folderLabel = scope === 'all' ? '전체 이미지' : scope === 'none' ? '폴더 없음' : folderPath(folders, scope);

  return <section className="studio-panel studio-stack artwork-library" aria-labelledby="artwork-library-title"
    onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={drop} data-dragging={dragging}>
    <div className="lib-head">
      <div><h2 id="artwork-library-title"><ImagePlus size={19} aria-hidden="true" /> 이미지 보관함</h2>
        <p>전체 {images.length}장 / 최대 {maxArtwork}장 · 등록한 그림은 누구나 주소로 열 수 있어요.</p></div>
      <button type="button" className="studio-button" disabled={busy || uploading || !data} onClick={() => input.current?.click()}><Upload size={17} aria-hidden="true" /> 이미지 업로드</button>
      <input ref={input} className="sr-only" tabIndex={-1} aria-label="이미지 파일 선택" type="file" multiple accept={accountImageAccept} onChange={event => { const files = [...(event.currentTarget.files ?? [])]; event.currentTarget.value = ''; start(files); }} />
    </div>
    <p className="lib-drop">여기로 파일을 끌어다 놓아도 올라가요. 업로드 위치: <strong>{scope === 'all' || scope === 'none' ? '폴더 없음' : folderLabel}</strong> · 파일당 5MB 이하 JPG·PNG·WebP</p>
    {queue.length > 0 && <div className="lib-queue" role="status" aria-label="업로드 진행 상태">
      <ul>{queue.map(item => <li key={item.key} data-state={item.state}><span>{item.file.name}</span><strong>{{ wait: '대기 중', busy: '올리는 중…', ok: '완료', fail: '실패' }[item.state]}</strong>{item.error && <small>{item.error}</small>}</li>)}</ul>
      <div className="studio-actions">
        {queue.some(item => item.state === 'fail') && <button type="button" className="studio-secondary" disabled={uploading} onClick={retry}>실패한 파일 다시 올리기</button>}
        <button type="button" className="studio-secondary" disabled={uploading} onClick={() => setQueue([])}>목록 닫기</button>
      </div>
    </div>}
    {!data && !feedback?.error && <p role="status">보관함을 불러오는 중…</p>}
    {data && <div className="lib-layout">
      <div className="lib-side">
        <button type="button" className="studio-secondary lib-folder-toggle" aria-expanded={foldersOpen} onClick={() => setFoldersOpen(open => !open)}><FolderOpen size={16} aria-hidden="true" /> 폴더: {folderLabel}</button>
        <div className="lib-folders" data-open={foldersOpen}>
          <ul aria-label="폴더">
            {folderButton('all', '전체 이미지', images.length)}
            {folderButton('none', '폴더 없음', images.filter(item => !item.folderId || !folderIds.has(item.folderId)).length)}
            {tree.map(({ folder, depth }) => folderButton(folder.id, folder.label, countOf(folder.id), depth))}
          </ul>
          {current && <form className="lib-folder-edit" onSubmit={renameFolder}>
            <label className="studio-field">폴더 이름 변경<input maxLength={48} autoComplete="off" value={rename} onChange={e => setRename(e.target.value)} /></label>
            <div className="studio-actions">
              <button type="submit" className="studio-secondary" disabled={busy || !rename.trim() || rename.trim() === current.label}>이름 변경</button>
              <button type="button" className="studio-remove" disabled={busy} onClick={deleteFolder}><Trash2 size={15} aria-hidden="true" /> 폴더 삭제</button>
            </div>
          </form>}
          <form className="lib-folder-edit" onSubmit={createFolder}>
            <label className="studio-field">새 폴더 이름<input maxLength={48} autoComplete="off" required value={newFolder} onChange={e => setNewFolder(e.target.value)} /></label>
            <label className="studio-field">위치<select value={newParent} onChange={e => setNewParent(e.target.value)}><option value="">최상위</option>{folders.filter(item => !item.parentId).map(item => <option key={item.id} value={item.id}>{item.label} 안</option>)}</select></label>
            <button type="submit" className="studio-secondary" disabled={busy || !newFolder.trim()}><FolderPlus size={16} aria-hidden="true" /> 폴더 만들기</button>
          </form>
          <button type="button" className="studio-secondary" disabled={busy} onClick={recommended}>추천 폴더 만들기</button>
        </div>
      </div>
      <div className="lib-main">
        <div className="lib-toolbar">
          <label className="studio-field"><span><Search size={14} aria-hidden="true" /> 이미지 이름 검색</span><input type="search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <label className="studio-field">정렬<select value={sort} onChange={e => setSort(e.target.value as Sort)}><option value="new">최신 업로드순</option><option value="old">오래된 업로드순</option><option value="name">이름순</option><option value="size">파일 크기순</option></select></label>
          <label className="studio-field">사용 여부<select value={usage} onChange={e => setUsage(e.target.value as UseFilter)}><option value="all">전체</option><option value="used">사용 중</option><option value="unused">사용하지 않음</option></select></label>
        </div>
        <div className="lib-selection" role="status">
          <span>{visible.length}장 표시 · {checkedItems.length}장 선택</span>
          {visible.length > 0 && <button type="button" className="studio-secondary" onClick={() => setChecked(list => visible.every(item => list.includes(item.id)) ? list.filter(id => !visible.some(item => item.id === id)) : [...new Set([...list, ...visible.map(item => item.id)])])}>{visible.every(item => checked.includes(item.id)) ? '선택 해제' : '모두 선택'}</button>}
        </div>
        {checkedItems.length > 0 && <div className="lib-bulk">
          <label className="studio-field">선택한 이미지 이동<select value={bulkTo} onChange={e => setBulkTo(e.target.value)}><option value="">폴더 없음</option>{tree.map(({ folder }) => <option key={folder.id} value={folder.id}>{folderPath(folders, folder.id)}</option>)}</select></label>
          <button type="button" className="studio-secondary" disabled={busy} onClick={moveChecked}>폴더로 이동</button>
          <button type="button" className="studio-remove" disabled={busy} onClick={deleteChecked}><Trash2 size={15} aria-hidden="true" /> 선택 삭제</button>
        </div>}
        {visible.length ? <ul className="lib-grid">{visible.map(item => <li key={item.id}>
          <input type="checkbox" className="lib-check" aria-label={`${item.label} 선택`} checked={checked.includes(item.id)} onChange={e => setChecked(list => e.target.checked ? [...list, item.id] : list.filter(id => id !== item.id))} />
          <button type="button" className="lib-card" onClick={() => setDetail(item.id)}>
            <span className="lib-thumb"><img src={artworkAddress(item.id)} alt="" loading="lazy" decoding="async" onLoad={e => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; setSizes(prev => prev[item.id] ? prev : { ...prev, [item.id]: `${w}×${h}` }); }} /></span>
            <strong>{item.label}</strong>
            <small>{bytes(item.size)} · {sizes[item.id] ?? '…'}</small>
            <small>{item.createdAt?.slice(0, 10)}</small>
            <span className={`studio-badge${item.useCount ? '' : ' muted'}`}>{item.useCount ? `${item.useCount}곳에서 사용 중` : '사용처 없음'}</span>
          </button>
        </li>)}</ul> : <p className="studio-empty">{!images.length ? '아직 등록한 이미지가 없어요. 위의 업로드 버튼을 눌러 보세요.' : query.trim() || usage !== 'all' ? '조건에 맞는 이미지가 없어요.' : '이 폴더에는 이미지가 없어요.'}</p>}
      </div>
    </div>}
    {(busy || uploading) && <p role="status">이미지 보관함을 처리하는 중…</p>}
    {feedback && <p className={feedback.error ? 'studio-toast studio-error' : 'studio-toast'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}{feedback.error && !data && <> <button type="button" className="studio-secondary" onClick={() => { setFeedback(undefined); setRevision(value => value + 1); }}>다시 불러오기</button></>}</p>}
    {image && data && <ImageDetail key={image.id} image={image} folders={folders} dimension={sizes[image.id]} busy={busy}
      onClose={() => setDetail('')}
      onLocate={tab => { setDetail(''); onLocate(tab); }}
      onSave={async fields => {
        if (busy) return;
        setBusy(true);
        try { const saved = await patchImage(image, fields); changed({ ...data, images: data.images.map(item => item.id === saved.id ? saved : item) }); }
        finally { setBusy(false); }
      }}
      onDelete={async () => {
        if (busy) return;
        setBusy(true);
        try {
          await artworkRequest(`/images/${image.id}`, 'DELETE');
          changed({ ...data, images: data.images.filter(item => item.id !== image.id) }); setChecked(list => list.filter(id => id !== image.id)); setDetail('');
          setFeedback({ text: '이미지를 삭제했어요.' });
        } finally { setBusy(false); }
      }} />}
  </section>;
}

function ImageDetail({ image, folders, dimension, busy, onClose, onLocate, onSave, onDelete }: {
  image: ArtworkItem; folders: ArtworkFolder[]; dimension?: string; busy: boolean; onClose: () => void; onLocate: (tab: ArtworkUse['tab']) => void;
  onSave: (fields: { label?: string; folderId?: string | null }) => Promise<void>; onDelete: () => Promise<void>;
}) {
  const [label, setLabel] = useState(image.label);
  const [folderId, setFolderId] = useState(image.folderId ?? '');
  const [uses, setUses] = useState<ArtworkUse[]>();
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const address = artworkAddress(image.id);
  const url = `${window.location.origin}${address}`;
  useEffect(() => {
    const abort = new AbortController();
    void artworkRequest<{ uses: ArtworkUse[] }>(`/images/${image.id}/uses`, 'GET', undefined, abort.signal).then(result => setUses(result.uses)).catch(() => { if (!abort.signal.aborted) setError('사용처를 확인하지 못했어요. 잠시 뒤 다시 열어 주세요.'); });
    return () => abort.abort();
  }, [image.id]);

  async function run(action: () => Promise<void>, done?: string) {
    setError(''); setNote('');
    try { await action(); if (done) setNote(done); }
    catch (caught) { if (caught instanceof ArtworkError && caught.uses) setUses(caught.uses); setError(message(caught)); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { setError('복사하지 못했어요. 아래 주소를 직접 선택해 복사해 주세요.'); }
  }
  const used = uses?.length ?? 0;
  return <Modal title="이미지 상세" onClose={onClose} wide>
    <div className="lib-detail">
      <div className="lib-detail-preview"><img src={address} alt={image.label} /></div>
      <div className="studio-stack">
        <form className="studio-stack" onSubmit={event => { event.preventDefault(); if (label.trim() && label.trim() !== image.label) void run(() => onSave({ label: label.trim() }), '이미지 이름을 바꿨어요. 이미지 주소는 그대로예요.'); }}>
          <label className="studio-field">이미지 이름 (표시 이름만 바뀌어요)<input maxLength={96} autoComplete="off" value={label} onChange={e => setLabel(e.target.value)} /></label>
          <button type="submit" className="studio-secondary" disabled={busy || !label.trim() || label.trim() === image.label}>이름 저장</button>
        </form>
        <dl className="lib-meta">
          <div><dt>형식</dt><dd>WebP</dd></div>
          <div><dt>해상도</dt><dd>{dimension ?? '확인 중…'}</dd></div>
          <div><dt>파일 크기</dt><dd>{bytes(image.size)}</dd></div>
          <div><dt>업로드 날짜</dt><dd>{image.createdAt?.slice(0, 10) ?? '-'}</dd></div>
          <div><dt>소속 폴더</dt><dd>{folderPath(folders, image.folderId) || '폴더 없음'}</dd></div>
        </dl>
        <div className="artwork-folder-form">
          <label className="studio-field">이동할 폴더<select value={folderId} onChange={e => setFolderId(e.target.value)}><option value="">폴더 없음</option>{orderedFolders(folders).map(({ folder }) => <option key={folder.id} value={folder.id}>{folderPath(folders, folder.id)}</option>)}</select></label>
          <button type="button" className="studio-secondary" disabled={busy || folderId === (image.folderId ?? '')} onClick={() => void run(() => onSave({ folderId: folderId || null }), '폴더를 옮겼어요. 연결된 화면에는 같은 그림이 계속 표시돼요.')}>폴더로 이동</button>
        </div>
        <div className="artwork-folder-form">
          <label className="studio-field">이미지 주소<input readOnly value={url} onFocus={e => e.currentTarget.select()} /></label>
          <button type="button" className="studio-secondary" onClick={() => void copy()}>{copied ? <><Check size={16} aria-hidden="true" /> 복사됨</> : <><Copy size={16} aria-hidden="true" /> 주소 복사</>}</button>
        </div>
        <div className="lib-uses">
          <h3>사용처</h3>
          {!uses ? <p role="status">사용처를 확인하는 중…</p> : used ? <>
            <p className="lib-warning">이 이미지는 현재 {used}곳에서 사용 중입니다. 삭제하면 해당 화면의 그림이 사라지거나 깨질 수 있어서 삭제할 수 없어요. 먼저 다른 이미지로 바꿔 주세요.</p>
            <ArtworkUses uses={uses} onLocate={onLocate} />
          </> : <p>사용처 없음</p>}
        </div>
        {note && <p className="studio-toast" role="status">{note}</p>}
        {error && <p className="studio-toast studio-error" role="alert">{error}</p>}
        <div className="studio-actions">
          <button type="button" className="studio-remove" disabled={busy || !uses || used > 0} onClick={() => {
            if (window.confirm(`‘${image.label}’ 이미지를 삭제할까요? 이전 주소로도 열 수 없고, 되돌릴 수 없어요.`)) void run(onDelete);
          }}><Trash2 size={16} aria-hidden="true" /> 이미지 삭제</button>
          <button type="button" className="studio-secondary" onClick={onClose}>닫기</button>
        </div>
      </div>
    </div>
  </Modal>;
}
