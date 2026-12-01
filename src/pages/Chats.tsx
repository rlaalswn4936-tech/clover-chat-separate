import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Clover, Copy, EllipsisVertical, FolderOpen, Megaphone, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useCharacter, useCharacterCatalog } from '../lib/character';
import { useCreatorSession } from '../lib/creator-session';
import { preloadRoomPage } from '../lib/story-pages';
import { addRoom, folderAddress, maxRoomTitle, removeRoom, renameRoom, roomAddress, roomCharacter, roomTitle, type Room } from '../lib/rooms';
import { Avatar } from './chat-ui';
import { ShelfBanners } from './ShelfBanners';
import { bulletinAddress, type Post } from '../editorial';
import { useEditorialRead } from '../lib/editorial';
import { PostBody } from './PostBody';
import { defaultCharacterId, emptyOpening, isCharacterId, storyParts } from '../story';
import { emptyContext } from '../room-context';
import { effectiveOpening, effectiveTurns } from '../lib/transcript';
import { RoomSyncNotice } from './AccountGate';
import { currentAccountId } from '../lib/account';
import { legacyBatch } from '../lib/account-import';
import { useAccountRoomList } from '../lib/account-rooms';
import '../story.css';

function CharacterIntroduction({ id }: { id: string }) {
  const { data, error, retry } = useEditorialRead<{ post: Post | null }>(`character-post/${encodeURIComponent(id)}`);
  return <section className="bulletin-sheet shelf-introduction" aria-labelledby="shelf-intro-title">
    <p className="bulletin-kind">캐릭터 소개</p>
    {data?.post ? <>
      <h2 id="shelf-intro-title">{data.post.title}</h2>
      <div className="bulletin-body"><PostBody body={data.post.body} /></div>
    </> : <h2 id="shelf-intro-title" aria-live="polite">{error ? '소개글을 열지 못했어요' : data ? '아직 연결된 소개글이 없어요' : '소개글을 불러오는 중…'}</h2>}
    {error && <p role="status"><button type="button" className="studio-secondary" onClick={retry}>소개글 다시 불러오기</button></p>}
  </section>;
}

