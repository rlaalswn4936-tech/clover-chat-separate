import { useMemo, useState } from 'react';
import { Copy, ExternalLink, ImageIcon, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { defaultAvatar, defaultCharacterId, emptyOpening, imageAddress, maxAssets, maxCharacterName, maxExtraCharacters, type CharacterCard, type CharacterConfig, type SceneArtwork, type StoryAsset, type StoryReply } from '../story';
import { BundledImageSelect, PreviewImage } from './StudioArtwork';
import { SceneArtworkEditor } from './StudioSceneArtwork';
import { Modal } from './Modal';
import { SceneStage } from './SceneStage';

export function AssetEditor({ asset, index, onChange, onRemove }: { asset: StoryAsset; index: number; onChange: (asset: StoryAsset) => void; onRemove: () => void }) {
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


export type CharMode = 'list' | 'detail';
export type CharTab = 'info' | 'images' | 'opening' | 'chat' | 'direction';
const tabs: { id: CharTab; label: string }[] = [
  { id: 'info', label: '기본 정보' }, { id: 'images', label: '캐릭터 이미지' }, { id: 'opening', label: '첫 장면' },
  { id: 'chat', label: '채팅 설정' }, { id: 'direction', label: '이미지 연출' },
];
const parts = [
  { id: 'info', label: '기본 정보', hint: '이름' }, { id: 'images', label: '이미지 연결', hint: '프로필 사진' }, { id: 'opening', label: '첫 장면', hint: '시작 지문과 첫 대사' },
  { id: 'chat', label: '채팅 설정', hint: '캐릭터 설정 프롬프트' }, { id: 'direction', label: '이미지 연출', hint: '장면 배경, 스탠딩, 상황별 이미지' },
] as const;
type Part = typeof parts[number]['id'];
type Status = { text: string; tone: string };

export function duplicateDraft(source: CharacterConfig, selected: Part[], name: string): CharacterConfig {
  const has = (part: Part) => selected.includes(part);
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  return {
    id: '', name: name.slice(0, maxCharacterName),
    avatar: has('images') ? source.avatar : '',
    opening: has('opening') ? { scene: source.opening.scene, dialogue: source.opening.dialogue } : emptyOpening,
    prompt: has('chat') ? source.prompt : '',
    assets: has('direction') ? source.assets.map(item => ({ ...clone(item), id: crypto.randomUUID() })) : [],
    display: clone(source.display),
    sceneArtwork: has('direction') && source.sceneArtwork ? clone(source.sceneArtwork) : undefined,
  } as CharacterConfig;
}

function Avatar({ src, name }: { src?: string; name: string }) {
  const address = src ? imageAddress(src.trim()) : '';
  return address ? <img className="char-avatar" src={address} alt={`${name} 대표 이미지`} loading="lazy" referrerPolicy="no-referrer" />
    : <span className="char-avatar char-placeholder" role="img" aria-label="대표 이미지 없음"><ImageIcon size={26} aria-hidden="true" /></span>;
}

function DuplicateDialog({ source, onClose, onStart }: { source: CharacterConfig; onClose: () => void; onStart: (draft: CharacterConfig) => void }) {
  const [selected, setSelected] = useState<Part[]>(parts.map(item => item.id));
  const [name, setName] = useState(`${source.name} 복사본`.slice(0, maxCharacterName));
  const toggle = (id: Part) => setSelected(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id]);
  return <Modal title={`${source.name} 복제`} onClose={onClose}>
    <form className="studio-stack" onSubmit={event => { event.preventDefault(); event.stopPropagation(); if (name.trim()) onStart(duplicateDraft(source, selected, name.trim())); }}>
      <p>고른 항목만 새 캐릭터 초안으로 복사해요. 초안은 저장하기 전까지 아무 데도 보이지 않고, 원본과는 따로 수정돼요. 이미지 파일은 같은 원본을 함께 써요.</p>
      <label className="studio-field">새 캐릭터 이름<input maxLength={maxCharacterName} autoComplete="off" required value={name} onChange={e => setName(e.target.value)} /></label>
      <fieldset className="studio-stack char-copy"><legend>복사할 항목</legend>
        {parts.map(item => <label key={item.id} className="char-check"><input type="checkbox" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} /><span><strong>{item.label}</strong><small>{item.hint}</small></span></label>)}
      </fieldset>
      <p className="char-note">공개 상태는 따로 없어서, 저장하면 채팅 서재에 바로 나타나요. 복사하지 않은 필수 항목(캐릭터 설정, 첫 장면)은 저장 전에 직접 채워야 해요.</p>
      <div className="studio-actions"><button type="submit" className="studio-button" disabled={!name.trim()}>초안 만들기</button><button type="button" className="studio-secondary" onClick={onClose}>취소</button></div>
    </form>
  </Modal>;
}

