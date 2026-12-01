import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, FilePenLine, ImagePlus, Plus, Save } from 'lucide-react';
import { Link } from 'react-router';
import { bulletinAddress, maxBanners, maxPosts, maxPostTitle, postAddress, postCategories, type Banner, type BannerCollection, type Post, type PostCategory, type PostSummary } from '../editorial';
import { editorialMessage, editorialRequest, notifyEditorialSaved, useEditorialRead } from '../lib/editorial';
import { ArtworkField } from './StudioArtwork';
import { markdownMarker } from './PostBody';
import { PostBodyEditor } from './PostBodyEditor';
import { useCharacterCatalog } from '../lib/character';

type Section = 'banners' | 'posts';
type Feedback = { text: string; error?: true };
const emptyPost: Pick<Post, 'id' | 'category' | 'title' | 'body'> = { id: '', category: 'notice', title: '', body: markdownMarker };

function Status({ feedback }: { feedback?: Feedback }) {
  return <div className={feedback ? `studio-toast${feedback.error ? ' studio-error' : ''}` : 'sr-only'} role="status">{feedback?.text}</div>;
}

function BannerEditor({ posts, onDirty }: { posts: ReturnType<typeof useEditorialRead<PostSummary[]>>; onDirty: (value: boolean) => void }) {
  const request = useEditorialRead<BannerCollection>('collection');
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
  function add() {
    if (!collection || collection.items.length >= maxBanners) return;
    const item = { id: crypto.randomUUID(), image: '', label: '', title: '', postId: null };
    stage([...collection.items, item]); setSelected(item.id);
  }
  function removeDraft() {
    if (!collection || !banner || banner.id === 'original' || request.data?.items.some(item => item.id === banner.id)) return;
    stage(collection.items.filter(item => item.id !== banner.id)); setSelected('original');
  }
  function reload() {
    if (draft && !window.confirm('저장하지 않은 배너 변경을 모두 버릴까요?')) return;
    setDraft(undefined); setFeedback(undefined); setSelected('original'); onDirty(false); request.retry();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    const incomplete = draft.items.find(item => !item.image.trim() || !item.label.trim() || !item.title.trim());
    if (incomplete) { setSelected(incomplete.id); setFeedback({ text: '모든 배너의 이미지 주소와 문구를 채워 주세요.', error: true }); return; }
    setBusy(true); setFeedback(undefined);
    try {
      const result = await editorialRequest<BannerCollection>('collection', { method: 'PUT', data: draft });
      request.replace(result); setDraft(undefined); onDirty(false); notifyEditorialSaved();
      setFeedback({ text: '배너와 표시 순서를 저장했어요.' });
    } catch (error) { setFeedback({ text: editorialMessage(error), error: true }); }
    finally { setBusy(false); }
  }

  if (!collection) return request.error ? <div className="studio-toast studio-error" role="status">{request.error} <button type="button" className="studio-secondary" onClick={request.retry}>배너 다시 불러오기</button></div> : <p className="studio-toast" role="status">배너를 불러오는 중…</p>;
  return <form onSubmit={save} className="studio-stack">
    <fieldset disabled={busy} className="studio-stack">
      <legend className="sr-only">배너 설정</legend>
      <p className="studio-editorial-help">배너를 최대 {maxBanners}개까지 등록할 수 있어요. 이미지와 문구, 순서를 바꾼 뒤 배너를 저장해 주세요.</p>
      <div className="studio-actions"><button type="button" className="studio-secondary" disabled={collection.items.length >= maxBanners} onClick={add}><Plus size={16} aria-hidden="true" /> 배너 추가</button><button type="button" className="studio-secondary" onClick={reload}>최신 배너 불러오기</button></div>
      <label className="studio-field">편집할 배너<select name="selected-banner" value={selected} onChange={e => { setSelected(e.target.value); setFeedback(undefined); }}>
        {collection.items.map((item, i) => <option key={item.id} value={item.id}>{i + 1}. {item.title || '제목 없는 새 배너'}</option>)}
      </select></label>
      {banner && <fieldset key={banner.id} className="studio-asset">
        <legend>배너 {index + 1} / {collection.items.length}</legend>
        <ArtworkField label="배너 이미지" name="bannerImage" value={banner.image} onChange={image => update({ image })} />
        <label className="studio-field">배너 작은 문구<input name="banner-label" autoComplete="off" maxLength={24} required value={banner.label} onChange={e => update({ label: e.target.value })} /></label>
        <label className="studio-field">배너 제목<input name="banner-title" autoComplete="off" maxLength={36} required value={banner.title} onChange={e => update({ title: e.target.value })} /></label>
        <label className="studio-field">연결할 배너 포스트<select name="linked-post" value={banner.postId ?? ''} onChange={e => update({ postId: e.target.value || null, ...(e.target.value ? {} : { characterId: null }) })}>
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
          {banner.id !== 'original' && !request.data?.items.some(item => item.id === banner.id) && <button type="button" className="studio-remove" onClick={removeDraft}>새 배너 취소</button>}
        </div>
      </fieldset>}
      <button type="submit" className="studio-button" disabled={!draft || busy}><Save size={16} aria-hidden="true" /> {busy ? '저장 중…' : '배너 저장'}</button>
    </fieldset>
    <Status feedback={feedback} />
  </form>;
}

