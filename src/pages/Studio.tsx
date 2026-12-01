import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronLeft, ImagePlus, KeyRound, LogOut, Plus, Save, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { notifyCharacterSaved, useCharacterCatalog } from '../lib/character';
import { defaultAvatar, defaultCharacterId, defaultDisplay, emptyOpening, imageAddress, maxAssets, maxCharacterName, maxExtraCharacters, type CharacterConfig, type StoryAsset } from '../story';
import { EditorialManager } from './EditorialManager';
import { ArtworkField, BundledImageSelect, PreviewImage, StudioImageLibrary, StudioUploadedArtwork } from './StudioArtwork';
import { accountHeaders, signOutAccount, useAccount } from '../lib/account';
import { AccountImages } from './AccountImages';
import { closeAccountRooms, useRoomSync } from '../lib/account-rooms';
import { artworkAddress, type ArtworkLibrary as Library } from '../artwork';
import { ArtworkLibrary } from './ArtworkLibrary';
import { SceneArtworkEditor } from './StudioSceneArtwork';

const studioEndpoint = '/api/studio';
const generic = '연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
const preview = import.meta.env.DEV;
const editorTabs = { images: '이미지 관리', editorial: '배너와 포스트', cover: '표지 이미지', character: '캐릭터와 첫 장면', assets: '이미지 에셋' } as const;
type EditorTab = keyof typeof editorTabs;
const tabId = (tab: EditorTab) => `studio-tab-${tab}`;
const panelId = (tab: EditorTab) => `studio-panel-${tab}`;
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