export function CharacterList({ catalog, currentId, busy, loadConfig, onOpen, onCreate, onDuplicate, onDelete, canAdd }: {
  catalog: { data?: CharacterCard[]; failed: boolean; retry: () => void }; currentId: string; busy: boolean;
  loadConfig: (id: string) => Promise<CharacterConfig | undefined>; onOpen: (id: string) => void; onCreate: () => void; onDuplicate: (draft: CharacterConfig) => void; onDelete: (id: string, name: string) => void; canAdd: boolean;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'default' | 'name'>('default');
  const [source, setSource] = useState<CharacterConfig>();
  const [failure, setFailure] = useState('');
  const list = useMemo(() => {
    const base = catalog.data?.some(item => item.id === defaultCharacterId) ? catalog.data : [{ id: defaultCharacterId, name: '주천명', avatar: defaultAvatar }, ...(catalog.data ?? [])];
    const found = base.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));
    return sort === 'name' ? [...found].sort((a, b) => a.name.localeCompare(b.name, 'ko')) : found;
  }, [catalog.data, query, sort]);
  async function copy(id: string) {
    setFailure('');
    const config = await loadConfig(id);
    if (config) setSource(config); else setFailure('복제할 캐릭터를 불러오지 못했어요. 다시 시도해 주세요.');
  }
  return <section className="studio-panel studio-stack" aria-labelledby="char-list-title">
    <div className="char-list-head">
      <h2 id="char-list-title">캐릭터 목록 <small>{list.length}명</small></h2>
      <button type="button" className="studio-button" disabled={busy || !canAdd} onClick={onCreate}><Plus size={16} aria-hidden="true" /> 새 캐릭터 추가</button>
    </div>
    <div className="lib-toolbar">
      <label className="studio-field"><span><Search size={14} aria-hidden="true" /> 캐릭터 검색</span><input type="search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} /></label>
      <label className="studio-field">정렬<select value={sort} onChange={e => setSort(e.target.value as 'default' | 'name')}><option value="default">등록순 (채팅 서재 순서)</option><option value="name">이름순</option></select></label>
    </div>
    {catalog.failed && <p role="status">캐릭터 목록을 불러오지 못했어요. <button type="button" className="studio-secondary" onClick={catalog.retry}>다시 불러오기</button></p>}
    {failure && <p className="studio-toast studio-error" role="alert">{failure}</p>}
    {!catalog.data && !catalog.failed ? <p role="status">캐릭터를 불러오는 중…</p> : list.length ? <ul className="char-grid">{list.map(item => <li key={item.id} className="char-card" data-current={item.id === currentId}>
      <Avatar src={item.avatar} name={item.name} />
      <div className="char-card-text"><strong>{item.name}</strong><span className="studio-badge">채팅 서재에 표시 중</span>
        <p>{item.intro ? item.intro : '소개가 없어요.'}</p></div>
      <div className="studio-actions">
        <button type="button" className="studio-button" disabled={busy} onClick={() => onOpen(item.id)}><Pencil size={15} aria-hidden="true" /> 편집</button>
        <button type="button" className="studio-secondary" disabled={busy || !canAdd} onClick={() => void copy(item.id)}><Copy size={15} aria-hidden="true" /> 복제</button>
        {item.id !== defaultCharacterId && <button type="button" className="studio-secondary studio-danger" disabled={busy} onClick={() => onDelete(item.id, item.name)}><Trash2 size={15} aria-hidden="true" /> 삭제</button>}
      </div>
    </li>)}</ul> : <p className="studio-empty">조건에 맞는 캐릭터가 없어요.</p>}
    <p className="studio-count">공개 상태 전환, 노출 순서 변경, 수정 날짜는 아직 저장 구조가 없어 제공하지 않아요. 캐릭터는 최대 {maxExtraCharacters + 1}명까지 만들 수 있어요.</p>
    {source && <DuplicateDialog source={source} onClose={() => setSource(undefined)} onStart={draft => { setSource(undefined); onDuplicate(draft); }} />}
  </section>;
}