export default function Chats() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const folder = params.get('character');
  const validFolder = isCharacterId(folder);
  const creator = useCreatorSession();
  const owner = currentAccountId();
  const [legacyCount] = useState(() => owner ? legacyBatch(owner).length : 0);
  const catalog = useCharacterCatalog(!folder);
  const { rooms } = useAccountRoomList();
  const [action, setAction] = useState<{ kind: 'delete' | 'rename'; room: Room } | null>(null);
  const [menu, setMenu] = useState<{ id: string; above: boolean } | null>(null);
  const [titleError, setTitleError] = useState('');
  const [notice, setNotice] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const newChat = useRef<HTMLButtonElement>(null);
  const { character, ready, imagesReady, failed, retry } = useCharacter(validFolder ? folder : defaultCharacterId, !folder || validFolder);
  const name = character?.name ?? '캐릭터';
  const folderRooms = folder ? rooms.filter(room => roomCharacter(room) === folder) : [];
  useEffect(() => {
    if (action && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      if (action.kind === 'rename') titleField.current?.select();
    }
  }, [action]);
  useEffect(() => {
    if (!menu) return;
    function dismiss(e: PointerEvent) {
      if (e.target instanceof Node && !menuButton.current?.parentElement?.contains(e.target)) setMenu(null);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);

  function closeMenu() {
    menuButton.current?.focus();
    setMenu(null);
  }
  function openAction(kind: 'delete' | 'rename', room: Room) {
    closeMenu();
    setTitleError('');
    setAction({ kind, room });
  }

  function create() {
    if (!ready || !character || !validFolder) return;
    const room = addRoom(undefined, character.opening, folder);
    if (!room) { setNotice('새 채팅을 저장하지 못했어요. 이 브라우저의 저장 공간을 확인해 주세요.'); return; }
    void navigate(roomAddress(room.id));
  }
  function copy(source: Room) {
    const context = source.context ?? emptyContext;
    const duplicate = addRoom({ ...source, opening: effectiveOpening(source.opening ?? character?.opening ?? emptyOpening, context), turns: effectiveTurns(source.turns, context).filter(turn => turn.message || storyParts(turn.reply).length) });
    if (!duplicate) { setNotice('복사본을 저장하지 못했어요. 이 브라우저의 저장 공간을 확인해 주세요.'); return; }
    setNotice(`복사본을 만들었어요: ${roomTitle(duplicate, name)}`);
  }
  function deleteRoom() {
    if (action?.kind !== 'delete') return;
    const updated = removeRoom(action.room.id);
    setNotice(updated ? '채팅 목록에서 삭제했어요.' : '삭제를 저장하지 못했어요. 계정 연결을 확인해 주세요.');
    dialog.current?.close();
    if (updated) newChat.current?.focus();
  }
  function saveTitle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (action?.kind !== 'rename') return;
    const value = titleField.current?.value.trim() ?? '';
    if (!value) { setTitleError('채팅방 제목을 입력해 주세요.'); titleField.current?.focus(); return; }
    const updated = renameRoom(action.room.id, value);
    if (!updated) { setTitleError('제목을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.'); return; }
    setNotice('채팅방 제목을 바꿨어요.');
    dialog.current?.close();
  }
  return <main className="story-shell inbox shelf">
    <header className="messenger-bar"><Link className="icon-button" to={folder ? '/chats' : '/'} aria-label={folder ? '캐릭터 서재로' : '표지로 돌아가기'}><ChevronLeft aria-hidden="true" /></Link><span className="wordmark" translate="no"><Clover size={17} aria-hidden="true" /> Clover Chat</span>{creator && <Link className="creator-link-active inbox-creator" to="/studio"><Pencil size={14} aria-hidden="true" /> 제작자 모드 켜짐 · 편집</Link>}</header>
    <section className="inbox-content">
      <div className="inbox-title"><div><h1>{folder ? name : '채팅 서재'}</h1><p>{folder ? '이 캐릭터와 나눈 대화와 분기를 모아 봐요.' : '캐릭터를 골라 이야기를 시작하거나 이어가세요.'}</p></div><div className="inbox-icon">{folder ? <Avatar key={character?.avatar} src={imagesReady ? character?.avatar : undefined} name={name} /> : <FolderOpen size={25} aria-hidden="true" />}</div></div>
      <div className="account-shelf-actions">{validFolder && <button ref={newChat} type="button" className="studio-button" disabled={!ready} onPointerEnter={preloadRoomPage} onFocus={preloadRoomPage} onClick={create}><Plus size={17} aria-hidden="true" /> 새 채팅</button>}<Link className="studio-secondary" to="/account">내 계정 · 이미지</Link>{legacyCount > 0 && <Link className="studio-secondary" to="/account">기존 채팅방 {legacyCount}개 가져오기</Link>}</div>
      <RoomSyncNotice />
      <div className="shelf-features">
        {!folder && <ShelfBanners />}
        {validFolder && <CharacterIntroduction key={folder} id={folder} />}
        <Link className="bulletin-bar" to={bulletinAddress()}><Megaphone size={20} aria-hidden="true" /><span><strong>공지사항</strong><small>플레이 가이드와 업데이트 소식</small></span><ChevronRight size={18} aria-hidden="true" /></Link>
      </div>
      <div className="shelf-directory">
      {!folder ? <section aria-labelledby="folders-heading">
        <div className="thread-label"><h2 id="folders-heading">캐릭터 폴더</h2><span>{catalog.data?.length ?? ''}{catalog.data && '명'}</span></div>
        {!catalog.data && !catalog.failed && <p role="status">캐릭터를 불러오는 중…</p>}
        {catalog.failed && <p className="room-empty" role="status">캐릭터 목록을 불러오지 못했어요. <button type="button" className="studio-secondary" onClick={catalog.retry}>다시 불러오기</button></p>}
        <ul className="shelf-folders">{(catalog.data ?? (character && ready ? [character] : [])).map(item => <li key={item.id}>
          <Link className="shelf-folder" to={folderAddress(item.id)}><Avatar key={item.avatar} src={item.avatar} name={item.name} /><span><strong>{item.name}</strong><small>{rooms.filter(room => roomCharacter(room) === item.id).length}개 대화</small></span><ChevronRight size={17} aria-hidden="true" /></Link>
        </li>)}</ul>
      </section> : <>
      {(!validFolder || failed) && <p className="room-empty" role="status">캐릭터 정보를 불러오지 못했어요. {validFolder && <button type="button" className="studio-secondary" onClick={retry}>다시 불러오기</button>}</p>}
      {validFolder && !ready && !failed && <p role="status">캐릭터를 불러오는 중…</p>}
      <div className="thread-label"><h2>채팅 목록</h2><span>{folderRooms.length}개</span></div>
      <div role="status" className="room-notice">{notice}</div>
      {!folderRooms.length && ready && <p className="room-empty">아직 채팅방이 없어요. 새 채팅을 눌러 시작하거나, 새 방에서 복원 코드를 입력해 주세요.</p>}
      <ul className="room-list">{folderRooms.map(room => {
        const title = roomTitle(room, name);
        const context = room.context ?? emptyContext;
        const recent = [...effectiveTurns(room.turns, context)].reverse().find(turn => turn.message || storyParts(turn.reply).length);
        const lastReply = storyParts(recent?.reply ?? effectiveOpening(room.opening ?? character?.opening ?? emptyOpening, context));
        const excerpt = (lastReply.filter(part => part.kind === 'dialogue').at(-1) ?? lastReply.at(-1))?.text || recent?.message || '새 메시지를 보내 이야기를 이어가세요.';
        return <li className="room-card" key={room.id}>
          <Link to={roomAddress(room.id)} className="thread-link" onPointerEnter={preloadRoomPage} onFocus={preloadRoomPage}>
            <Avatar key={character?.avatar} src={imagesReady ? character?.avatar : undefined} name={name} />
            <div className="thread-copy"><strong>{title}</strong><p>{excerpt}</p></div>
            {!recent && <span className="new-badge">첫 만남</span>}
          </Link>
          <div className="room-options" onBlur={e => {
            if (menu?.id === room.id && !e.currentTarget.contains(e.relatedTarget)) setMenu(null);
          }} onKeyDown={e => {
            if (e.key === 'Escape' && menu?.id === room.id) { e.preventDefault(); closeMenu(); }
          }}>
            <button type="button" className="icon-button room-options-trigger" aria-label={`${title} 채팅방 관리`} aria-expanded={menu?.id === room.id} aria-controls={`room-actions-${room.id}`} onClick={e => {
              menuButton.current = e.currentTarget;
              const bounds = e.currentTarget.getBoundingClientRect();
              setMenu(menu?.id === room.id ? null : { id: room.id, above: window.innerHeight - bounds.bottom < 155 && bounds.top > 155 });
            }}><EllipsisVertical size={20} aria-hidden="true" /></button>
            <div className={`room-actions${menu?.id === room.id && menu.above ? ' room-actions-above' : ''}`} id={`room-actions-${room.id}`} hidden={menu?.id !== room.id}>
              <button type="button" disabled={!room.opening && !ready} onClick={() => { closeMenu(); copy(room); }}><Copy size={16} aria-hidden="true" /> 복사</button>
              <button type="button" onClick={() => openAction('rename', room)}><Pencil size={16} aria-hidden="true" /> 채팅방 제목 수정</button>
              <button type="button" className="room-remove" onClick={() => openAction('delete', room)}><Trash2 size={16} aria-hidden="true" /> 삭제</button>
            </div>
          </div>
        </li>;
      })}</ul></>}
      </div>
    </section>
    <footer className="inbox-footer"><MessageCircle size={15} aria-hidden="true" /> <span>대화</span></footer>
    <dialog ref={dialog} className="profile backup-dialog room-dialog" aria-labelledby="room-dialog-title" onClose={() => setAction(null)}>
      {action?.kind === 'delete' && <section className="backup-inner"><h2 id="room-dialog-title">채팅방을 삭제할까요?</h2><p><strong>{roomTitle(action.room, name)}</strong> 채팅방이 이 계정과 다른 기기의 서재에서 삭제돼요. 예전 복원 코드로 만든 백업은 바뀌지 않아요.</p><div className="studio-actions"><button type="button" className="studio-secondary" autoFocus onClick={() => dialog.current?.close()}>취소</button><button type="button" className="studio-button studio-danger" onClick={deleteRoom}>채팅방 삭제</button></div></section>}
      {action?.kind === 'rename' && <form className="backup-inner" onSubmit={saveTitle}>
        <h2 id="room-dialog-title">채팅방 제목 수정</h2>
        <label className="studio-field">채팅방 제목<input ref={titleField} name="room-title" defaultValue={roomTitle(action.room, name)} maxLength={maxRoomTitle} autoComplete="off" required aria-invalid={Boolean(titleError)} aria-describedby={titleError ? 'room-title-error' : undefined} onChange={() => setTitleError('')} /></label>
        {titleError && <p id="room-title-error" className="studio-preview-error" role="alert">{titleError}</p>}
        <div className="studio-actions"><button type="button" className="studio-secondary" onClick={() => dialog.current?.close()}>취소</button><button type="submit" className="studio-button">제목 저장</button></div>
      </form>}
    </dialog>
  </main>;
}
