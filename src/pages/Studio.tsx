import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ExternalLink, ImagePlus, LayoutDashboard, LogOut, Menu, Plus, Save } from 'lucide-react';
import { Link } from 'react-router';
import { notifyCharacterSaved, useCharacterCatalog } from '../lib/character';
import { defaultCharacterId, defaultDisplay, emptyOpening, maxExtraCharacters, type CharacterConfig } from '../story';
import { CoverTextFields, HomeSplit, HomeLayoutPanel, HomePreview, HomeThemePanel, useHomeBuilder } from './HomeBuilder';
import { CharacterDetail, CharacterList, type CharMode, type CharTab } from './CharacterManager';
import { StudioSafety } from './StudioSafety';
import { StudioAccess, readRoot } from './StudioAccess';
import { EditorialManager, type SaveState } from './EditorialManager';
import { notifyEditorialSaved, useEditorialRead } from '../lib/editorial';
import { postCategories, type BannerCollection, type PostSummary } from '../editorial';
import { ArtworkField, StudioImageLibrary, StudioUploadedArtwork } from './StudioArtwork';
import { accountHeaders, signOutAccount, useAccount } from '../lib/account';
import { AccountImages } from './AccountImages';
import { closeAccountRooms, useRoomSync } from '../lib/account-rooms';
import { artworkAddress, folderPath, maxArtwork, type ArtworkLibrary as Library } from '../artwork';
import { ArtworkLibrary } from './ArtworkLibrary';

const studioEndpoint = '/api/studio';
const generic = '연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
const preview = import.meta.env.DEV;
const views = {
  dashboard: '대시보드', homeLayout: '홈 레이아웃', cover: '표지 및 프로필', theme: '테마 및 디자인', banners: '배너 관리', posts: '게시글 목록과 작성',
  character: '캐릭터 관리', images: '이미지와 사용처', settings: '기본 정보와 계정', safety: '변경 이력·백업·점검', access: '제작자 권한 관리',
} as const;
type View = keyof typeof views;
const menu: { title: string; items: View[] }[] = [
  { title: '개요', items: ['dashboard'] },
  { title: '홈페이지 꾸미기', items: ['homeLayout', 'cover', 'banners', 'theme'] },
  { title: '게시글 관리', items: ['posts'] },
  { title: '캐릭터 관리', items: ['character'] },
  { title: '이미지 보관함', items: ['images'] },
  { title: '사이트 설정', items: ['settings', 'safety', 'access'] },
];
const formViews: View[] = ['cover', 'character'];
const panelId = (view: View) => `studio-panel-${view}`;
const formatBytes = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
const formatDate = (value: string) => value.slice(0, 10);
class StudioError extends Error { constructor(message: string, readonly status: number) { super(message); } }