function CharacterPreview({ config }: { config: CharacterConfig }) {
  const [mode, setMode] = useState<'scene' | 'messenger'>('scene');
  const [pick, setPick] = useState('');
  const [step, setStep] = useState<{ beat: string; page: number }>();
  const isDefault = config.id === defaultCharacterId;
  const valid = (art?: { url: string; alt: string }) => art && imageAddress(art.url.trim()) ? { url: imageAddress(art.url.trim()), alt: art.alt || '미리보기 이미지' } : undefined;
  const artwork: SceneArtwork = { background: valid(config.sceneArtwork?.background), standing: valid(config.sceneArtwork?.standing) };
  const standingAssets = config.assets.filter(item => item.use === 'standing' && valid(item));
  const chosen = standingAssets.find(item => item.id === pick);
  const opening = { scene: config.opening.scene || '(시작 지문)', dialogue: config.opening.dialogue || '(첫 대사)' };
  const turns = useMemo(() => chosen ? [{ id: 'preview', message: '', reply: { ...opening, standing: valid(chosen) } as StoryReply }] : [], [chosen, config.opening.scene, config.opening.dialogue]); // eslint-disable-line react-hooks/exhaustive-deps
  const avatar = imageAddress(config.avatar.trim());
  const name = config.name || '새 캐릭터';
  return <aside className="char-preview" aria-label="미리보기">
    <div className="char-preview-bar" role="group" aria-label="미리보기 방식">
      <button type="button" aria-pressed={mode === 'scene'} onClick={() => setMode('scene')}>장면 모드</button>
      <button type="button" aria-pressed={mode === 'messenger'} onClick={() => setMode('messenger')}>메신저 모드</button>
    </div>
    {mode === 'scene' ? <>
      <div className="char-stage"><SceneStage key={config.id} name={name} avatar={avatar} artwork={artwork} original={isDefault} opening={opening} turns={turns} step={step} onStep={setStep} pending={false} loading={false} /></div>
      {standingAssets.length > 0 && <label className="studio-field">상황별 스탠딩 미리보기<select value={pick} onChange={e => { setPick(e.target.value); setStep(undefined); }}><option value="">기본 스탠딩</option>{standingAssets.map(item => <option key={item.id} value={item.id}>{item.alt || item.trigger.slice(0, 20)}</option>)}</select></label>}
    </> : <div className="char-messenger">
      <div className="char-messenger-head"><Avatar src={avatar} name={name} /><strong>{name}</strong></div>
      <p className="char-narration">{opening.scene}</p>
      <div className="char-bubble-row"><Avatar src={avatar} name={name} /><p className="char-bubble">{opening.dialogue}</p></div>
    </div>}
    <p className="studio-count">저장하지 않은 내용도 여기에 보여요. 저장 전에는 공개 화면에 나타나지 않아요.</p>
  </aside>;
}