function PostEditor({ posts, onDirty }: { posts: ReturnType<typeof useEditorialRead<PostSummary[]>>; onDirty: (value: boolean) => void }) {
  const [draft, setDraft] = useState<typeof emptyPost>();
  const [newDraft, setNewDraft] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();
  function changed(value: boolean) { setDirty(value); onDirty(value); }
  function canSwitch() { return !dirty || window.confirm('저장하지 않은 글을 버릴까요?'); }
  function start() {
    if (!canSwitch()) return;
    setDraft(emptyPost); setNewDraft(value => value + 1); changed(false); setFeedback(undefined);
  }
  async function choose(id: string) {
    if (!id || busy || !canSwitch()) return;
    setBusy(true); setFeedback(undefined);
    try { setDraft(await editorialRequest<Post>(`posts/${id}`)); changed(false); }
    catch (error) { setFeedback({ text: editorialMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  function edit(fields: Partial<typeof emptyPost>) {
    if (draft) { setDraft({ ...draft, ...fields }); changed(true); setFeedback(undefined); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy || !dirty) return;
    const body = draft.body.startsWith(markdownMarker) ? draft.body.slice(markdownMarker.length) : draft.body;
    if (!body.trim()) { setFeedback({ text: '포스트 본문을 입력해 주세요.', error: true }); return; }
    setBusy(true); setFeedback(undefined);
    try {
      const result = await editorialRequest<Post>(draft.id ? `posts/${draft.id}` : 'posts', { method: draft.id ? 'PUT' : 'POST', data: draft });
      setDraft(result); changed(false); notifyEditorialSaved();
      setFeedback({ text: '포스트를 저장했어요. 선택한 글 종류의 목록에서 볼 수 있어요.' });
    } catch (error) { setFeedback({ text: editorialMessage(error), error: true }); }
    finally { setBusy(false); }
  }
  return <div className="studio-stack">
    <p className="studio-editorial-help">플레이 가이드와 업데이트는 ‘공지사항’, 캐릭터와 세계관 소개는 ‘배너 포스트’로 작성해요.</p>
    <button type="button" className="studio-secondary" disabled={busy || (posts.data?.length ?? 0) >= maxPosts} onClick={start}><Plus size={16} aria-hidden="true" /> 새 포스트 작성</button>
    {posts.error ? <div className="studio-toast studio-error" role="status">{posts.error} <button type="button" className="studio-secondary" onClick={posts.retry}>포스트 다시 불러오기</button></div> : !posts.data ? <p role="status">포스트 목록을 불러오는 중…</p> : posts.data.length > 0 ? <label className="studio-field">편집할 포스트<select name="selected-post" disabled={busy} value={draft?.id && posts.data.some(post => post.id === draft.id) ? draft.id : ''} onChange={e => void choose(e.target.value)}>
      <option value="" disabled>글 선택</option>
      {(['notice', 'banner'] as const).map(category => {
        const entries = posts.data?.filter(post => post.category === category) ?? [];
        return entries.length ? <optgroup key={category} label={postCategories[category]}>{entries.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}</optgroup> : null;
      })}
    </select></label> : <p className="studio-empty">아직 작성한 포스트가 없어요.</p>}
    {draft && <form onSubmit={save}>
      <fieldset className="studio-asset" disabled={busy}>
        <legend>{draft.id ? '포스트 편집' : '새 포스트'}</legend>
        <label className="studio-field">글 종류<select name="post-category" value={draft.category} disabled={Boolean(draft.id)} onChange={e => edit({ category: e.target.value as PostCategory })}><option value="notice">공지사항</option><option value="banner">배너 포스트</option></select></label>
        {draft.id && <p className="studio-editorial-help">기존 배너 연결을 유지하기 위해 글 종류는 저장 후 바꿀 수 없어요.</p>}
        <label className="studio-field">포스트 제목<input name="post-title" autoComplete="off" maxLength={maxPostTitle} required value={draft.title} onChange={e => edit({ title: e.target.value })} /></label>
        <PostBodyEditor key={draft.id || newDraft} body={draft.body} onChange={body => edit({ body })} />
        <div className="studio-actions"><button type="submit" className="studio-button" disabled={busy || !dirty}><Save size={16} aria-hidden="true" /> {busy ? '저장 중…' : '포스트 저장'}</button>
          {draft.id && !dirty && <Link className="studio-secondary" to={postAddress(draft.id)} target="_blank" rel="noreferrer">저장한 글 보기 (새 탭)</Link>}</div>
      </fieldset>
    </form>}
    <Status feedback={feedback} />
  </div>;
}

export function EditorialManager({ onDirty }: { onDirty: (value: boolean) => void }) {
  const [section, setSection] = useState<Section>('banners');
  const [bannerDirty, setBannerDirty] = useState(false);
  const [postDirty, setPostDirty] = useState(false);
  const posts = useEditorialRead<PostSummary[]>('posts');
  useEffect(() => { onDirty(bannerDirty || postDirty); }, [bannerDirty, postDirty, onDirty]);
  return <section id="studio-editorial" className="studio-panel studio-stack" aria-labelledby="studio-editorial-title">
    <h2 id="studio-editorial-title"><ImagePlus size={19} aria-hidden="true" /> 배너와 포스트</h2>
    <div className="studio-actions studio-editorial-switch" role="group" aria-label="편집할 콘텐츠">
      <button type="button" className="studio-secondary" aria-pressed={section === 'banners'} onClick={() => setSection('banners')}><ImagePlus size={16} aria-hidden="true" /> 배너 관리{bannerDirty ? ' (미저장)' : ''}</button>
      <button type="button" className="studio-secondary" aria-pressed={section === 'posts'} onClick={() => setSection('posts')}><FilePenLine size={16} aria-hidden="true" /> 포스트 관리{postDirty ? ' (미저장)' : ''}</button>
    </div>
    <div hidden={section !== 'banners'}><BannerEditor posts={posts} onDirty={setBannerDirty} /></div>
    <div hidden={section !== 'posts'}><PostEditor posts={posts} onDirty={setPostDirty} /></div>
    <Link className="editorial-public" to={bulletinAddress()} target="_blank" rel="noreferrer">공지사항 목록 보기 (새 탭)</Link>
  </section>;
}
