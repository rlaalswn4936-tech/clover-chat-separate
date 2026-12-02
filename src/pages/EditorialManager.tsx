import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Pin, Plus, Save, Search, Trash2 } from 'lucide-react';
import { clearLocal, readLocal, safetyMessage, safetyRequest, useAutosave } from '../lib/safety';
import { Link } from 'react-router';
import { isExternalLink, bannerAddress, bulletinAddress, maxBanners, maxPosts, maxPostTitle, postAddress, postCategories, type Banner, type BannerCollection, type Post, type PostCategory, type PostSummary } from '../editorial';
import { editorialMessage, editorialRequest, notifyEditorialSaved, useEditorialRead } from '../lib/editorial';
import { ArtworkField } from './StudioArtwork';
import { markdownMarker } from './PostBody';
import { PostBodyEditor } from './PostBodyEditor';
import { useCharacterCatalog } from '../lib/character';

export type EditorialSection = 'banners' | 'posts';
export type SaveState = 'saving' | 'saved' | 'error';
type Reader<T> = ReturnType<typeof useEditorialRead<T>>;
type Report = (state: SaveState) => void;
type Feedback = { text: string; error?: true };
const emptyPost: Pick<Post, 'id' | 'category' | 'title' | 'body'> = { id: '', category: 'notice', title: '', body: markdownMarker };

function Status({ feedback }: { feedback?: Feedback }) {
  return <div className={feedback ? `studio-toast${feedback.error ? ' studio-error' : ''}` : 'sr-only'} role="status">{feedback?.text}</div>;
}