export function CharacterDetail({ config, edit, busy, status, isNew, tab, onTab, onGoCover, onBack, onDuplicate }: {
  config: CharacterConfig; edit: (next: CharacterConfig) => void; busy: boolean; status: Status; isNew: boolean; tab: CharTab; onTab: (tab: CharTab) => void;
  onGoCover: () => void; onBack: () => void; onDuplicate: (draft: CharacterConfig) => void;
}) {
  const isDefault = config.id === defaultCharacterId;
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  const [copying, setCopying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const display = config.display;
  const used = [
    config.avatar && '프로필 사진', config.sceneArtwork?.background?.url && '장면 배경', config.sceneArtwork?.standing?.url && '기본 스탠딩',
    ...(config.assets.filter(item => item.url).length ? [`상황별·대화 이미지 ${config.assets.filter(item => item.url).length}장`] : []),
  ].filter(Boolean) as string[];
  const panel = (id: CharTab) => ({ 'data-tab': id, hidden: tab !== id });
  return <div className="char-detail">
    <div className="studio-panel char-head">
      <button type="button" className="studio-secondary" onClick={onBack}>← 캐릭터 목록</button>
      <Avatar src={config.avatar} name={config.name || '새 캐릭터'} />
      <div className="char-head-text"><h2>{isNew ? '새 캐릭터' : config.name}</h2>
        <p><span className="studio-badge">{isNew ? '저장 전 초안' : '채팅 서재에 표시 중'}</span> <span className={`studio-status studio-status-${status.tone}`} role="status">{status.text}</span></p></div>
      <div className="studio-actions">
        <button type="button" className="studio-secondary char-preview-button" onClick={() => setPane('preview')}>미리보기</button>
        <button type="button" className="studio-secondary" disabled={busy || isNew} onClick={() => setCopying(true)}><Copy size={15} aria-hidden="true" /> 복제</button>
        {!isNew && <Link className="studio-secondary" to={`/chats?character=${encodeURIComponent(config.id)}`} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true" /> 실제 화면</Link>}
      </div>
    </div>
    <div className="char-panes" role="tablist" aria-label="편집과 미리보기">
      <button type="button" role="tab" aria-selected={pane === 'edit'} onClick={() => setPane('edit')}>편집</button>
      <button type="button" role="tab" aria-selected={pane === 'preview'} onClick={() => setPane('preview')}>미리보기</button>
    </div>
    <div className="char-layout" data-pane={pane}>
      <div className="char-edit studio-stack">
        <button type="button" className="studio-secondary char-tab-toggle" aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>메뉴: {tabs.find(item => item.id === tab)?.label}</button>
        <div className="char-tabs" data-open={menuOpen} role="group" aria-label="캐릭터 편집 메뉴">
          {tabs.map(item => <button key={item.id} type="button" aria-current={tab === item.id ? 'page' : undefined} onClick={() => { onTab(item.id); setMenuOpen(false); }}>{item.label}</button>)}
        </div>
        <fieldset {...panel('info')} className="studio-panel studio-stack" disabled={busy}>
          <h3>기본 정보</h3>
          {isDefault ? <p>주천명의 이름은 바꿀 수 없어요.</p>
            : <label className="studio-field">캐릭터 이름<input name="character-name" maxLength={maxCharacterName} autoComplete="off" required value={config.name} onChange={e => edit({ ...config, name: e.target.value })} /></label>}
          <p className="studio-count">소개글은 첫 장면의 시작 지문과 첫 대사가 대신해요. 공개 여부와 노출 순서는 아직 저장 구조가 없어요.</p>
        </fieldset>
        <fieldset {...panel('images')} className="studio-panel studio-stack" disabled={busy}>
          <h3>캐릭터 이미지</h3>
          <p>이미지 보관함의 그림을 연결해요. 연결을 해제해도 원본 이미지는 지워지지 않아요.</p>
          <div id="studio-portrait-image" className="studio-stack">
            <BundledImageSelect label="프로필 사진 · 이미지 보관함에서 선택" value={config.avatar} onSelect={avatar => edit({ ...config, avatar })} />
            <label className="studio-field">프로필 사진 주소{!isDefault && ' (선택)'}<input name="avatar" type="text" inputMode="url" maxLength={1000} autoComplete="off" spellCheck={false} required={isDefault} placeholder="https://…" value={config.avatar} onChange={e => edit({ ...config, avatar: e.target.value })} /></label>
          </div>
          <div className="studio-portrait">{imageAddress(config.avatar.trim()) && <PreviewImage src={imageAddress(config.avatar.trim())} key={config.avatar} alt="캐릭터 프로필 미리보기" />}<div className="studio-stack">
            {isDefault && <button type="button" className="studio-secondary" onClick={() => edit({ ...config, avatar: defaultAvatar })}>기본 사진 사용</button>}
            {!isDefault && config.avatar && <button type="button" className="studio-secondary" onClick={() => edit({ ...config, avatar: '' })}>프로필 사진 연결 해제</button>}
          </div></div>
          {isDefault && <div className="studio-stack"><p>표지 대표 이미지: <strong>{display.coverAlt}</strong></p><button type="button" className="studio-secondary" onClick={onGoCover}>표지 이미지 바꾸기</button></div>}
          <div><h4>이 캐릭터가 쓰는 이미지</h4>{used.length ? <ul className="char-uses">{used.map(item => <li key={item}>{item}</li>)}</ul> : <p>연결된 이미지가 없어요.</p>}
            <p className="studio-count">다른 캐릭터나 게시글의 사용처는 이미지 보관함의 이미지 상세에서 확인해요.</p></div>
        </fieldset>
        <fieldset {...panel('opening')} className="studio-panel studio-stack" disabled={busy}>
          <h3>첫 장면</h3>
          <p>새 대화를 시작할 때 보이는 장면이에요. 이미 시작한 대화의 기록은 바뀌지 않아요. 오른쪽(모바일은 미리보기 탭)에서 바로 확인해요.</p>
          <label className="studio-field">시작 지문<textarea name="scene" rows={3} required maxLength={400} value={config.opening.scene} onChange={e => edit({ ...config, opening: { ...config.opening, scene: e.target.value } })} /></label>
          <label className="studio-field">첫 대사<textarea name="dialogue" rows={3} required maxLength={400} value={config.opening.dialogue} onChange={e => edit({ ...config, opening: { ...config.opening, dialogue: e.target.value } })} /></label>
        </fieldset>
        <fieldset {...panel('chat')} className="studio-panel studio-stack" disabled={busy}>
          <h3>채팅 설정</h3>
          <p>이 캐릭터가 답장할 때 따르는 설정이에요. 현재 캐릭터별로 저장되는 채팅 설정은 이 항목뿐이에요. 답장 모델은 대화방마다 플레이어가 고르고, 기억은 대화방별로 자동 관리돼요.</p>
          <label className="studio-field">캐릭터 설정 프롬프트<textarea name="prompt" rows={9} required={!isDefault} maxLength={5000} value={config.prompt} onChange={e => edit({ ...config, prompt: e.target.value })} /></label>
          <p className="studio-count">{config.prompt.length} / 5000자</p>
        </fieldset>
        <fieldset {...panel('direction')} id="studio-assets" className="studio-panel studio-stack" disabled={busy}>
          <h3><ImageIcon size={18} aria-hidden="true" /> 이미지 연출 · {config.name || '새 캐릭터'}</h3>
          <p>장면 배경과 스탠딩을 이미지 보관함에서 골라요. 결과는 미리보기에서 실제 배치로 확인할 수 있어요.</p>
          <SceneArtworkEditor label="장면 배경" name="background" hint={isDefault ? '지정하지 않으면 비 오는 거리를 보여 줘요.' : '지정하지 않으면 앱 기본 녹색 배경을 보여 줘요.'} art={config.sceneArtwork?.background} onChange={background => edit({ ...config, sceneArtwork: { ...config.sceneArtwork, background } })} />
          <SceneArtworkEditor label="기본 스탠딩" name="standing" hint="배경이 투명한 세로 그림이 잘 어울려요. 지정하지 않으면 캐릭터 프로필 그림을 써요." art={config.sceneArtwork?.standing} onChange={standing => edit({ ...config, sceneArtwork: { ...config.sceneArtwork, standing } })} />
          <h4>등장 조건이 있는 이미지</h4>
          <p>용도를 ‘상황별 스탠딩’으로 고르면 장면 모드에서 조건에 맞을 때 쓰여요. 조건에 맞는 그림이 없으면 기본 스탠딩을 보여 줘요. 이미지 순서는 판정에 영향을 주지 않아요.</p>
          {!config.assets.length && <p className="studio-empty">아직 등록된 이미지가 없어요.</p>}
          {config.assets.map((asset, i) => <AssetEditor key={asset.id} asset={asset} index={i} onChange={value => edit({ ...config, assets: config.assets.map(item => item.id === asset.id ? value : item) })} onRemove={() => edit({ ...config, assets: config.assets.filter(item => item.id !== asset.id) })} />)}
          <button className="studio-secondary" type="button" disabled={config.assets.length >= maxAssets} onClick={() => edit({ ...config, assets: [...config.assets, { id: crypto.randomUUID(), url: '', alt: '', trigger: '' }] })}><Plus size={17} aria-hidden="true" /> 이미지 추가</button>
          <p className="studio-count">{config.assets.length} / {maxAssets}개</p>
        </fieldset>
      </div>
      <CharacterPreview config={config} />
    </div>
    {copying && <DuplicateDialog source={config} onClose={() => setCopying(false)} onStart={draft => { setCopying(false); onDuplicate(draft); }} />}
  </div>;
}