function AssetEditor({ asset, index, onChange, onRemove }: { asset: StoryAsset; index: number; onChange: (asset: StoryAsset) => void; onRemove: () => void }) {
  const [preview, setPreview] = useState('');
  const address = imageAddress(asset.url.trim());
  return <fieldset className="studio-asset">
    <legend>이미지 {index + 1}</legend>
    <label className="studio-field">이미지 용도<select name={`asset-${index}-use`} value={asset.use ?? 'message'} onChange={event => onChange({ ...asset, use: event.target.value === 'standing' ? 'standing' : undefined })}>
      <option value="message">대화에 보내는 그림</option><option value="standing">장면 모드 · 상황별 스탠딩</option>
    </select></label>
    <BundledImageSelect label="앱 내 이미지 선택" value={asset.url} onSelect={url => { onChange({ ...asset, url }); setPreview(url); }} />
    <label className="studio-field">이미지 주소<input name={`asset-${index}-url`} inputMode="url" maxLength={1000} required autoComplete="off" spellCheck={false} placeholder="https://…" value={asset.url} onChange={e => { setPreview(''); onChange({ ...asset, url: e.target.value }); }} /></label>
    <label className="studio-field">이미지 설명<input name={`asset-${index}-alt`} maxLength={160} required value={asset.alt} onChange={e => onChange({ ...asset, alt: e.target.value })} placeholder="예: 처마에서 본 빗줄기…" /></label>
    <label className="studio-field">등장할 장면<textarea name={`asset-${index}-trigger`} rows={2} maxLength={300} required value={asset.trigger} onChange={e => onChange({ ...asset, trigger: e.target.value })} placeholder="예: 주천명이 서점 입구를 안내할 때…" /></label>
    <div className="studio-actions"><button className="studio-secondary" type="button" disabled={!address} onClick={() => setPreview(address)}>이미지 미리보기</button><button className="studio-remove" type="button" onClick={onRemove}><Trash2 size={15} aria-hidden="true" />목록에서 빼기</button></div>
    {preview && <div className="studio-image-check"><PreviewImage key={preview} src={preview} alt={asset.alt} /></div>}
  </fieldset>;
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
  const [portrait, setPortrait] = useState(defaultAvatar);
  const [dirty, setDirty] = useState(false);
  const [editorialDirty, setEditorialDirty] = useState(false);
  const [tab, setTab] = useState<EditorTab>('character');
  const [uploaded, setUploaded] = useState<{ address: string; label: string }[]>([]);
  const [library, setLibrary] = useState<Library>({ folders: [], images: [] });
  const imageChoices = useMemo(() => {
    const folders = new Map(library.folders.map(item => [item.id, item.label]));
    return [...library.images.map(item => ({ address: artworkAddress(item.id), label: item.label, folder: item.folderId ? folders.get(item.folderId) : undefined })), ...uploaded];
  }, [library, uploaded]);
  const sync = useRoomSync(owner);
  const catalog = useCharacterCatalog(phase === 'ready');
  const isNew = config?.id === '';
  const isDefault = config?.id === defaultCharacterId;
  const tabs = (Object.keys(editorTabs) as EditorTab[]).filter(item => item !== 'cover' || isDefault);

  function focusTab(next: EditorTab) {
    setTab(next);
    document.getElementById(tabId(next))?.focus();
  }
  function locateArtwork(next: EditorTab) { focusTab(next === 'cover' && !isDefault ? 'character' : next); }
  function panel(next: EditorTab) {
    return { id: panelId(next), role: 'tabpanel', 'aria-labelledby': tabId(next), hidden: tab !== next, tabIndex: 0 };
  }

  function apply(result: CharacterConfig) {
    setConfig(result);
    setPortrait(result.avatar);
    setPhase('ready');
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
    if (!dirty && !editorialDirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, editorialDirty]);

  function handleError(caught: unknown) {
    setError(caught instanceof StudioError ? caught.message : generic);
    if (caught instanceof StudioError && caught.status === 503) setPhase('setup');
    else if (caught instanceof StudioError && caught.status === 401) setPhase('guest');
  }

  function edit(next: CharacterConfig) { setConfig(next); setDirty(true); setNotice(''); }

  function canLeave() { return (!dirty && !editorialDirty) || window.confirm('저장하지 않은 변경은 사라져요. 이동할까요?'); }

  async function chooseCharacter(id: string) {
    if (busy || id === config?.id || (dirty && !window.confirm('저장하지 않은 캐릭터 변경은 사라져요. 이동할까요?'))) return;
    setError(''); setNotice('');
    if (id === '') {
      apply({ id: '', name: '', avatar: '', opening: emptyOpening, prompt: '', assets: [], display: defaultDisplay });
      return;
    }
    setBusy(true);
    try { apply(await studio<CharacterConfig>(id === defaultCharacterId ? 'character' : `characters/${id}`)); }
    catch (caught) { handleError(caught); }
    finally { setBusy(false); }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!config || busy) return;
    const invalid = e.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:invalid, textarea:invalid');
    if (invalid) {
      const next = tabs.find(item => invalid.closest(`#${panelId(item)}`));
      if (next) setTab(next);
      window.requestAnimationFrame(() => { invalid.focus(); invalid.reportValidity(); });
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await studio<CharacterConfig>(isDefault ? 'character' : isNew ? 'characters' : `characters/${config.id}`, isNew ? 'POST' : 'PUT', config);
      apply(saved);
      notifyCharacterSaved();
      setNotice(isNew ? `${saved.name} 캐릭터를 추가했어요. 채팅 서재에 전용 폴더가 생겼어요.` : preview
        ? '미리보기에만 저장했어요. 공개 앱에서 바꾸려면 공개 링크의 제작자 모드에서 저장해 주세요.'
        : '공개 앱에 저장했어요. 방문자가 화면을 열거나 돌아오면 새 이미지를 볼 수 있어요. 시작 장면 변경은 새 대화부터 적용돼요.');
    } catch (caught) { handleError(caught); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (sync.pending) { setError('대화 변경을 내 계정에서 먼저 저장해 주세요.'); return; }
    if ((dirty || editorialDirty) && !window.confirm('저장하지 않은 변경은 사라져요. 로그아웃할까요?')) return;
    setBusy(true); setError('');
    try {
      await signOutAccount(); closeAccountRooms();
      setConfig(null); setDirty(false); setEditorialDirty(false); setNotice('로그아웃했어요.'); setPhase('guest');
    } catch (caught) { handleError(caught); }
    finally { setBusy(false); }
  }

  function editAsset(id: string, asset: StoryAsset) {
    if (config) edit({ ...config, assets: config.assets.map(item => item.id === id ? asset : item) });
  }
  function editDisplay(key: keyof typeof defaultDisplay, value: string) {
    if (config) edit({ ...config, display: { ...(config.display ?? defaultDisplay), [key]: value } });
  }
  const display = config?.display ?? defaultDisplay;

  return <main className="story-shell studio">
    <header className="messenger-bar">
      <Link className="icon-button" to="/" aria-label="표지로 돌아가기" onClick={e => { if (!canLeave()) e.preventDefault(); }}><ChevronLeft aria-hidden="true" /></Link>
      <span className="wordmark studio-wordmark" translate="no">Clover Chat</span>
      {phase === 'ready' && <button type="button" className="studio-logout" disabled={busy} onClick={() => void logout()}><LogOut size={16} aria-hidden="true" /> 로그아웃</button>}
    </header>
    <div className="studio-content">
      <div className="studio-title"><span className="studio-emblem"><KeyRound size={21} aria-hidden="true" /></span><h1>제작자 모드</h1><p>표지와 캐릭터, 채팅 서재의 배너와 포스트를 편집해요.</p></div>
      {phase === 'ready' && <p className="studio-toast">{preview
        ? '여기서 저장한 설정은 미리보기에만 반영돼요. 공개 앱은 공개 링크에서 제작자 모드에 들어가 바꿔 주세요.'
        : '여기서 저장한 설정은 공개 앱에 바로 반영돼요. 다시 게시할 필요는 없어요.'}</p>}
      {phase === 'loading' && <p className="studio-toast" role="status">제작자 연결을 확인하는 중…</p>}
      {phase !== 'ready' && error && <p className="studio-toast studio-error" role="alert">{error}</p>}
      {phase !== 'ready' && notice && <p className="studio-toast" role="status">{notice}</p>}
      {(phase === 'guest' || phase === 'setup') && <section className="studio-panel studio-stack"><h2>제작자 계정</h2><p>{owner ? '현재 계정에는 제작자 권한이 없어요. 지정된 계정으로 로그인해 주세요.' : '지정된 제작자 계정으로 로그인해 주세요.'}</p><Link className="studio-button" to="/account">{owner ? '내 계정 열기' : '계정으로 로그인'}</Link></section>}
      {phase === 'ready' && config && <StudioUploadedArtwork value={imageChoices}>
        <div className="studio-workspace">
        <div className="studio-directory" role="tablist" aria-label="제작자 관리 메뉴">
          {tabs.map((item, index) => <button key={item} id={tabId(item)} type="button" role="tab" aria-controls={panelId(item)} aria-selected={tab === item} tabIndex={tab === item ? 0 : -1} onClick={() => setTab(item)} onKeyDown={e => {
            const direction = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            const next = direction ? tabs[(index + direction + tabs.length) % tabs.length] : e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : undefined;
            if (next) { e.preventDefault(); focusTab(next); }
          }}>{editorTabs[item]}</button>)}
        </div>
        <div className="studio-workspace-main">
        <div {...panel('images')}><div className="studio-stack">
          <ArtworkLibrary onLibrary={setLibrary} onLocate={locateArtwork} />
          <StudioImageLibrary showCover={isDefault} onEdit={focusTab} />
          {owner && <AccountImages owner={owner} onPublicChange={setUploaded} onLocateArtwork={locateArtwork} />}
        </div></div>
        <div {...panel('editorial')}><EditorialManager onDirty={setEditorialDirty} /></div>
        <form className="studio-stack" hidden={tab === 'images' || tab === 'editorial'} noValidate onSubmit={save}>
        {isDefault && <div {...panel('cover')}><fieldset className="studio-panel studio-stack" disabled={busy} aria-labelledby="studio-display-title">
          <h2 id="studio-display-title"><ImagePlus size={19} aria-hidden="true" /> 표지 이미지</h2>
          <p>앱 내 이미지를 고르거나 공개 HTTPS 주소로 표지 그림을 바꿀 수 있어요.</p>
          <fieldset className="studio-asset">
            <legend>표지</legend>
            <ArtworkField name="coverImage" label="표지 이미지" value={display.coverImage} onChange={value => editDisplay('coverImage', value)} />
            <label className="studio-field">표지 이미지 설명<input name="coverAlt" maxLength={160} autoComplete="off" required value={display.coverAlt} onChange={e => editDisplay('coverAlt', e.target.value)} /></label>
          </fieldset>
        </fieldset></div>}
        <div {...panel('character')}>
        <section className="studio-panel studio-stack studio-characters" aria-labelledby="manage-characters">
          <h2 id="manage-characters">캐릭터 관리</h2>
          <label className="studio-field">편집할 캐릭터<select name="studio-character" value={config.id} disabled={busy} onChange={e => { void chooseCharacter(e.target.value); }}>
            {!catalog.data?.some(character => character.id === defaultCharacterId) && <option value={defaultCharacterId}>주천명</option>}
            {catalog.data?.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
            {!isDefault && !isNew && !catalog.data?.some(character => character.id === config.id) && <option value={config.id}>{config.name}</option>}
            {isNew && <option value="">새 챗봇 캐릭터</option>}
          </select></label>
          {catalog.failed && <p role="status">캐릭터 목록을 불러오지 못했어요. <button type="button" className="studio-secondary" onClick={catalog.retry}>다시 불러오기</button></p>}
          <div className="studio-actions">
            <button type="button" className="studio-secondary" disabled={busy || isNew || (catalog.data?.length ?? 0) > maxExtraCharacters} onClick={() => void chooseCharacter('')}><Plus size={16} aria-hidden="true" />새 챗봇 캐릭터 추가</button>
            <Link className="studio-secondary" to="/chats" onClick={e => { if (!canLeave()) e.preventDefault(); }}>채팅 서재 열기</Link>
          </div>
        </section>
        <fieldset id="studio-character-editor" className="studio-panel studio-stack" disabled={busy}>
          <h2>{isNew ? '새 챗봇 캐릭터' : `${config.name} · 캐릭터와 첫 장면`}</h2>
          {!isDefault && <label className="studio-field">캐릭터 이름<input name="character-name" maxLength={maxCharacterName} autoComplete="off" required value={config.name} onChange={e => edit({ ...config, name: e.target.value })} /></label>}
          <label className="studio-field">캐릭터 설정 프롬프트<textarea name="prompt" rows={6} required={!isDefault} maxLength={5000} value={config.prompt} onChange={e => edit({ ...config, prompt: e.target.value })} /></label>
          <label className="studio-field">시작 지문<textarea name="scene" rows={3} required maxLength={400} value={config.opening.scene} onChange={e => edit({ ...config, opening: { ...config.opening, scene: e.target.value } })} /></label>
          <label className="studio-field">첫 대사<textarea name="dialogue" rows={3} required maxLength={400} value={config.opening.dialogue} onChange={e => edit({ ...config, opening: { ...config.opening, dialogue: e.target.value } })} /></label>
          <div id="studio-portrait-image" className="studio-stack">
            <BundledImageSelect label="프로필 사진 · 앱 내 이미지 선택" value={config.avatar} onSelect={avatar => { edit({ ...config, avatar }); setPortrait(avatar); }} />
            <label className="studio-field">프로필 사진 주소{!isDefault && ' (선택)'}<input name="avatar" type="text" inputMode="url" maxLength={1000} autoComplete="off" spellCheck={false} required={isDefault} placeholder="https://…" value={config.avatar} onChange={e => { setPortrait(''); edit({ ...config, avatar: e.target.value }); }} /></label>
          </div>
          <div className="studio-portrait">{portrait && <PreviewImage src={portrait} key={portrait} alt="캐릭터 프로필 미리보기" />}<div className="studio-stack">
            <button type="button" className="studio-secondary" disabled={!imageAddress(config.avatar.trim())} onClick={() => setPortrait(imageAddress(config.avatar.trim()))}>사진 미리보기</button>
            {isDefault && <button type="button" className="studio-secondary" onClick={() => { edit({ ...config, avatar: defaultAvatar }); setPortrait(defaultAvatar); }}>기본 사진 사용</button>}
            {!isDefault && config.avatar && <button type="button" className="studio-secondary" onClick={() => { edit({ ...config, avatar: '' }); setPortrait(''); }}>프로필 사진 연결 해제</button>}
          </div></div>
        </fieldset></div>
        <div {...panel('assets')}><fieldset id="studio-assets" className="studio-panel studio-stack" disabled={busy}>
          <h2><ImagePlus size={19} aria-hidden="true" /> 이미지 에셋</h2>
          <p>현재 캐릭터의 장면 배경과 스탠딩을 골라요. 제작자 이미지 보관함이나 공개 HTTPS 주소를 쓸 수 있어요.</p>
          <SceneArtworkEditor label="장면 배경" name="background" hint={isDefault ? '지정하지 않으면 비 오는 거리를 보여 줘요.' : '지정하지 않으면 앱 기본 녹색 배경을 보여 줘요.'} art={config.sceneArtwork?.background} onChange={background => edit({ ...config, sceneArtwork: { ...config.sceneArtwork, background } })} />
          <SceneArtworkEditor label="기본 스탠딩" name="standing" hint="배경이 투명한 세로 그림이 잘 어울려요. 지정하지 않으면 캐릭터 프로필 그림을 써요." art={config.sceneArtwork?.standing} onChange={standing => edit({ ...config, sceneArtwork: { ...config.sceneArtwork, standing } })} />
          <h3>등장 조건이 있는 이미지</h3>
          <p>표정이나 자세를 바꾸려면 용도를 ‘상황별 스탠딩’으로 골라 주세요. 답장에 조건이 맞는 그림이 없으면 기본 스탠딩을 보여 줘요. 기존 이미지 메시지는 대화 기록에서 계속 볼 수 있어요.</p>
          {!config.assets.length && <p className="studio-empty">아직 등록된 이미지가 없어요.</p>}
          {config.assets.map((asset, i) => <AssetEditor key={asset.id} asset={asset} index={i} onChange={value => editAsset(asset.id, value)} onRemove={() => edit({ ...config, assets: config.assets.filter(item => item.id !== asset.id) })} />)}
          <button className="studio-secondary" type="button" disabled={config.assets.length >= maxAssets} onClick={() => edit({ ...config, assets: [...config.assets, { id: crypto.randomUUID(), url: '', alt: '', trigger: '' }] })}><Plus size={17} aria-hidden="true" /> 이미지 추가</button>
          <p className="studio-count">{config.assets.length} / {maxAssets}개</p>
        </fieldset></div>
        <div className="studio-save">
          {error && <p className="studio-toast studio-error" role="alert">{error}</p>}{notice && <p className="studio-toast" role="status">{notice}</p>}
          <button type="submit" className="studio-button" disabled={busy || !dirty}><Save size={17} aria-hidden="true" />{busy ? '저장 중…' : isNew ? '캐릭터 추가' : '변경 저장'}</button>
        </div>
      </form></div></div></StudioUploadedArtwork>}
    </div>
  </main>;
}
