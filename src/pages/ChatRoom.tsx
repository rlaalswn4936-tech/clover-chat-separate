import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { BookOpen, ChevronDown, ChevronLeft, CloudRain, Clover, GalleryHorizontal, MessageCircle, Send, Sparkles } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { defaultCharacterId, defaultReplyModel, emptyOpening, isReplyModel, maxMessage, maxTurns, replyModels, type ReplyModel, type StoryOpening, type StoryReply, type StoryTurn } from '../story';
import { Avatar, Profile } from './chat-ui';
import { addBranch, editRoom, firstRoom, folderAddress, loadRooms, renameRoom, roomAddress, roomCharacter, roomTitle, type Room, type Thread } from '../lib/rooms';
import { branchTranscript, editMessage, effectiveOpening, effectiveTurns, openingId, pendingContinuation, type ChatMessage } from '../lib/transcript';
import { useCharacter } from '../lib/character';
import { storyRead } from '../lib/story-read';
import { preloadChatsPage } from '../lib/story-pages';
import { RoomSettingsDialog, RoomSettingsMenu, type SettingsPanel } from './RoomSettings';
import { emptyContext, replyContext, revision } from '../room-context';
import { useRoomMemory, type SaveContext } from '../lib/use-room-memory';
import { MessageDialog, MessageLine, type MessageAction } from './ChatMessage';
import { accountHeaders, currentAccountId } from '../lib/account';
import { RoomSyncNotice } from './AccountGate';
import { SceneStage } from './SceneStage';
import '../story.css';

type Connection = 'checking' | 'configured' | 'connected' | 'unconfigured' | 'unavailable' | 'unconfirmed';
const labels: Record<Connection, string> = {
  checking: '확인 중', configured: '메시지를 보내 연결 확인', connected: '답장 연결됨',
  unconfigured: '보안 설정 확인 필요', unavailable: '이 모델에 연결할 수 없음', unconfirmed: '연결을 확인하지 못했어요',
};

type ChooseMessage = (message: ChatMessage, action: MessageAction) => void;
const Transcript = memo(function Transcript({ turns, profile, opening, avatar, photo, choose, name, sceneLabel }: { turns: StoryTurn[]; profile: () => void; opening: StoryOpening; avatar?: string; photo?: string; choose?: ChooseMessage; name: string; sceneLabel: string }) {
  const characterPhoto = <button type="button" className="avatar-button" aria-label={`${name} 메시지 사진으로 프로필 열기`} onClick={profile}><Avatar key={avatar} src={avatar} name={name} /></button>;
  const playerPhoto = photo && <img className="player-photo" src={photo} width="32" height="32" alt="내 대화 프로필" loading="lazy" />;
  const line = (message: ChatMessage) => <MessageLine name={name} message={message} avatar={message.side === 'player' ? playerPhoto : characterPhoto} pick={choose && (action => choose(message, action))} />;
  return <>
    <div className="scene-heading"><CloudRain size={16} aria-hidden="true" /><span>{sceneLabel}</span></div>
    {line({ id: openingId, side: 'character', value: opening })}
    {turns.map(turn => <div className="turn" key={turn.id}>
      {line({ id: turn.id, side: 'player', value: turn.message })}
      {line({ id: turn.id, side: 'character', value: turn.reply })}
    </div>)}
  </>;
});

export default function ChatRoom() {
  const { roomId = firstRoom } = useParams();
  const room = loadRooms().rooms.find(item => item.id === roomId);
  if (!room) return <main className="story-shell inbox">
    <section className="inbox-content"><h1>채팅방을 찾을 수 없어요</h1><p>이 계정의 서재에 없는 방이에요. 기존 탭의 방이라면 내 계정에서 먼저 가져와 주세요.</p><Link className="studio-button" to="/chats">채팅 목록으로</Link><Link className="studio-secondary" to="/account">내 계정</Link></section>
  </main>;
  return <RoomConversation key={room.id} initial={room} />;
}

