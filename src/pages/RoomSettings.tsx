import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { BookOpen, Brain, Camera, CloudUpload, EllipsisVertical, FilePenLine, Pencil, Trash2, X } from 'lucide-react';
import { activeMemories, automaticLong, longRevision, manualLongLimit, noteLimit, playerProfileLimit, recentMemoryLimit, revision, shortLimit, type RoomContext } from '../room-context';
import { maxRoomTitle } from '../lib/rooms';
import { photoAccept, profilePhoto } from '../lib/profile-photo';
import type { SaveContext, useRoomMemory } from '../lib/use-room-memory';
import { currentAccountId } from '../lib/account';
import { listAccountImages, readPrivateImage, type AccountImage } from '../lib/account-images';

export type SettingsPanel = 'photo' | 'note' | 'title' | 'long' | 'short';
const actions = [
  { id: 'photo', label: '대화 프로필', Icon: Camera }, { id: 'note', label: '유저노트', Icon: FilePenLine },
  { id: 'title', label: '채팅방 제목 수정', Icon: Pencil }, { id: 'long', label: '장기기억', Icon: Brain },
  { id: 'short', label: '단기기억', Icon: BookOpen }, { id: 'account', label: '계정 · 대화 저장', Icon: CloudUpload },
] as const;

export function RoomSettingsMenu({ onPick, disabled }: { onPick: (id: SettingsPanel | 'account') => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => { if (e.target instanceof Node && !container.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  function close() { trigger.current?.focus(); setOpen(false); }
  return <div className="room-options room-settings" ref={container} onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }} onKeyDown={e => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } }}>
    <button ref={trigger} type="button" className="icon-button room-options-trigger" aria-label="채팅방 설정" aria-expanded={open} aria-controls="chat-settings-actions" onClick={() => setOpen(value => !value)}>
      <EllipsisVertical size={21} aria-hidden="true" />
    </button>
    <div className="room-actions chat-settings-actions" id="chat-settings-actions" hidden={!open}>
      <p>채팅방 설정</p>
      {actions.map(({ id, label, Icon }) => <button key={id} className={id === 'long' || id === 'account' ? 'settings-section-start' : undefined} type="button" disabled={id === 'account' && disabled} onClick={() => { close(); onPick(id); }}>
        <Icon size={16} aria-hidden="true" /> {label}
      </button>)}
    </div>
  </div>;
}

function CountedText({ label, value, onChange, limit, rows = 5 }: { label: string; value: string; onChange: (value: string) => void; limit: number; rows?: number }) {
  const id = useId();
  return <div className="studio-field"><label htmlFor={id}>{label}</label><textarea id={id} name="setting-text" autoComplete="off" rows={rows} maxLength={limit} aria-describedby={`${id}-count`} value={value} onChange={e => onChange(e.target.value)} /><span id={`${id}-count`} className="settings-count">{value.length.toLocaleString('ko-KR')} / {limit.toLocaleString('ko-KR')}자</span></div>;
}

type SettingsProps = { kind: SettingsPanel; context: RoomContext; title: string; save: SaveContext; rename: (title: string) => boolean; onClose: () => void; memory: ReturnType<typeof useRoomMemory> };