async function studio<T>(path: string, method = 'GET', payload?: unknown, signal?: AbortSignal): Promise<T> {
  const deadline = AbortSignal.timeout(15_000);
  const response = await fetch(`${studioEndpoint}/${path}`, {
    cache: 'no-store',
    method, signal: signal ? AbortSignal.any([signal, deadline]) : deadline, headers: accountHeaders(payload !== undefined),
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new StudioError(data?.error ?? generic, response.status);
  return data;
}

export default function Studio() {
  const account = useAccount();
  if (account.phase === 'loading') return <main className="story-shell studio"><div className="studio-content"><p role="status">제작자 연결을 확인하는 중이에요.</p></div></main>;
  const owner = account.phase === 'member' ? account.user.id : undefined;
  return <StudioEditor key={owner ?? 'guest'} owner={owner} />;
}

function StudioEditor({ owner }: { owner?: string }) {
  const [config, setConfig] = useState<CharacterConfig | null>(null);
  const [phase, setPhase] = useState<'loading' | 'guest' | 'setup' | 'ready'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [charMode, setCharMode] = useState<CharMode>('list');
  const [charTab, setCharTab] = useState<CharTab>('info');
  const [dirty, setDirty] = useState(false);
  const [editorialDirty, setEditorialDirty] = useState(false);
  const [editorialState, setEditorialState] = useState<SaveState>();
  const [lastSaved, setLastSaved] = useState<Date>();
  const [view, setView] = useState<View>('dashboard');
  const [root, setRoot] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newPostTick, setNewPostTick] = useState(0);
  const [uploaded, setUploaded] = useState<{ address: string; label: string }[]>([]);
  const [library, setLibrary] = useState<Library>({ folders: [], images: [] });
  const imageChoices = useMemo(() => {
    return [...library.images.map(item => ({ address: artworkAddress(item.id), label: item.label, folder: folderPath(library.folders, item.folderId) || undefined })), ...uploaded];
  }, [library, uploaded]);
  const sync = useRoomSync(owner);
  const catalog = useCharacterCatalog(phase === 'ready');
  const posts = useEditorialRead<PostSummary[]>('posts');
  const banners = useEditorialRead<BannerCollection>('collection');
  const hb = useHomeBuilder(phase === 'ready');
  const isNew = config?.id === '';
  const isDefault = config?.id === defaultCharacterId;
  const changed = dirty || editorialDirty || hb.dirty;

  const editorialDirtyChange = useCallback((value: boolean) => { setEditorialDirty(value); if (value) setEditorialState(undefined); }, []);
  const editorialStatus = useCallback((state: SaveState) => { setEditorialState(state); if (state === 'saved') setLastSaved(new Date()); }, []);

  function go(next: View | 'assets') {
    setMenuOpen(false);
    if (next === 'assets') { setCharTab('direction'); setCharMode('detail'); next = 'character'; }
    else if (next === 'character' && view !== 'character') setCharMode('list');
    if (next === 'cover' && !isDefault) {
      void chooseCharacter(defaultCharacterId).then(ok => { if (ok) setView('cover'); });
      return;
    }
    setView(next);
    window.scrollTo({ top: 0 });
  }
  function locateArtwork(next: 'cover' | 'character' | 'editorial' | 'assets') {
    if (next === 'character') { setCharTab('images'); setCharMode('detail'); go('character'); setCharMode('detail'); return; }
    go(next === 'editorial' ? 'banners' : next);
  }
  function openCharacter(id: string) { void chooseCharacter(id).then(ok => { if (ok) { setCharTab('info'); setCharMode('detail'); } }); }
  function startDraft(draft: CharacterConfig) {
    if (changed && !window.confirm('저장하지 않은 변경은 사라져요. 복제 초안을 열까요?')) return;
    setConfig(draft); setDirty(true); setError(''); setNotice('복제 초안을 만들었어요. 이름과 비어 있는 필수 항목을 확인하고 저장해 주세요.');
    setCharTab('info'); setCharMode('detail'); setView('character');
  }
  async function removeCharacter(id: string, name: string) {
    if (busy) return;
    if (!window.confirm(`'${name}' 캐릭터를 삭제할까요?\n채팅 서재에서 폴더가 사라지고 되돌릴 수 없어요. 이 캐릭터와 연결된 배너는 남지만 캐릭터 연결만 풀려요. 이미 나눈 대화 기록은 각자의 계정에 남아 있지만 이 캐릭터로는 더 이어갈 수 없어요. 이미지 원본은 지워지지 않아요.`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await studio<{ ok: true }>(`characters/${id}`, 'DELETE');
      if (config?.id === id) { setConfig(null); const first = await studio<CharacterConfig>('character'); apply(first); }
      notifyCharacterSaved(); notifyEditorialSaved(); banners.retry();
      setNotice(`${name} 캐릭터를 삭제했어요.`);
    } catch (caught) { handleError(caught); }
    finally { setBusy(false); }
  }
  async function loadConfig(id: string) {
    try { return await studio<CharacterConfig>(id === defaultCharacterId ? 'character' : `characters/${id}`); }
    catch (caught) { handleError(caught); return undefined; }
  }

  function apply(result: CharacterConfig) {
    setConfig(result);
    setPhase('ready'); void readRoot().then(setRoot);
    setDirty(false);
  }
  useEffect(() => {
    if (!owner) { setPhase('guest'); return; }
    const abort = new AbortController();
    void studio<CharacterConfig>('character', 'GET', undefined, abort.signal).then(apply).catch(caught => {
      if (abort.signal.aborted) return;
      setPhase(caught instanceof StudioError && caught.status === 503 ? 'setup' : 'guest');
      if (!(caught instanceof StudioError && caught.status === 401)) setError(caught instanceof StudioError ? caught.message : generic);
    });
    return () => abort.abort();
  }, [owner]);
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  function handleError(caught: unknown) {
    setError(caught instanceof StudioError ? caught.message : generic);
    if (caught instanceof StudioError && caught.status === 503) setPhase('setup');
    else if (caught instanceof StudioError && caught.status === 401) setPhase('guest');
  }

  function edit(next: CharacterConfig) { setConfig(next); setDirty(true); setNotice(''); setError(''); }

  function canLeave() { return !changed || window.confirm('저장하지 않은 변경은 사라져요. 이동할까요?'); }

  async function chooseCharacter(id: string, force = false): Promise<boolean> {
    if (busy) return false;
    if (id === config?.id && !force) return true;
    if (dirty && !force && !window.confirm('저장하지 않은 캐릭터 변경은 사라져요. 이동할까요?')) return false;
    setError(''); setNotice('');
    if (id === '') {
      apply({ id: '', name: '', avatar: '', opening: emptyOpening, prompt: '', assets: [], display: defaultDisplay });
      return true;
    }
    setBusy(true);
    try { apply(await studio<CharacterConfig>(id === defaultCharacterId ? 'character' : `characters/${id}`)); return true; }
    catch (caught) { handleError(caught); return false; }
    finally { setBusy(false); }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!config || busy) return;
    const invalid = e.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:invalid, textarea:invalid');
    if (invalid) {
      const next = formViews.find(item => invalid.closest(`#${panelId(item)}`));
      if (next) setView(next);
      const tab = invalid.closest<HTMLElement>('[data-tab]')?.dataset.tab as CharTab | undefined;
      if (tab) { setCharMode('detail'); setCharTab(tab); }
      window.requestAnimationFrame(() => { invalid.focus(); invalid.reportValidity(); });
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await studio<CharacterConfig>(isDefault ? 'character' : isNew ? 'characters' : `characters/${config.id}`, isNew ? 'POST' : 'PUT', config);
      apply(saved);
      setLastSaved(new Date());
      notifyCharacterSaved();
      setNotice(isNew ? `${saved.name} 캐릭터를 추가했어요. 채팅 서재에 전용 폴더가 생겼어요.` : preview
        ? '미리보기에만 저장했어요. 공개 앱에서 바꾸려면 공개 링크의 제작자 모드에서 저장해 주세요.'
        : '공개 앱에 저장했어요. 방문자가 화면을 열거나 돌아오면 새 이미지를 볼 수 있어요. 시작 장면 변경은 새 대화부터 적용돼요.');
    } catch (caught) { handleError(caught); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (sync.pending) { setError('대화 변경을 내 계정에서 먼저 저장해 주세요.'); return; }
    if (changed && !window.confirm('저장하지 않은 변경은 사라져요. 로그아웃할까요?')) return;
    setBusy(true); setError('');
    try {
      await signOutAccount(); closeAccountRooms();
      setConfig(null); setDirty(false); setEditorialDirty(false); setNotice('로그아웃했어요.'); setPhase('guest');
    } catch (caught) { handleError(caught); }
    finally { setBusy(false); }
  }

  function editDisplay(key: keyof typeof defaultDisplay, value: string) {
    if (config) edit({ ...config, display: { ...(config.display ?? defaultDisplay), [key]: value } });
  }
  const display = config?.display ?? defaultDisplay;
  const saving = busy || hb.saving || editorialState === 'saving';
  const failed = editorialState === 'error' || Boolean(hb.error) || (phase === 'ready' && Boolean(error));
  const status = saving ? { text: '저장 중…', tone: 'saving' } : failed ? { text: '저장 실패', tone: 'error' } : changed ? { text: '저장 안 된 변경', tone: 'dirty' } : hb.state === 'waiting' ? { text: '임시저장됨 · 공개 반영 대기', tone: 'dirty' } : { text: '변경사항 모두 저장됨', tone: 'saved' };
  const characterCount = catalog.data ? new Set([defaultCharacterId, ...catalog.data.map(item => item.id)]).size : undefined;
  const storage = library.images.reduce((sum, item) => sum + (item.size ?? 0), 0);
  const recent = [
    ...(posts.data ?? []).map(item => ({ key: `post-${item.id}`, name: item.title, type: postCategories[item.category], date: item.updatedAt, to: 'posts' as View })),
    ...library.images.filter(item => item.createdAt).map(item => ({ key: `image-${item.id}`, name: item.label, type: '이미지', date: item.createdAt as string, to: 'images' as View })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const count = (value?: number) => value === undefined ? '불러오는 중…' : `${value}개`;
  const hidden = (item: View) => ({ id: panelId(item), hidden: view !== item });

  return <main className="story-shell studio">
    <header className="studio-topbar">
      <button type="button" className="icon-button studio-menu-toggle" aria-expanded={menuOpen} aria-controls="studio-nav" aria-label="메뉴 열기" onClick={() => setMenuOpen(open => !open)}><Menu aria-hidden="true" /></button>
      <span className="wordmark studio-wordmark" translate="no">Clover Chat</span>
      <h1 className="studio-page-title">{phase === 'ready' ? views[view] : '제작자 모드'}</h1>
      {phase === 'ready' && <span className={`studio-status studio-status-${status.tone}`} role="status">{status.text}</span>}
      <Link className="studio-top-link" to="/" target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true" /><span>공개 홈페이지</span></Link>
      <Link className="studio-top-link" to="/" onClick={e => { if (!canLeave()) e.preventDefault(); }}><span>제작자 모드 나가기</span></Link>
    </header>
    <div className="studio-content">
      {phase === 'loading' && <p className="studio-toast" role="status">제작자 연결을 확인하는 중…</p>}
      {phase !== 'ready' && error && <p className="studio-toast studio-error" role="alert">{error}</p>}
      {phase !== 'ready' && notice && <p className="studio-toast" role="status">{notice}</p>}
      {(phase === 'guest' || phase === 'setup') && <section className="studio-panel studio-stack"><h2>제작자 계정</h2><p>{owner ? '현재 계정에는 제작자 권한이 없어요. 지정된 계정으로 로그인해 주세요.' : '지정된 제작자 계정으로 로그인해 주세요.'}</p><Link className="studio-button" to="/account">{owner ? '내 계정 열기' : '계정으로 로그인'}</Link></section>}
      {phase === 'ready' && config && <StudioUploadedArtwork value={imageChoices}>
        <div className="studio-workspace">
        <nav id="studio-nav" className="studio-directory" aria-label="제작자 관리 메뉴" data-open={menuOpen}>
          {menu.map(group => <div key={group.title} className="studio-menu-group"><p className="studio-menu-title">{group.title}</p>
            {group.items.filter(item => item !== 'access' || root).map(item => <button key={item} type="button" aria-current={view === item ? 'page' : undefined} onClick={() => go(item)}>{views[item]}</button>)}
          </div>)}
        </nav>
        <div className="studio-workspace-main">
        <p className="studio-toast">{preview
          ? '여기서 바꾼 설정은 미리보기에만 반영돼요. 홈 설정과 게시글은 임시저장 후 ‘공개 반영’을 눌러야 바뀌어요. 공개 앱은 공개 링크에서 제작자 모드에 들어가 바꿔 주세요.'
          : '홈 설정과 게시글은 자동으로 임시저장되고 ‘공개 반영’을 눌러야 바뀌어요. 캐릭터·배너 저장은 공개 앱에 바로 반영돼요(변경 이력에서 되돌릴 수 있어요).'}</p>
        <div {...hidden('dashboard')} className="studio-stack">
          <section className="studio-panel studio-stack" aria-labelledby="dash-stats"><h2 id="dash-stats"><LayoutDashboard size={19} aria-hidden="true" /> 사이트 현황</h2>
            <dl className="studio-stats">
              <div><dt>등록된 게시글</dt><dd>{count(posts.data?.length)}</dd></div>
              <div><dt>등록된 캐릭터</dt><dd>{count(characterCount)}</dd></div>
              <div><dt>등록된 이미지</dt><dd>{library.images.length}장 / {maxArtwork}장</dd></div>
              <div><dt>사용 중인 배너</dt><dd>{count(banners.data?.items.length)}</dd></div>
              <div><dt>이미지 저장 공간</dt><dd>{formatBytes(storage)}</dd></div>
            </dl>
          </section>
          <section className="studio-panel studio-stack" aria-labelledby="dash-quick"><h2 id="dash-quick">빠른 작업</h2>
            <div className="studio-actions">
              <button type="button" className="studio-secondary" onClick={() => { go('posts'); setNewPostTick(tick => tick + 1); }}><Plus size={16} aria-hidden="true" />새 게시글 작성</button>
              <button type="button" className="studio-secondary" disabled={(catalog.data?.length ?? 0) > maxExtraCharacters} onClick={() => { void chooseCharacter('').then(ok => { if (ok) { setCharTab('info'); setCharMode('detail'); setView('character'); } }); }}><Plus size={16} aria-hidden="true" />캐릭터 추가</button>
              <button type="button" className="studio-secondary" onClick={() => go('images')}><ImagePlus size={16} aria-hidden="true" />이미지 업로드</button>
              <button type="button" className="studio-secondary" onClick={() => go('cover')}>홈페이지 꾸미기</button>
            </div>
          </section>
          <section className="studio-panel studio-stack" aria-labelledby="dash-recent"><h2 id="dash-recent">최근 수정 항목</h2>
            {recent.length ? <ul className="studio-recent">{recent.map(item => <li key={item.key}><strong>{item.name}</strong><span className="studio-badge">{item.type}</span><small>{formatDate(item.date)}</small><button type="button" className="studio-secondary" onClick={() => go(item.to)}>열기</button></li>)}</ul> : <p className="studio-empty">아직 수정한 항목이 없어요.</p>}
            <p className="studio-count">게시글과 이미지의 날짜만 기록돼요. 캐릭터와 배너는 수정 날짜를 남기지 않아요.</p>
          </section>
          <section className="studio-panel studio-stack" aria-labelledby="dash-state"><h2 id="dash-state">사이트 상태</h2>
            <dl className="studio-stats">
              <div><dt>저장 대상</dt><dd>{preview ? '미리보기' : '공개 앱'}</dd></div>
              <div><dt>마지막 저장</dt><dd>{lastSaved ? lastSaved.toLocaleTimeString('ko-KR') : '이번 접속에서는 없음'}</dd></div>
              <div><dt>미저장 변경사항</dt><dd>{changed ? '있음' : '없음'}</dd></div>
              <div><dt>저장 오류</dt><dd>{failed ? '있음' : '없음'}</dd></div>
            </dl>
          </section>
        </div>
        <EditorialManager section={view} posts={posts} banners={banners} newPostTick={newPostTick} onDirty={editorialDirtyChange} onStatus={editorialStatus} />
        <div {...hidden('images')}><div className="studio-stack">
          <ArtworkLibrary onLibrary={setLibrary} onLocate={locateArtwork} active={view === 'images'} />
          <StudioImageLibrary showCover={isDefault} onEdit={locateArtwork} />
          {owner && <AccountImages owner={owner} onPublicChange={setUploaded} onLocateArtwork={locateArtwork} />}
        </div></div>
        <div {...hidden('access')}>{view === 'access' && root && <StudioAccess />}</div>
        <div {...hidden('safety')}>{view === 'safety' && <StudioSafety active onRestored={() => { hb.reload(); posts.retry(); banners.retry(); catalog.retry?.(); }} />}</div>
        <div {...hidden('settings')}><section className="studio-panel studio-stack" aria-labelledby="settings-title">
          <h2 id="settings-title">기본 정보와 계정</h2>
          <p>저장 대상: <strong>{preview ? '미리보기' : '공개 앱'}</strong>. 앱의 공개 범위와 주소는 화면 위쪽의 앱 탭에서, 비밀번호 같은 값은 설정 → 환경 변수에서 바꿔요.</p>
          <div className="studio-actions">
            <Link className="studio-secondary" to="/account" onClick={e => { if (!canLeave()) e.preventDefault(); }}>내 계정 열기</Link>
            <Link className="studio-secondary" to="/chats" onClick={e => { if (!canLeave()) e.preventDefault(); }}>채팅 서재 열기</Link>
            <button type="button" className="studio-secondary" disabled={busy} onClick={() => void logout()}><LogOut size={16} aria-hidden="true" /> 로그아웃</button>
          </div>
        </section></div>
        <div {...hidden('homeLayout')}>{view === 'homeLayout' && <HomeSplit preview={<HomePreview layout={hb.layout} coverImage={isDefault ? display.coverImage : ''} coverAlt={isDefault ? display.coverAlt : ''} />}><HomeLayoutPanel hb={hb} /></HomeSplit>}</div>
        <div {...hidden('theme')}>{view === 'theme' && <HomeSplit preview={<HomePreview layout={hb.layout} coverImage={isDefault ? display.coverImage : ''} coverAlt={isDefault ? display.coverAlt : ''} />}><HomeThemePanel hb={hb} /></HomeSplit>}</div>
        <form className="studio-stack" hidden={!formViews.includes(view)} noValidate onSubmit={save}>
        <div {...hidden('cover')}>{view === 'cover' && <HomeSplit preview={<HomePreview layout={hb.layout} coverImage={isDefault ? display.coverImage : ''} coverAlt={isDefault ? display.coverAlt : ''} />}><>{isDefault ? <fieldset className="studio-panel studio-stack" disabled={busy} aria-labelledby="studio-display-title">
          <h2 id="studio-display-title"><ImagePlus size={19} aria-hidden="true" /> 표지 이미지</h2>
          <p>앱 내 이미지를 고르거나 공개 HTTPS 주소로 표지 그림을 바꿀 수 있어요.</p>
          <fieldset className="studio-asset">
            <legend>표지</legend>
            <ArtworkField name="coverImage" label="표지 이미지" value={display.coverImage} onChange={value => editDisplay('coverImage', value)} />
            <label className="studio-field">표지 이미지 설명<input name="coverAlt" maxLength={160} autoComplete="off" required value={display.coverAlt} onChange={e => editDisplay('coverAlt', e.target.value)} /></label>
          </fieldset>
        </fieldset> : <p className="studio-toast" role="status">표지 설정을 불러오는 중…</p>}
          <CoverTextFields hb={hb} /></></HomeSplit>}</div>
        <div {...hidden('character')}>
          {charMode === 'list' ? <CharacterList catalog={catalog} currentId={config.id} busy={busy} loadConfig={loadConfig} onOpen={openCharacter} canAdd={(catalog.data?.length ?? 0) <= maxExtraCharacters}
            onCreate={() => { void chooseCharacter('').then(ok => { if (ok) { setCharTab('info'); setCharMode('detail'); } }); }} onDuplicate={startDraft} onDelete={removeCharacter} />
            : <CharacterDetail config={config} edit={edit} busy={busy} status={status} isNew={isNew} tab={charTab} onTab={setCharTab} onGoCover={() => go('cover')}
              onBack={() => { if (!dirty || window.confirm('저장하지 않은 캐릭터 변경은 사라져요. 목록으로 돌아갈까요?')) { if (isNew || dirty) void chooseCharacter(defaultCharacterId, true); setCharMode('list'); } }} onDuplicate={startDraft} />}
        </div>
        {(view === 'cover' || (view === 'character' && charMode === 'detail')) && <div className="studio-save">
          {error && <p className="studio-toast studio-error" role="alert">{error}</p>}{notice && <p className="studio-toast" role="status">{notice}</p>}
          <button type="submit" className="studio-button" disabled={busy || !dirty}><Save size={17} aria-hidden="true" />{busy ? '저장 중…' : isNew ? '캐릭터 추가' : dirty ? '변경 저장 (저장 안 됨)' : '변경 저장'}</button>
        </div>}
      </form></div></div></StudioUploadedArtwork>}
    </div>
  </main>;
}
