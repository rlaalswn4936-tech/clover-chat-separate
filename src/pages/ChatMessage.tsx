import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Ellipsis, GitBranch, Pencil, Trash2, X } from 'lucide-react';
import { maxDialogue, maxMessage, maxNarration, maxStoryParts, storyParts, type StoryImage, type StoryPart } from '../story';
import { displayImage } from '../clover-images';
import { messageParts } from '../lib/message-parts';
import type { ChatMessage } from '../lib/transcript';

export type MessageAction = 'edit' | 'delete' | 'branch';
type Pick = (action: MessageAction) => void;

function MessageMenu({ pick }: { pick: Pick }) {
  const [open, setOpen] = useState<'above' | 'below' | false>(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => { if (e.target instanceof Node && !container.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  function close() { trigger.current?.focus(); setOpen(false); }
  return <div className="message-menu" ref={container} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }} onKeyDown={e => {
    if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }}>
    <button type="button" ref={trigger} className="message-menu-trigger" aria-label="메시지 옵션" aria-expanded={Boolean(open)} onClick={e => {
      if (open) { setOpen(false); return; }
      const button = e.currentTarget.getBoundingClientRect(), frame = e.currentTarget.closest('.timeline')?.getBoundingClientRect();
      const below = (frame?.bottom ?? window.innerHeight) - button.bottom, above = button.top - (frame?.top ?? 0);
      setOpen(below < 150 && above > below ? 'above' : 'below');
    }}><Ellipsis size={21} aria-hidden="true" /></button>
    {open && <div className={`room-actions message-actions${open === 'above' ? ' message-actions-above' : ''}`}>
      <button type="button" onClick={() => { close(); pick('edit'); }}><Pencil size={15} aria-hidden="true" /> 수정</button>
      <button type="button" onClick={() => { close(); pick('branch'); }}><GitBranch size={15} aria-hidden="true" /> 분기 생성</button>
      <button type="button" className="room-remove" onClick={() => { close(); pick('delete'); }}><Trash2 size={15} aria-hidden="true" /> 삭제</button>
    </div>}
  </div>;
}

function ImageMessage({ image }: { image: StoryImage }) {
  const [failed, setFailed] = useState(false);
  return <figure className="image-message" aria-label="캐릭터가 보낸 이미지">
    {failed ? <p>이미지를 불러오지 못했어요.</p> : <img src={displayImage(image.url)} alt={image.alt} width="230" height="172" referrerPolicy="no-referrer" onError={() => setFailed(true)} loading="lazy" />}
    <figcaption>{image.alt}</figcaption>
  </figure>;
}

export function MessageLine({ message, avatar, pick, name = '캐릭터' }: { message: ChatMessage; avatar?: ReactNode; pick?: Pick; name?: string }) {
  const player = message.side === 'player';
  const parts = player ? messageParts(message.value) : storyParts(message.value);
  if (!parts.length) return null;
  return <article aria-label={player ? '내 메시지' : `${name} 메시지`} className={`message-line ${player ? 'message-player' : 'message-character'}`}>
    {avatar}
    <div className="message-content">
      {!player && <span className="speaker">{name}</span>}
      {parts.map((part, index) => part.kind === 'scene'
        ? <p className="message-narration" key={index}>{part.text}</p>
        : <p className={`bubble${player ? ' outgoing' : ''}`} key={index}>{part.text}</p>)}
      {!player && message.value.image && <ImageMessage key={message.value.image.url} image={message.value.image} />}
      {pick && <MessageMenu pick={pick} />}
    </div>
  </article>;
}

export function MessageDialog({ message, action, onClose, commit }: { message: ChatMessage; action: 'edit' | 'delete'; onClose: () => void; commit: (message: ChatMessage, remove: boolean) => boolean }) {
  const fieldId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(message.side === 'player' ? message.value : '');
  const [parts, setParts] = useState<StoryPart[]>(() => message.side === 'character' ? storyParts(message.value) : []);
  const [error, setError] = useState('');
  const close = () => dialog.current?.close();
  useEffect(() => { dialog.current?.showModal(); }, []);
  function save() {
    const cleaned = parts.map(part => ({ ...part, text: part.text.trim() })).filter(part => part.text);
    const joined = (kind: StoryPart['kind']) => cleaned.filter(part => part.kind === kind).map(part => part.text).join('\n');
    const scene = joined('scene'), dialogue = joined('dialogue');
    if (action === 'edit' && (!(message.side === 'player' ? value.trim() : cleaned.length) || scene.length > maxNarration || dialogue.length > maxDialogue || scene.split('\n').length > 10)) {
      setError('내용을 입력하고, 지문은 10줄 이내로 줄여 주세요.'); return;
    }
    const next: ChatMessage = message.side === 'player' ? { ...message, value: value.trim() } : { ...message, value: { ...message.value, parts: cleaned, scene: '', dialogue: '' } };
    if (commit(next, action === 'delete')) close();
    else setError('변경을 저장하지 못했어요. 브라우저 저장 공간을 확인한 뒤 다시 시도해 주세요.');
  }
  return <dialog ref={dialog} className="profile room-settings-dialog" aria-labelledby="message-dialog-title" onClose={onClose}>
    <section className="settings-inner">
      <header><h2 id="message-dialog-title">{action === 'edit' ? '메시지 수정' : '메시지 삭제'}</h2><button type="button" className="icon-button" aria-label="메시지 창 닫기" onClick={close}><X size={20} aria-hidden="true" /></button></header>
      <form className="studio-stack" onSubmit={e => { e.preventDefault(); save(); }}>
        {action === 'delete' ? <p>이 메시지와 지문만 삭제해요. 상대의 메시지와 뒤이어 보낸 대화는 그대로 남아요.</p> : message.side === 'player' ? <>
          <div className="studio-field"><label htmlFor={fieldId}>내 메시지</label><textarea id={fieldId} name="message-edit" autoComplete="off" rows={5} maxLength={maxMessage} value={value} onChange={e => setValue(e.target.value)} /></div>
          <p>별표 한 쌍으로 감싼 내용은 지문으로 보여요. 예: *우산을 접었다.*</p>
        </> : <>
          {parts.map((part, index) => <div className="studio-field" key={index}><label htmlFor={`${fieldId}-${index}`}>{`${part.kind === 'scene' ? '지문' : '대사'} ${index + 1}`}</label><textarea id={`${fieldId}-${index}`} name={`part-${index + 1}`} autoComplete="off" rows={part.kind === 'scene' ? 4 : 2} maxLength={part.kind === 'scene' ? maxNarration : maxDialogue} value={part.text} onChange={e => { const text = e.target.value; setParts(items => items.map((item, i) => i === index ? { ...item, text } : item)); }} /></div>)}
          <div className="studio-actions">{(['dialogue', 'scene'] as const).map(kind => <button className="studio-secondary" type="button" key={kind} disabled={parts.length >= maxStoryParts} onClick={() => setParts(items => [...items, { kind, text: '' }])}>{kind === 'scene' ? '지문 추가' : '대사 추가'}</button>)}</div>
        </>}
        {error && <p className="studio-toast studio-error" role="alert">{error}</p>}
        <div className="studio-actions"><button className="studio-secondary" type="button" onClick={close}>취소</button><button className={action === 'delete' ? 'studio-remove' : 'studio-button'} type="submit">{action === 'delete' ? '메시지 삭제' : '저장'}</button></div>
      </form>
    </section>
  </dialog>;
}