export function RoomSettingsDialog({ kind, context, title, save, rename, onClose, memory }: SettingsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [startingProfile] = useState(() => ({ photo: context.photo?.value ?? '', text: context.playerProfile?.value ?? '' }));
  const [photo, setPhoto] = useState(startingProfile.photo);
  const [imageBusy, setImageBusy] = useState(false);
  const [images, setImages] = useState<AccountImage[]>();
  const owner = currentAccountId();
  const [editing, setEditing] = useState('');
  const [removing, setRemoving] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [includedLong, setIncludedLong] = useState(() => context.manual ? undefined : context.long?.stamp);
  const [value, setValue] = useState(() => kind === 'photo' ? context.playerProfile?.value ?? '' : kind === 'note' ? context.note?.value ?? '' : kind === 'title' ? title : context.manual?.value ?? automaticLong(context));
  const close = () => dialog.current?.close();
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (kind !== 'photo' || !owner) return;
    let cancelled = false;
    void listAccountImages(owner).then(items => { if (!cancelled) setImages(items); }).catch(() => { if (!cancelled) setImages([]); });
    return () => { cancelled = true; };
  }, [kind, owner]);

  async function chooseSaved(name: string) {
    if (!name || !owner) return;
    setImageBusy(true); setError('');
    try { const image = await readPrivateImage(owner, name); setPhoto(await profilePhoto(new File([image], 'profile.webp', { type: image.type }))); }
    catch { setError('보관한 사진을 불러오지 못했어요. 다시 골라 주세요.'); }
    finally { setImageBusy(false); }
  }

  async function choose(file?: File) {
    if (!file) return;
    setImageBusy(true); setError('');
    try { setPhoto(await profilePhoto(file)); }
    catch (e) { setError(e instanceof Error && /[가-힣]/u.test(e.message) ? e.message : '사진을 열 수 없어요. 다른 파일을 골라 주세요.'); }
    finally { setImageBusy(false); }
  }
  function commit(change: Parameters<SaveContext>[0]) {
    const ok = save(change);
    if (!ok) setError('저장하지 못했어요. 브라우저 저장 공간을 확인한 뒤 다시 시도해 주세요.');
    else setError('');
    return ok;
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const text = value.trim();
    if (kind === 'title') {
      if (!text) { setError('채팅방 제목을 입력해 주세요.'); return; }
      if (!rename(text)) { setError('제목을 저장하지 못했어요. 다시 시도해 주세요.'); return; }
    } else if (kind === 'photo') {
      if (imageBusy || value.length > playerProfileLimit) return;
      if ((photo !== startingProfile.photo || text !== startingProfile.text) && !commit(prior => ({
        ...prior,
        photo: photo === startingProfile.photo ? prior.photo : revision(photo, prior.photo),
        playerProfile: text === startingProfile.text ? prior.playerProfile : revision(text, prior.playerProfile),
      }))) return;
    } else if (kind === 'note') {
      if (value.length > noteLimit || !commit(prior => ({ ...prior, note: revision(text, prior.note) }))) return;
    } else if (kind === 'long') {
      if (value.length > manualLongLimit || !commit(prior => {
        const manual = revision(text, prior.manual);
        const generated = longRevision(prior);
        return { ...prior, manual, long: generated ? revision({ ...generated.value, text: generated.stamp === includedLong ? '' : generated.value.text, base: manual.stamp }, generated) : undefined };
      })) return;
    }
    close();
  }
  function changeShort(id: string, text: string) {
    if (commit(prior => {
      const entry = prior.short?.[id];
      return entry ? { ...prior, short: { ...prior.short, [id]: revision({ ...entry.value, text }, entry) } } : prior;
    })) { setEditing(''); setRemoving(''); setNotice(text ? '요약을 수정했어요.' : '요약을 삭제했어요.'); }
  }

  const memories = kind === 'short' ? activeMemories(context, memory.sources) : [];
  const isMemory = kind === 'short' || kind === 'long';
  return <dialog ref={dialog} className="profile room-settings-dialog" aria-labelledby="chat-settings-title" onClose={onClose}>
    <section className="settings-inner">
      <header><h2 id="chat-settings-title">{actions.find(item => item.id === kind)?.label}</h2><button className="icon-button" type="button" aria-label="채팅방 설정 닫기" onClick={close}><X size={20} aria-hidden="true" /></button></header>
      {isMemory && <>
        {memory.working && <p className="studio-toast" role="status">기억을 정리하고 있어요… 남은 요약 {memory.remaining}개</p>}
        {memory.error && <div className="studio-toast studio-error"><p role="alert">{memory.error}</p><button className="studio-secondary" type="button" onClick={memory.retry}>요약 다시 시도</button></div>}
      </>}
      {kind === 'short' ? <>
        <p>완료된 대화 5턴마다 요약해요. 최근 {recentMemoryLimit}개는 답장에 참고하고, 이전 요약도 여기에 남아요.</p>
        {!memories.length && <p className="studio-empty">아직 단기기억이 없어요.</p>}
        <ol className="memory-list">{memories.map((entry, index) => <li className="memory-card" key={entry.last}>
          <div className="memory-meta"><strong>{entry.from}–{entry.to}턴</strong><span>{index < recentMemoryLimit ? '답장에 참고' : '이전 기억'}</span></div>
          {editing === entry.last ? <form className="studio-stack" onSubmit={e => { e.preventDefault(); if (value.trim()) changeShort(entry.last, value.trim()); }}>
            <CountedText label="단기기억 요약" value={value} onChange={setValue} limit={shortLimit} rows={3} />
            <div className="studio-actions"><button className="studio-secondary" type="button" onClick={() => setEditing('')}>취소</button><button className="studio-button" type="submit" disabled={!value.trim()}>요약 저장</button></div>
          </form> : <>
            <p className="memory-text">{entry.text}</p>
            {removing === entry.last ? <div className="studio-stack"><p>이 요약만 삭제해요. 원본 대화와 장기기억은 그대로 남아요.</p><div className="studio-actions"><button className="studio-secondary" type="button" onClick={() => setRemoving('')}>취소</button><button className="studio-remove" type="button" onClick={() => changeShort(entry.last, '')}>요약 삭제</button></div></div> : <div className="studio-actions">
              <button className="studio-secondary" type="button" onClick={() => { setNotice(''); setValue(entry.text); setEditing(entry.last); setRemoving(''); }}><Pencil size={15} aria-hidden="true" /> 수정</button>
              <button className="studio-remove" type="button" onClick={() => { setNotice(''); setRemoving(entry.last); setEditing(''); }}><Trash2 size={15} aria-hidden="true" /> 삭제</button>
            </div>}
          </>}
        </li>)}</ol>
      </> : <form className="studio-stack" onSubmit={submit}>
        {kind === 'photo' && <>
          <p>내 대화에 붙는 사진이에요. 줄인 사진을 이 계정에 저장하고, AI에는 보내지 않아요.</p>
          <div className="settings-photo">{photo ? <img src={photo} width="76" height="76" alt="내 대화 프로필 미리보기" /> : <span aria-hidden="true"><Camera size={24} /></span>}
            <div className="studio-stack"><label className="studio-field">사진 파일 선택<input name="profile-photo" type="file" accept={photoAccept} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void choose(file); }} disabled={imageBusy} /></label>{photo && <button type="button" className="studio-secondary" onClick={() => { setPhoto(''); setError(''); }} disabled={imageBusy}>사진 제거</button>}</div>
          </div>
          {Boolean(images?.length) && <label className="studio-field">내 이미지에서 선택<select name="saved-profile-photo" defaultValue="" disabled={imageBusy} onChange={e => { void chooseSaved(e.currentTarget.value); e.currentTarget.value = ''; }}>
            <option value="" disabled>보관한 사진 선택</option>{images?.map(image => <option key={image.name} value={image.name}>{image.label}</option>)}
          </select></label>}
          {imageBusy && <p role="status">사진을 준비하는 중이에요…</p>}
          <CountedText label="내 캐릭터 설정" value={value} onChange={setValue} limit={playerProfileLimit} rows={4} />
          <p>이름, 성격, 배경 등을 적으면 이 방의 다음 답장부터 AI가 참고해요.</p>
        </>}
        {kind === 'title' && <label className="studio-field">채팅방 제목<input name="room-title" autoComplete="off" value={value} maxLength={maxRoomTitle} required onChange={e => setValue(e.target.value)} /></label>}
        {kind === 'note' && <><p>캐릭터 설정이나 이야기에서 지켜야 할 내용을 적어 두면 다음 답장부터 참고해요.</p><CountedText label="유저노트 내용" value={value} onChange={setValue} limit={noteLimit} /></>}
        {kind === 'long' && <>
          <p>직접 저장한 내용은 그대로 두고, 이후에 쌓인 기억은 별도로 더해요.</p>
          <CountedText label="장기기억 내용" value={value} onChange={setValue} limit={manualLongLimit} rows={7} />
          {automaticLong(context) && context.long?.stamp !== includedLong && <div className="memory-card">
            <strong>이후 자동 요약</strong><p className="memory-text">{automaticLong(context)}</p>
            <button type="button" className="studio-secondary" onClick={() => {
              const merged = [value.trim(), automaticLong(context)].filter(Boolean).join('\n\n');
              if (merged.length > manualLongLimit) { setError('편집란에 공간이 부족해요. 일부 내용을 줄인 뒤 다시 시도해 주세요.'); return; }
              setValue(merged); setIncludedLong(context.long?.stamp); setError('');
            }}>편집란에 추가</button>
          </div>}
          {![context.manual?.value, automaticLong(context)].some(Boolean) && <p className="studio-empty">아직 장기기억이 없어요. 직접 적거나 자동 요약을 기다릴 수 있어요.</p>}
        </>}
        <div className="studio-actions"><button className="studio-secondary" type="button" onClick={close}>취소</button><button className="studio-button" type="submit" disabled={imageBusy}>저장</button></div>
      </form>}
      {error && <p className="studio-toast studio-error" role="alert">{error}</p>}
      {notice && <p className="studio-toast" role="status">{notice}</p>}
    </section>
  </dialog>;
}