function BannerEditor({ posts, request, onDirty, onStatus }: { posts: Reader<PostSummary[]>; request: Reader<BannerCollection>; onDirty: (value: boolean) => void; onStatus: Report }) {
  const [draft, setDraft] = useState<BannerCollection>();
  const [selected, setSelected] = useState('original');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const collection = draft ?? request.data;
  const index = collection?.items.findIndex(item => item.id === selected) ?? -1;
  const banner = collection?.items[index];
  const choices = posts.data?.filter(post => post.category === 'banner') ?? [];
  const characters = useCharacterCatalog();
  function stage(items: Banner[]) {
    if (!collection) return;
    setDraft({ items, revision: collection.revision });
    setFeedback(undefined); onDirty(true);
  }
  function update(fields: Partial<Banner>) {
    if (banner && collection) stage(collection.items.map(item => item.id === banner.id ? { ...item, ...fields } : item));
  }
  function move(offset: number) {
    if (!collection || index < 0 || !collection.items[index + offset]) return;
    const reordered = [...collection.items];
    [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
    stage(reordered);
  }
  const [dragging, setDragging] = useState<string>();
  function add() {
    if (!collection || collection.items.length >= maxBanners) return;
    const item = { id: crypto.randomUUID(), image: '', label: '', title: '', postId: null };
    stage([...collection.items, item]); setSelected(item.id);
  }
  function removeBanner() {
    if (!collection || !banner || banner.id === 'original') return;
    const isSaved = request.data?.items.some(item => item.id === banner.id);
    if (isSaved && !window.confirm(`‘${banner.title || '이 배너'}’을(를) 삭제할까요? 배너 저장을 누르면 공개 화면에서도 사라져요. 이미지 원본과 연결된 포스트는 지워지지 않아요.`)) return;
    stage(collection.items.filter(item => item.id !== banner.id)); setSelected('original');
  }
  function duplicate() {
    if (!collection || !banner || collection.items.length >= maxBanners) return;
    const copy: Banner = { ...banner, id: crypto.randomUUID(), title: `${banner.title.slice(0, 28)} (복사본)`.slice(0, 36), characterId: null, hidden: true };
    const at = collection.items.findIndex(item => item.id === banner.id) + 1;
    stage([...collection.items.slice(0, at), copy, ...collection.items.slice(at)]); setSelected(copy.id);
  }
  function dropOn(targetId: string) {
    if (!collection || !dragging || dragging === targetId) return;
    const from = collection.items.findIndex(item => item.id === dragging), to = collection.items.findIndex(item => item.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...collection.items]; const [moved] = next.splice(from, 1); next.splice(to, 0, moved);
    stage(next); setDragging(undefined);
  }
  function reload() {
    if (draft && !window.confirm('저장하지 않은 배너 변경을 모두 버릴까요?')) return;
    setDraft(undefined); setFeedback(undefined); setSelected('original'); onDirty(false); request.retry();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    const badLink = draft.items.find(item => item.link && !isExternalLink(item.link));
    if (badLink) { setSelected(badLink.id); setFeedback({ text: '외부 링크는 https://로 시작하는 올바른 주소여야 해요.', error: true }); return; }
    const incomplete = draft.items.find(item => !item.image.trim() || !item.label.trim() || !item.title.trim());
    if (incomplete) { setSelected(incomplete.id); setFeedback({ text: '모든 배너의 이미지 주소와 문구를 채워 주세요.', error: true }); return; }
    setBusy(true); setFeedback(undefined); onStatus('saving');
    try {
      const result = await editorialRequest<BannerCollection>('collection', { method: 'PUT', data: draft });
      request.replace(result); setDraft(undefined); onDirty(false); notifyEditorialSaved();
      setFeedback({ text: '배너와 표시 순서를 저장했어요.' }); onStatus('saved');
    } catch (error) { setFeedback({ text: editorialMessage(error), error: true }); onStatus('error'); }
    finally { setBusy(false); }
  }

  if (!collection) return request.error ? <div className="studio-toast studio-error" role="status">{request.error} <button type="button" className="studio-secondary" onClick={request.retry}>배너 다시 불러오기</button></div> : <p className="studio-toast" role="status">배너를 불러오는 중…</p>;
  return <form onSubmit={save} className="studio-stack">
    <fieldset disabled={busy} className="studio-stack">
      <legend className="sr-only">배너 설정</legend>
      <p className="studio-editorial-help">배너를 최대 {maxBanners}개까지 등록할 수 있어요. 이미지와 문구, 순서를 바꾼 뒤 배너를 저장해 주세요.</p>
      <div className="studio-actions"><button type="button" className="studio-secondary" disabled={collection.items.length >= maxBanners} onClick={add}><Plus size={16} aria-hidden="true" /> 배너 추가</button><button type="button" className="studio-secondary" onClick={reload}>최신 배너 불러오기</button></div>
      <ol className="studio-card-list" aria-label="배너 목록">
        {collection.items.map((item, i) => {
          const linked = item.postId ? posts.data?.find(post => post.id === item.postId)?.title ?? '연결된 포스트' : '연결 없음';
          const thumb = bannerAddress(item.image);
          return <li key={item.id} draggable onDragStart={() => setDragging(item.id)} onDragOver={e => e.preventDefault()} onDrop={() => dropOn(item.id)} onDragEnd={() => setDragging(undefined)}><button type="button" aria-pressed={item.id === selected} onClick={() => { setSelected(item.id); setFeedback(undefined); }}>
            <span className="studio-thumb">{thumb ? <img src={thumb} alt="" loading="lazy" /> : <span>이미지 없음</span>}</span>
            <span className="studio-card-text"><small>노출 순서 {i + 1}</small><strong>{item.title || '제목 없는 새 배너'}</strong><small>{item.hidden ? '숨김 · ' : ''}{item.link ? `외부 링크: ${item.link.slice(0, 40)}` : `포스트: ${linked}`}</small></span>
          </button></li>;
        })}
      </ol>
      {banner && <fieldset key={banner.id} className="studio-asset">
        <legend>배너 {index + 1} / {collection.items.length}</legend>
        <ArtworkField label="배너 이미지" name="bannerImage" value={banner.image} onChange={image => update({ image })} />
        <label className="studio-field">배너 작은 문구<input name="banner-label" autoComplete="off" maxLength={24} required value={banner.label} onChange={e => update({ label: e.target.value })} /></label>
        <label className="studio-field">배너 제목<input name="banner-title" autoComplete="off" maxLength={36} required value={banner.title} onChange={e => update({ title: e.target.value })} /></label>
        <label className="studio-check"><input type="checkbox" name="banner-visible" checked={!banner.hidden} onChange={e => update({ hidden: !e.target.checked })} /><span>홈과 서재에 표시</span></label>
        <label className="studio-field">외부 링크 (선택, https://로 시작)<input type="url" name="banner-link" autoComplete="off" maxLength={500} placeholder="https://example.com" value={banner.link ?? ''} disabled={Boolean(banner.postId)} onChange={e => update({ link: e.target.value || null })} />{banner.link && !isExternalLink(banner.link) && <small className="studio-error">https://로 시작하는 올바른 주소를 입력해 주세요.</small>}{banner.postId && <small>포스트를 연결하면 외부 링크는 쓸 수 없어요. 둘 중 하나만 선택해 주세요.</small>}</label>
        <label className="studio-field">연결할 배너 포스트<select disabled={Boolean(banner.link)} name="linked-post" value={banner.postId ?? ''} onChange={e => update({ postId: e.target.value || null, ...(e.target.value ? {} : { characterId: null }) })}>
          <option value="">연결하지 않음</option>
          {banner.postId && !choices.some(post => post.id === banner.postId) && <option value={banner.postId}>현재 연결된 포스트</option>}
          {choices.map(post => <option key={post.id} value={post.id}>{post.title}</option>)}
        </select></label>
        <label className="studio-field">포스트를 보여 줄 캐릭터<select name="banner-character" disabled={!banner.postId} value={banner.characterId ?? ''} onChange={e => update({ characterId: e.target.value || null })}>
          <option value="">캐릭터에 연결하지 않음</option>
          {banner.characterId && !characters.data?.some(item => item.id === banner.characterId) && <option value={banner.characterId}>현재 연결된 캐릭터</option>}
          {characters.data?.map(item => <option key={item.id} value={item.id} disabled={collection.items.some(other => other.id !== banner.id && other.characterId === item.id)}>{item.name}{collection.items.some(other => other.id !== banner.id && other.characterId === item.id) ? ' (다른 배너에 연결됨)' : ''}</option>)}
        </select></label>
        <p className="studio-editorial-help">배너 포스트와 캐릭터를 연결하면 배너를 누를 때 소개글과 채팅 목록을 함께 열어요.</p>
        {characters.failed && <p role="status">캐릭터 목록을 불러오지 못했어요. <button type="button" className="studio-secondary" onClick={characters.retry}>다시 불러오기</button></p>}
        {posts.error ? <p className="studio-preview-error">포스트 목록을 불러오지 못했어요. <button className="studio-secondary" onClick={posts.retry} type="button">다시 불러오기</button></p> : !posts.data ? <p className="studio-count">연결할 포스트를 불러오는 중…</p> : !choices.length ? <p className="studio-editorial-help">먼저 포스트 관리에서 ‘배너 포스트’를 작성해 주세요.</p> : null}
        <div className="studio-actions">
          <button type="button" className="studio-secondary" disabled={index === 0} onClick={() => move(-1)}><ArrowUp size={16} aria-hidden="true" /> 앞으로</button>
          <button type="button" className="studio-secondary" disabled={index === collection.items.length - 1} onClick={() => move(1)}><ArrowDown size={16} aria-hidden="true" /> 뒤로</button>
          <button type="button" className="studio-secondary" disabled={collection.items.length >= maxBanners} onClick={duplicate}>배너 복제</button>
          {banner.id !== 'original' && <button type="button" className="studio-remove" onClick={removeBanner}>{request.data?.items.some(item => item.id === banner.id) ? '배너 삭제' : '새 배너 취소'}</button>}
        </div>
      </fieldset>}
      <button type="submit" className="studio-button" disabled={!draft || busy}><Save size={16} aria-hidden="true" /> {busy ? '저장 중…' : '배너 저장'}</button>
    </fieldset>
    <Status feedback={feedback} />
  </form>;
}

type AdminPost = PostSummary & { status: 'public' | 'private'; pinned: boolean; cover: string; trashedAt: string | null };
type Edit = Pick<Post, 'id' | 'category' | 'title' | 'body'>;
const same = (a: Edit | undefined, b: Edit | undefined) => Boolean(a && b && a.category === b.category && a.title === b.title && a.body === b.body);

function PostEditor({ posts, newPostTick, onDirty, onStatus }: { posts: Reader<PostSummary[]>; newPostTick: number; onDirty: (value: boolean) => void; onStatus: Report }) {
  const [draft, setDraft] = useState<Edit>();
  const [base, setBase] = useState<Edit>();
  const [meta, setMeta] = useState<AdminPost>();
  const [edited, setEdited] = useState(false);
  const [newDraft, setNewDraft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const [list, setList] = useState<AdminPost[]>();
  const [drafts, setDrafts] = useState<string[]>([]);
  const [listError, setListError] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | PostCategory>('all');
  const [visibility, setVisibility] = useState<'all' | 'public' | 'private' | 'trash'>('all');
  const [order, setOrder] = useState<'new' | 'title'>('new');
  const target = draft ? draft.id || 'new' : '';
  const auto = useAutosave<Edit>({
    id: `post-${target}`, value: draft, active: edited && Boolean(draft),
    save: async value => { await safetyRequest(`draft/post/${value.id || 'new'}`, 'PUT', { category: value.category, title: value.title, body: value.body }); setDrafts(items => items.includes(value.id || 'new') ? items : [...items, value.id || 'new']); },
  });
  const unsaved = edited && auto.state !== 'saved';
  const waiting = Boolean(draft) && !same(draft, base);
  useEffect(() => { onDirty(unsaved); }, [unsaved, onDirty]);
  useEffect(() => { if (auto.state === 'saving' || auto.state === 'error' || auto.state === 'saved') onStatus(auto.state === 'saved' ? 'saved' : auto.state); }, [auto.state, onStatus]);

  const reloadList = useCallback(async () => {
    try {
      const [items, pending] = await Promise.all([safetyRequest<AdminPost[]>('posts'), safetyRequest<{ posts: string[] }>('drafts')]);
      setList(items); setDrafts(pending.posts); setListError('');
    } catch (error) { setListError(safetyMessage(error)); }
  }, []);
  useEffect(() => { void reloadList(); }, [reloadList]);
  const refresh = useCallback(() => { void reloadList(); posts.retry(); notifyEditorialSaved(); }, [reloadList, posts]);

  const shown = (list ?? []).filter(post => (kind === 'all' || post.category === kind)
    && (visibility === 'trash' ? Boolean(post.trashedAt) : !post.trashedAt && (visibility === 'all' || post.status === visibility))
    && post.title.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (order === 'new' ? b.updatedAt.localeCompare(a.updatedAt) : a.title.localeCompare(b.title, 'ko')));

  function canSwitch() { return !unsaved || window.confirm('임시저장되지 못한 변경이 있어요. 버리고 이동할까요?'); }
  async function open(item: Edit, saved: Edit | undefined, info?: AdminPost, notice?: string) {
    auto.reset(); setBase(saved); setDraft(item); setMeta(info); setEdited(false); setFeedback(notice ? { text: notice } : undefined); setNewDraft(value => value + 1);
  }
  async function start() {
    if (!canSwitch()) return;
    const stored = await safetyRequest<{ draft: Edit | null }>('draft/post/new').catch(() => ({ draft: null }));
    const local = readLocal<Edit>('post-new');
    const found = stored.draft ?? local;
    await open(found ? { ...emptyPost, ...found, id: '' } : emptyPost, undefined, undefined, found ? '이전에 작성하던 새 글을 불러왔어요.' : undefined);
  }
  useEffect(() => { if (newPostTick > 0) void start(); // eslint-disable-line react-hooks/exhaustive-deps
  }, [newPostTick]);
  async function choose(id: string) {
    if (!id || busy || !canSwitch()) return;
    setBusy(true); setFeedback(undefined);
    try {
      const [full, stored] = await Promise.all([safetyRequest<AdminPost & { body: string }>(`posts/${id}`), safetyRequest<{ draft: Edit | null }>(`draft/post/${id}`)]);
      const published: Edit = { id: full.id, category: full.category, title: full.title, body: full.body };
      const local = readLocal<Edit>(`post-${id}`);
      const pending = stored.draft ?? local;
      await open(pending ? { ...published, category: published.category, title: pending.title, body: pending.body } : published, published, full, pending ? '공개 반영하지 않은 임시저장본을 불러왔어요. 공개 글은 아직 바뀌지 않았어요.' : undefined);
      if (pending) setEdited(true);
    } catch (error) { setFeedback({ text: safetyMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  function edit(fields: Partial<Edit>) {
    if (draft) { setDraft({ ...draft, ...fields }); setEdited(true); setFeedback(undefined); }
  }
  async function publish(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy || !waiting) return;
    const body = draft.body.startsWith(markdownMarker) ? draft.body.slice(markdownMarker.length) : draft.body;
    if (!body.trim()) { setFeedback({ text: '포스트 본문을 입력해 주세요.', error: true }); return; }
    if (meta?.status === 'private') { /* 비공개 글은 반영해도 방문자에게 보이지 않는다. */ }
    setBusy(true); setFeedback(undefined); onStatus('saving');
    try {
      const result = await editorialRequest<Post>(draft.id ? `posts/${draft.id}` : 'posts', { method: draft.id ? 'PUT' : 'POST', data: draft });
      await safetyRequest(`draft/post/${target}`, 'DELETE').catch(() => undefined);
      clearLocal(`post-${target}`);
      const saved: Edit = { id: result.id, category: result.category, title: result.title, body: result.body };
      auto.reset(); setDraft(saved); setBase(saved); setEdited(false); refresh();
      if (!draft.id) setMeta(undefined);
      setFeedback({ text: meta?.status === 'private' ? '반영했어요. 이 글은 비공개라서 방문자에게는 보이지 않아요.' : '공개 글에 반영했어요.' }); onStatus('saved');
    } catch (error) { setFeedback({ text: editorialMessage(error), error: true }); onStatus('error'); }
    finally { setBusy(false); }
  }
  async function dropDraft() {
    if (!draft || !window.confirm(draft.id ? '임시저장본을 버리고 공개 중인 내용으로 돌아갈까요?' : '작성 중인 새 글을 버릴까요?')) return;
    try {
      await safetyRequest(`draft/post/${target}`, 'DELETE'); clearLocal(`post-${target}`); auto.reset();
      if (base) { setDraft(base); setEdited(false); setNewDraft(value => value + 1); } else { setDraft(undefined); setEdited(false); }
      setFeedback({ text: '임시저장본을 버렸어요.' }); void reloadList();
    } catch (error) { setFeedback({ text: safetyMessage(error), error: true }); }
  }
  async function act(run: () => Promise<unknown>, done: string, after?: () => void) {
    setBusy(true); setFeedback(undefined);
    try { await run(); setFeedback({ text: done }); refresh(); after?.(); } catch (error) { setFeedback({ text: safetyMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  const patch = (item: AdminPost, fields: Record<string, unknown>) => safetyRequest(`posts/${item.id}/meta`, 'PATCH', fields);
  const current = draft?.id ? list?.find(item => item.id === draft.id) ?? meta : undefined;
  const closeIf = (id: string) => { if (draft?.id === id) { setDraft(undefined); setEdited(false); auto.reset(); } };
  const label = !draft ? '' : auto.state === 'saving' ? '임시저장 중…' : auto.state === 'error' ? '임시저장 실패' : unsaved ? '저장 안 된 변경이 있어요' : waiting ? '임시저장됨 · 공개 반영 대기' : '공개 중인 내용과 같아요';

  return <div className="studio-stack">
    <p className="studio-editorial-help">플레이 가이드와 업데이트는 ‘공지사항’, 캐릭터와 세계관 소개는 ‘배너 포스트’로 작성해요. 편집 내용은 자동으로 임시저장되고, ‘공개 반영’을 눌러야 방문자에게 보여요.</p>
    <button type="button" className="studio-secondary" disabled={busy || (list?.length ?? 0) >= maxPosts} onClick={() => void start()}><Plus size={16} aria-hidden="true" /> 새 포스트 작성</button>
    {listError ? <div className="studio-toast studio-error" role="status">{listError} <button type="button" className="studio-secondary" onClick={() => void reloadList()}>포스트 다시 불러오기</button></div> : !list ? <p role="status">포스트 목록을 불러오는 중…</p> : list.length > 0 ? <div className="studio-stack">
      <div className="studio-filter">
        <label className="studio-field"><span><Search size={14} aria-hidden="true" /> 제목 검색</span><input type="search" name="post-search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <label className="studio-field">글 종류<select name="post-kind" value={kind} onChange={e => setKind(e.target.value as 'all' | PostCategory)}><option value="all">전체</option><option value="notice">{postCategories.notice}</option><option value="banner">{postCategories.banner}</option></select></label>
        <label className="studio-field">공개 상태<select name="post-visibility" value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)}><option value="all">전체</option><option value="public">공개</option><option value="private">비공개</option><option value="trash">휴지통</option></select></label>
        <label className="studio-field">정렬<select name="post-order" value={order} onChange={e => setOrder(e.target.value as 'new' | 'title')}><option value="new">최신순</option><option value="title">제목순</option></select></label>
      </div>
      <p className="studio-count" role="status">{shown.length}개 표시 / 전체 {list.length}개</p>
      {shown.length ? <ul className="studio-post-list" aria-label="포스트 목록">{shown.map(item => <li key={item.id}><button type="button" disabled={busy} aria-pressed={draft?.id === item.id} onClick={() => void choose(item.id)}>
        <strong>{item.pinned ? '📌 ' : ''}{item.title}</strong><span className="studio-badge">{postCategories[item.category]}</span>
        {item.trashedAt ? <span className="studio-badge">휴지통</span> : item.status === 'private' && <span className="studio-badge">비공개</span>}
        {drafts.includes(item.id) && <span className="studio-badge">임시저장 있음</span>}<small>수정 {item.updatedAt.slice(0, 10)}</small>
      </button></li>)}</ul> : <p className="studio-empty">조건에 맞는 포스트가 없어요.</p>}
    </div> : <p className="studio-empty">아직 작성한 포스트가 없어요.</p>}
    {draft && <form onSubmit={publish}>
      <fieldset className="studio-asset" disabled={busy}>
        <legend>{draft.id ? '포스트 편집' : '새 포스트'}</legend>
        <p role="status"><strong>{label}</strong>{auto.savedAt && waiting ? ` (${auto.savedAt.toLocaleTimeString('ko-KR')})` : ''}{auto.state === 'error' && <> {auto.message} <button type="button" className="studio-secondary" onClick={() => void auto.retry()}>다시 저장</button></>}</p>
        {current?.trashedAt && <p className="studio-toast studio-error">휴지통에 있는 글이에요. 복구하면 다시 목록에 나와요.</p>}
        <label className="studio-field">글 종류<select name="post-category" value={draft.category} disabled={Boolean(draft.id)} onChange={e => edit({ category: e.target.value as PostCategory })}><option value="notice">공지사항</option><option value="banner">배너 포스트</option></select></label>
        {draft.id && <p className="studio-editorial-help">기존 배너 연결을 유지하기 위해 글 종류는 저장 후 바꿀 수 없어요.</p>}
        <label className="studio-field">포스트 제목<input name="post-title" autoComplete="off" maxLength={maxPostTitle} required value={draft.title} onChange={e => edit({ title: e.target.value })} /></label>
        <PostBodyEditor key={`${draft.id}-${newDraft}`} body={draft.body} onChange={body => edit({ body })} />
        <div className="studio-actions"><button type="submit" className="studio-button" disabled={busy || !waiting || unsaved}><Save size={16} aria-hidden="true" /> {busy ? '반영 중…' : '공개 반영'}</button>
          <button type="button" className="studio-secondary" disabled={!waiting && !drafts.includes(target)} onClick={() => void dropDraft()}>임시저장 버리기</button>
          {draft.id && !waiting && <Link className="studio-secondary" to={postAddress(draft.id)} target="_blank" rel="noreferrer">저장한 글 보기 (새 탭)</Link>}</div>
        {unsaved && <small>임시저장이 끝나면 공개 반영할 수 있어요.</small>}
      </fieldset>
      {current && <fieldset className="studio-asset" disabled={busy}>
        <legend>글 관리</legend>
        <ArtworkField label="대표 이미지" name="postCover" value={current.cover} onChange={cover => void act(() => patch(current, { cover }), '대표 이미지를 바꿨어요.')} />
        <div className="studio-actions">
          {current.trashedAt ? <>
            <button type="button" className="studio-secondary" onClick={() => void act(() => safetyRequest(`posts/${current.id}/restore`, 'POST'), '글을 복구했어요.')}>복구</button>
            <button type="button" className="studio-remove" onClick={() => { if (window.confirm(`‘${current.title}’을(를) 영구 삭제할까요? 되돌릴 수 없어요. 이미지 파일과 다른 글은 지워지지 않아요.`) && window.confirm('정말 영구 삭제할까요?')) void act(() => safetyRequest(`posts/${current.id}/permanent`, 'DELETE', undefined, { 'x-confirm-delete': 'permanent' }), '영구 삭제했어요.', () => closeIf(current.id)); }}><Trash2 size={15} aria-hidden="true" /> 영구 삭제</button>
          </> : <>
            <button type="button" className="studio-secondary" onClick={() => void act(() => patch(current, { status: current.status === 'public' ? 'private' : 'public' }), current.status === 'public' ? '비공개로 바꿨어요. 방문자에게는 보이지 않아요.' : '공개로 바꿨어요.')}>{current.status === 'public' ? <><EyeOff size={15} aria-hidden="true" /> 비공개로 전환</> : <><Eye size={15} aria-hidden="true" /> 공개로 전환</>}</button>
            <button type="button" className="studio-secondary" onClick={() => void act(() => patch(current, { pinned: !current.pinned }), current.pinned ? '고정을 풀었어요.' : '목록 맨 위에 고정했어요.')}><Pin size={15} aria-hidden="true" /> {current.pinned ? '고정 해제' : '상단 고정'}</button>
            <button type="button" className="studio-secondary" onClick={() => void act(() => safetyRequest(`posts/${current.id}/duplicate`, 'POST'), '복제했어요. 복사본은 비공개 상태예요.')}><Copy size={15} aria-hidden="true" /> 복제</button>
            <button type="button" className="studio-remove" onClick={() => { if (window.confirm(`‘${current.title}’을(를) 휴지통으로 옮길까요? 방문자에게는 보이지 않고, 휴지통에서 복구할 수 있어요.`)) void act(() => safetyRequest(`posts/${current.id}`, 'DELETE'), '휴지통으로 옮겼어요.', () => closeIf(current.id)); }}><Trash2 size={15} aria-hidden="true" /> 휴지통으로</button>
          </>}
        </div>
      </fieldset>}
    </form>}
    <Status feedback={feedback} />
  </div>;
}

export function EditorialManager({ section, posts, banners, newPostTick, onDirty, onStatus }: { section: string; posts: Reader<PostSummary[]>; banners: Reader<BannerCollection>; newPostTick: number; onDirty: (value: boolean) => void; onStatus: Report }) {
  const [bannerDirty, setBannerDirty] = useState(false);
  const [postDirty, setPostDirty] = useState(false);
  useEffect(() => { onDirty(bannerDirty || postDirty); }, [bannerDirty, postDirty, onDirty]);
  return <>
    <section id="studio-banners" className="studio-panel studio-stack" aria-labelledby="studio-banners-title" hidden={section !== 'banners'}>
      <h2 id="studio-banners-title">배너 관리{bannerDirty ? ' (저장 안 됨)' : ''}</h2>
      <BannerEditor posts={posts} request={banners} onDirty={setBannerDirty} onStatus={onStatus} />
    </section>
    <section id="studio-posts" className="studio-panel studio-stack" aria-labelledby="studio-posts-title" hidden={section !== 'posts'}>
      <h2 id="studio-posts-title">게시글 관리{postDirty ? ' (저장 안 됨)' : ''}</h2>
      <PostEditor posts={posts} newPostTick={newPostTick} onDirty={setPostDirty} onStatus={onStatus} />
      <Link className="editorial-public" to={bulletinAddress()} target="_blank" rel="noreferrer">공지사항 목록 보기 (새 탭)</Link>
    </section>
  </>;
}