const ChatDirectory = memo(function ChatDirectory({ id, characterId, name, title }: { id: string; characterId: string; name: string; title: string }) {
  return <aside className="chat-directory" aria-label="현재 캐릭터 채팅 목록">
    <Link to="/chats" className="wordmark" translate="no"><Clover size={20} aria-hidden="true" /> Clover Chat</Link>
    <nav className="chat-directory-rooms" aria-label={`${name}의 채팅방`}>
      <h2>채팅 목록</h2>
      <ul>{loadRooms().rooms.filter(item => roomCharacter(item) === characterId).map(item => <li key={item.id}>
        <Link to={roomAddress(item.id)} aria-current={item.id === id ? 'page' : undefined}>
          <MessageCircle size={16} aria-hidden="true" /><span>{item.id === id ? title : roomTitle(item, name)}</span>
        </Link>
      </li>)}</ul>
    </nav>
    <Link className="chat-directory-back" to={folderAddress(characterId)}>채팅방 관리</Link>
  </aside>;
});

function RoomConversation({ initial }: { initial: Room }) {
  const navigate = useNavigate();
  const touchComposer = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
    || window.matchMedia('(pointer: coarse)').matches;
  const owner = currentAccountId();
  const [thread, setRoom] = useState(initial);
  const setThread = useCallback((change: (prior: Thread) => Thread, requireStorage = false) => {
    if (!owner || currentAccountId() !== owner) return false;
    const updated = editRoom(initial.id, change, requireStorage);
    if (updated) setRoom(updated);
    return Boolean(updated);
  }, [initial.id, owner]);
  const saveContext: SaveContext = useCallback(change => {
    if (!owner || currentAccountId() !== owner) return false;
    const updated = editRoom(initial.id, prior => {
      const existing = prior.context ?? emptyContext, context = change(existing);
      return existing === context ? prior : { ...prior, context };
    }, true);
    if (updated) setRoom(updated);
    return Boolean(updated);
  }, [initial.id, owner]);
  function rename(title: string) {
    const updated = renameRoom(initial.id, title)?.rooms.find(room => room.id === initial.id);
    if (updated) setRoom(updated);
    return Boolean(updated);
  }
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [connection, setConnection] = useState<Connection>('checking');
  const [connectionModel, setConnectionModel] = useState<ReplyModel>();
  const [profile, setProfile] = useState(false);
  const [panel, setPanel] = useState<SettingsPanel | null>(null);
  const [messageDialog, setMessageDialog] = useState<{ message: ChatMessage; action: 'edit' | 'delete' }>();
  const [messageNotice, setMessageNotice] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [sceneStep, setSceneStep] = useState<{ beat: string; page: number }>();
  const sceneMode = thread.view === 'scene';
  const sceneVisible = sceneMode && !showHistory;
  const characterId = roomCharacter(thread);
  const original = characterId === defaultCharacterId;
  const { character, ready, imagesReady, failed, retry } = useCharacter(characterId);
  const name = character?.name ?? '캐릭터';
  const avatar = imagesReady ? character?.avatar : undefined;
  const opening = thread.opening ?? (ready && character ? character.opening : emptyOpening);
  const context = thread.context ?? emptyContext;
  const { edits, photo: profilePhoto, note, playerProfile, replyModel } = context;
  const model = isReplyModel(replyModel?.value) ? replyModel.value : defaultReplyModel;
  const modelConnection = connectionModel && connectionModel !== model && connection !== 'unconfigured' ? 'configured' : connection;
  const visibleOpening = useMemo(() => effectiveOpening(opening, { edits }), [opening, edits]);
  const turns = useMemo(() => effectiveTurns(thread.turns, { edits }), [thread.turns, edits]);
  const continuation = pendingContinuation(turns, context);
  const photo = context.photo?.value;
  const memory = useRoomMemory(turns, context, continuation?.id, modelConnection === 'configured' || modelConnection === 'connected', saveContext);
  const chooseMessage: ChooseMessage = useCallback((message, action) => {
    setMessageNotice('');
    if (action !== 'branch') { setMessageDialog({ message, action }); return; }
    const source = branchTranscript(turns, visibleOpening, { photo: profilePhoto, note, playerProfile, replyModel }, message);
    const branch = source && addBranch({ ...source, characterId, view: thread.view });
    if (branch) void navigate(roomAddress(branch.id));
    else setMessageNotice('분기 채팅방을 저장하지 못했어요. 이 브라우저의 저장 공간을 확인해 주세요.');
  }, [turns, visibleOpening, profilePhoto, note, playerProfile, replyModel, characterId, navigate, thread.view]);

  function selectModel(value: string) {
    if (active.current || !isReplyModel(value) || value === model) return;
    if (!saveContext(prior => ({ ...prior, replyModel: revision(value, prior.replyModel) }))) {
      setMessageNotice('모델 선택을 저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    setError('');
    setMessageNotice('');
    setConnectionModel(undefined);
    setConnection(current => current === 'checking' || current === 'unconfigured' ? current : 'configured');
  }
  function commitMessage(message: ChatMessage, remove: boolean) {
    const saved = saveContext(prior => editMessage(prior, message, remove));
    if (saved) setMessageNotice(remove ? '메시지를 삭제했어요.' : '메시지를 수정했어요.');
    return saved;
  }
  const openProfile = useCallback(() => setProfile(true), []);
  const room = useRef<HTMLElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    if (ready && character && !thread.opening) setThread(prior => prior.opening ? prior : { ...prior, opening: character.opening });
  }, [ready, thread.opening, character, setThread]);
  useEffect(() => {
    let mounted = true;
    void storyRead<{ configured: boolean }>('status').then(status => {
      if (mounted) setConnection(current => current === 'checking' ? (status.configured ? 'configured' : 'unconfigured') : current);
    }).catch(() => { if (mounted) setConnection(current => current === 'checking' ? 'unconfirmed' : current); });
    return () => { mounted = false; active.current?.abort(); };
  }, []);
  useEffect(() => {
    const view = window.visualViewport;
    const el = room.current;
    if (!view || !el) return;
    const fit = () => {
      if (view.scale > 1.01) { el.style.removeProperty('--visible-height'); el.style.removeProperty('--visible-top'); return; }
      const list = timeline.current;
      const atBottom = list && (list.scrollHeight - list.clientHeight - list.scrollTop < 60 || document.activeElement === field.current);
      el.style.setProperty('--visible-height', `${Math.floor(view.height)}px`);
      el.style.setProperty('--visible-top', `${Math.round(view.offsetTop)}px`);
      if (atBottom && list) list.scrollTop = list.scrollHeight;
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, []);
  useEffect(() => {
    const list = timeline.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [pending, thread.turns.length, sceneVisible]);

  function changeView(view: Thread['view']) {
    if (view === thread.view || (!thread.view && view === 'messenger')) return;
    if (setThread(prior => ({ ...prior, view }), true)) { setShowHistory(false); setMessageNotice(''); }
    else setMessageNotice('보기 방식을 저장하지 못했어요. 다시 시도해 주세요.');
  }

  function composerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Some browsers report 229 on the Enter that commits an IME composition.
    if (touchComposer || event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.altKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const input = event.currentTarget;
    if (!event.ctrlKey) {
      if (!event.repeat) input.form?.requestSubmit();
      return;
    }
    const { value, selectionStart: start, selectionEnd: end } = input;
    if (value.length - (end - start) >= maxMessage) return;
    const draft = `${value.slice(0, start)}\n${value.slice(end)}`;
    setThread(prior => ({ ...prior, draft }));
    window.requestAnimationFrame(() => {
      if (document.activeElement === input && input.value === draft) input.setSelectionRange(start + 1, start + 1);
    });
  }

  async function send(resume?: StoryTurn) {
    const message = resume?.message ?? thread.draft.trim();
    if (!message || active.current || !ready || currentAccountId() !== owner) return;
    const request = new AbortController();
    active.current = request;
    setError('');
    setMessageNotice('');
    setPending(message);
    setConnectionModel(model);
    field.current?.focus({ preventScroll: true });
    try {
      const response = await fetch('/api/story/reply', { method: 'POST', headers: accountHeaders(true),
        body: JSON.stringify({ characterId, model, message, history: (resume ? turns.slice(0, -1) : turns).slice(-maxTurns), opening: visibleOpening, context: replyContext(context, memory.sources) }),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(52_000)]) });
      const data = await response.json() as { reply?: StoryReply; opening?: StoryOpening; error?: string; connection?: Connection };
      if (request.signal.aborted) return;
      if (response.ok && data.reply) {
        const reply = data.reply;
        const id = crypto.randomUUID();
        const stored = resume ? saveContext(prior => {
          const updated = editMessage(prior, { id: resume.id, side: 'character', value: reply });
          return { ...updated, continuation: revision('', prior.continuation) };
        }) : setThread(prior => ({ ...prior, opening: prior.opening ?? data.opening ?? opening, turns: [...prior.turns, { id, message, reply }], draft: prior.draft.trim() === message ? '' : prior.draft }));
        if (stored) setConnection('connected');
        else setError('답장을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
      } else {
        if (data.connection) setConnection(data.connection);
        setError(data.error ?? 'AI 답장을 받지 못했어요. 다시 보내 주세요.');
      }
    } catch (caught) {
      if (!request.signal.aborted) {
        setConnection('unconfirmed');
        setError(caught instanceof Error && caught.name === 'TimeoutError' ? '답장이 늦어지고 있어요. 잠시 뒤 다시 보내 주세요.' : 'AI 연결을 확인하지 못했어요. 잠시 뒤 다시 보내 주세요.');
      }
    } finally {
      if (!request.signal.aborted) { active.current = null; setPending(''); }
    }
  }

  return <main className="story-shell chat-room" ref={room}>
    <a href="#conversation" className="skip-chat">대화로 건너뛰기</a>
    <ChatDirectory id={thread.id} characterId={characterId} name={name} title={roomTitle(thread, name)} />
    <header className="messenger-bar chat-bar">
      <Link className="icon-button" to={folderAddress(characterId)} aria-label="채팅 목록으로" onPointerEnter={preloadChatsPage} onFocus={preloadChatsPage}><ChevronLeft aria-hidden="true" /></Link>
      <button type="button" className="avatar-button" aria-label={`${name} 프로필 열기`} onClick={openProfile}><Avatar key={avatar} src={avatar} name={name} /></button>
      <div className="chat-name"><h1>{thread.title || name}</h1><p>{thread.title ? name : thread.copied ? `복사본 ${thread.number}` : thread.branched ? `분기 ${thread.number}` : original && thread.number === 1 ? '우산 아래' : `대화 ${thread.number}`}</p></div>
      <div className="reply-model-picker">
        <Sparkles className="reply-model-icon" size={13} aria-hidden="true" />
        <select aria-label="대화 모델" name="reply-model" translate="no" value={model} disabled={Boolean(pending)} onChange={e => selectModel(e.target.value)}>
          {Object.entries(replyModels).map(([id, label], index, all) => <Fragment key={id}>{index > 0 && all[index - 1][0].split('-')[0] !== id.split('-')[0] && <option disabled>──────────</option>}<option value={id}>{label}</option></Fragment>)}
        </select>
        <ChevronDown className="reply-model-arrow" size={13} aria-hidden="true" />
      </div>
      <RoomSettingsMenu disabled={Boolean(pending)} onPick={id => id === 'account' ? void navigate('/account') : setPanel(id)} />
    </header>
    <div className="connection-stack"><div className="connection" role="status"><span className={`connection-dot ${modelConnection}`} aria-hidden="true" /><span>AI 캐릭터</span><span className="connection-divider" aria-hidden="true"></span><span>{labels[modelConnection]}</span></div><RoomSyncNotice />
      <div className="scene-toolbar"><div className="scene-modes" role="group" aria-label="채팅 보기 방식">
        <button type="button" aria-pressed={!sceneMode} onClick={() => changeView('messenger')}><MessageCircle size={15} aria-hidden="true" />메신저 모드</button>
        <button type="button" aria-pressed={sceneMode} onClick={() => changeView('scene')}><GalleryHorizontal size={15} aria-hidden="true" />장면 모드</button>
      </div>{sceneMode && <button type="button" className="scene-history" aria-controls="conversation" aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}><BookOpen size={15} aria-hidden="true" />{showHistory ? '장면으로 돌아가기' : '대화 기록'}</button>}</div>
    </div>
    {sceneVisible ? <SceneStage name={name} avatar={avatar} artwork={imagesReady ? character?.sceneArtwork : undefined} original={original} opening={visibleOpening} turns={turns} step={sceneStep} onStep={setSceneStep} pending={Boolean(pending)} loading={!ready && !failed} retry={failed ? retry : undefined} /> : <div className="timeline" ref={timeline} id="conversation" tabIndex={0} role="log" aria-label={showHistory ? '대화 기록' : '대화 내용'}>
      {failed && <p className="room-empty" role="status">캐릭터 정보를 불러오지 못했어요. <button type="button" className="studio-secondary" onClick={retry}>다시 불러오기</button></p>}
      {!ready && !failed && <p className="room-empty" role="status">캐릭터를 불러오는 중…</p>}
      <Transcript turns={turns} profile={openProfile} opening={visibleOpening} avatar={avatar} photo={photo} name={name} sceneLabel={original ? '비 오는 저녁 · 번화가' : '이야기의 시작'} choose={pending ? undefined : chooseMessage} />
      {pending && <div className="turn">{!continuation && <MessageLine message={{ id: 'pending', side: 'player', value: pending }} avatar={photo && <img className="player-photo" src={photo} width="32" height="32" alt="내 대화 프로필" />} />}<p className="typing" role="status"><span aria-hidden="true">•••</span> 답장을 기다리고 있어요…</p></div>}
    </div>}
    <footer className="chat-footer">
      {messageNotice && <p className="chat-help" role="status">{messageNotice}</p>}
      {error ? <p className="chat-help error" id="chat-help" role="alert">{error} 입력은 그대로 있어요.</p> : connection === 'unconfigured' ? <p className="chat-help" id="chat-help">앱 전용 AI 키를 보안 설정에서 연결한 뒤 메시지를 보내 주세요.</p> : null}
      {continuation && <div className="branch-continue"><p>이 메시지에서 새 답장을 받아 이어갈 수 있어요.</p><button type="button" className="studio-secondary" disabled={Boolean(pending) || !ready} onClick={() => void send(continuation)}>새 답장 받기</button></div>}
      <form className="composer" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label htmlFor="message" className="sr-only">메시지</label>
        <textarea id="message" name="message" ref={field} rows={1} maxLength={maxMessage} autoComplete="off" enterKeyHint={touchComposer ? 'enter' : 'send'} placeholder="메시지를 입력하세요…" value={thread.draft} className={pending && thread.draft.trim() === pending ? 'composer-sent' : undefined} aria-describedby={error || connection === 'unconfigured' ? 'chat-help composer-shortcuts' : 'composer-shortcuts'} onKeyDown={composerKeyDown} onChange={e => { const draft = e.target.value; setThread(prior => ({ ...prior, draft })); }} />
        <button className="send-button" type="submit" aria-label="메시지 보내기" disabled={Boolean(pending) || !thread.draft.trim() || !ready}><Send size={19} aria-hidden="true" /></button>
      </form>
      <p id="composer-shortcuts" className="composer-shortcuts">{touchComposer ? '키보드는 줄바꿈, 보내기 버튼은 전송' : <><kbd>Enter</kbd> 전송 <span aria-hidden="true">·</span> <kbd>Ctrl + Enter</kbd> 줄바꿈</>}</p>
    </footer>
    {profile && <Profile avatar={avatar} name={name} original={original} onClose={() => setProfile(false)} />}
    {messageDialog && <MessageDialog key={`${messageDialog.message.id}:${messageDialog.message.side}:${messageDialog.action}`} {...messageDialog} commit={commitMessage} onClose={() => setMessageDialog(undefined)} />}
    {panel && <RoomSettingsDialog key={panel} kind={panel} context={context} title={roomTitle(thread, name)} save={saveContext} rename={rename} onClose={() => setPanel(null)} memory={memory} />}
  </main>;
}
