import { ArrowUpRight, ChevronLeft, Clover, Megaphone } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { bulletinAddress, isPostCategory, postAddress, postCategories, type Post, type PostCategory, type PostSummary } from '../editorial';
import { useEditorialRead } from '../lib/editorial';
import { PostBody } from './PostBody';

const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });

function NoticeHeader({ to, label }: { to: string; label: string }) {
  return <header className="messenger-bar"><Link className="icon-button" to={to} aria-label={label}><ChevronLeft aria-hidden="true" /></Link><span className="wordmark" translate="no"><Clover size={17} aria-hidden="true" /> Clover Chat</span></header>;
}

export function NoticeList() {
  const [params] = useSearchParams();
  const value = params.get('category');
  const category = isPostCategory(value) ? value : 'notice';
  const { data, error, retry } = useEditorialRead<PostSummary[]>(`posts?category=${category}`);
  return <main className="story-shell inbox bulletin">
    <NoticeHeader to="/chats" label="채팅 서재로" />
    <section className="inbox-content bulletin-content">
      <div className="studio-title"><span className="studio-emblem"><Megaphone size={21} aria-hidden="true" /></span><h1>소식과 이야기</h1><p>플레이 가이드와 새 소식, 캐릭터 이야기를 읽어요.</p></div>
      <nav className="bulletin-categories" aria-label="글 종류">
        {(['notice', 'banner'] as const).map(item => <Link key={item} to={bulletinAddress(item)} aria-current={item === category ? 'page' : undefined}>{postCategories[item]}</Link>)}
      </nav>
      {error ? <div className="room-empty" role="status">{error} <button className="studio-secondary" type="button" onClick={retry}>다시 불러오기</button></div>
        : !data ? <p className="room-empty" role="status">글을 불러오는 중…</p>
        : !data.length ? <p className="room-empty">{category === 'notice' ? '아직 등록된 공지사항이 없어요.' : '아직 등록된 배너 포스트가 없어요.'}</p>
        : <ul className="bulletin-list">{data.map(post => <li key={post.id}><Link to={postAddress(post.id)}>
          <span><strong>{post.title}</strong><time dateTime={post.updatedAt}>{dateFormat.format(new Date(post.updatedAt))}</time></span><ArrowUpRight size={17} aria-hidden="true" />
        </Link></li>)}</ul>}
    </section>
  </main>;
}

export function NoticePost() {
  const { postId } = useParams();
  const { data, error, missing, retry } = useEditorialRead<Post>(`posts/${encodeURIComponent(postId ?? '')}`);
  const back: PostCategory = data?.category ?? 'notice';
  return <main className="story-shell inbox bulletin">
    <NoticeHeader to={bulletinAddress(back)} label="글 목록으로" />
    <div className="inbox-content bulletin-content">
      {error ? <section className="bulletin-sheet"><h1>{missing ? '글을 찾을 수 없어요' : '글을 열지 못했어요'}</h1>{!missing && <p>{error} <button className="studio-secondary" type="button" onClick={retry}>다시 불러오기</button></p>}</section>
        : !data ? <p className="room-empty" role="status">글을 불러오는 중…</p>
        : <article className="bulletin-sheet">
          <p className="bulletin-kind">{postCategories[data.category]}</p>
          <h1>{data.title}</h1>
          <time dateTime={data.updatedAt}>{dateFormat.format(new Date(data.updatedAt))}</time>
          <div className="bulletin-body"><PostBody body={data.body} /></div>
        </article>}
      <nav className="studio-actions bulletin-back" aria-label="돌아가기"><Link className="studio-secondary" to={bulletinAddress(back)}>목록으로</Link><Link className="studio-secondary" to="/chats">채팅 서재로</Link></nav>
    </div>
  </main>;
}
