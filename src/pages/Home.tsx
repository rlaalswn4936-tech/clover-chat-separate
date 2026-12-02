import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowRight, Clover } from 'lucide-react';
import { Link } from 'react-router';
import { CoverUtilities } from './Install';
import { StoryArtwork } from './StoryArtwork';
import { useCharacter } from '../lib/character';
import { preloadChatsPage } from '../lib/story-pages';
import { defaultDisplay, imageAddress } from '../story';
import { bulletinAddress, postAddress, type PostSummary } from '../editorial';
import { useEditorialRead } from '../lib/editorial';
import { useCharacterCatalog } from '../lib/character';
import { folderAddress } from '../lib/rooms';
import { ShelfBanners } from './ShelfBanners';
import { onColor, type HomeLayout, type SectionId } from '../home-layout';
import { useHomeLayout } from '../lib/home-layout';
import { useAccount } from '../lib/account';
import '../story.css';

const cloverFrame = 'M105 36 C90 4 57 4 43 36 C10 45 10 83 48 105 C10 127 10 165 43 174 C57 206 90 206 105 174 C119 204 145 205 163 188 L195 201 L183 169 C207 149 195 118 162 105 C200 83 200 45 167 36 C153 4 120 4 105 36 Z';

const dateFormat = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

function themeStyle(theme: HomeLayout['theme']) {
  const style: Record<string, string> = { '--home-w': `${theme.width}px`, '--home-gap': `${theme.gap}px`, '--home-radius': `${theme.radius}px` };
  if (theme.background) style['--home-bg'] = theme.background;
  if (theme.accent) { style['--clover'] = theme.accent; style['--berry'] = theme.accent; style['--clover-deep'] = `color-mix(in srgb, ${theme.accent} 80%, black)`; style['--home-on-accent'] = onColor(theme.accent); }
  if (theme.ink) { style['--plum'] = theme.ink; style['--muted-plum'] = theme.ink; style['--home-ink'] = theme.ink; }
  return style as CSSProperties;
}

function Wrap({ id, block, order, children }: { id: string; block: HomeLayout['banners']; order: number; children: React.ReactNode }) {
  return <section className="home-block" style={{ order }} aria-label={block.title || undefined} data-block={id}>{block.title && <h2>{block.title}</h2>}{children}</section>;
}

function NoticeBlock({ block, order }: { block: HomeLayout['notices']; order: number }) {
  const { data } = useEditorialRead<PostSummary[]>('posts?category=notice');
  if (!data?.length) return null;
  return <Wrap id="notices" block={block} order={order}><ul className="home-list">{data.slice(0, block.count).map(post => <li key={post.id}><Link to={postAddress(post.id)}><strong>{post.title}</strong><time dateTime={post.updatedAt}>{dateFormat.format(new Date(post.updatedAt))}</time></Link></li>)}</ul></Wrap>;
}

function CharacterBlock({ block, order }: { block: HomeLayout['characters']; order: number }) {
  const { data } = useCharacterCatalog();
  if (!data?.length) return null;
  return <Wrap id="characters" block={block} order={order}><ul className="home-characters">{data.slice(0, block.count).map(item => {
    const address = item.avatar ? imageAddress(item.avatar.trim()) : '';
    return <li key={item.id}><Link to={folderAddress(item.id)}>
      {address ? <img src={address} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="home-char-empty" aria-hidden="true"><Clover size={26} /></span>}
      <strong>{item.name}</strong></Link></li>;
  })}</ul></Wrap>;
}

function BannerBlock({ block, order }: { block: HomeLayout['banners']; order: number }) {
  const { data } = useEditorialRead<unknown[]>('banners');
  if (!data?.length) return null;
  return <Wrap id="banners" block={block} order={order}><ShelfBanners limit={block.count} /></Wrap>;
}

function Block({ id, layout, order }: { id: Exclude<SectionId, 'cover'>; layout: HomeLayout; order: number }) {
  const block = layout[id];
  if (!block.visible) return null;
  return id === 'banners' ? <BannerBlock block={layout.banners} order={order} /> : id === 'notices' ? <NoticeBlock block={layout.notices} order={order} /> : <CharacterBlock block={layout.characters} order={order} />;
}

export function HomeView({ layout, coverImage, coverAlt, ready, failed, retry }: { layout: HomeLayout; coverImage: string; coverAlt: string; ready: boolean; failed: boolean; retry: () => void }) {
  const account = useAccount();
  const { cover, text, theme } = layout;
  const rank = (id: SectionId) => layout.order.indexOf(id);
  return <div className="home-root" data-home-theme data-bg={theme.background ? '' : undefined} data-accent={theme.accent ? '' : undefined} data-ink={theme.ink ? '' : undefined}
    data-hfont={theme.headingFont} data-bfont={theme.bodyFont} data-border={theme.border} data-button={theme.button} style={themeStyle(theme)}>
    {cover.visible ? <main className="story-shell cover" style={{ order: rank('cover') }}>
      <header className="cover-top">
        <div className="wordmark" translate="no"><Clover size={20} aria-hidden="true" /> Clover Chat</div>
        {cover.nav && <nav className="cover-site-nav" aria-label="주요 메뉴"><Link to="/chats" onPointerEnter={preloadChatsPage} onFocus={preloadChatsPage}>채팅 서재</Link><Link to={bulletinAddress()}>공지사항</Link></nav>}
        <Link to="/account" className="cover-account">{account.phase === 'member' ? '내 계정' : '로그인 · 내 계정'}</Link>
      </header>
      {cover.title && <section className="cover-title">
        {text.chapter && <div className="chapter"><span></span><Clover size={12} aria-hidden="true" /> {text.chapter}<span></span></div>}
        <h1>{text.title}</h1>
        {text.tagline && <p>{text.tagline}</p>}
      </section>}
      {cover.art && <figure className="cover-art">
        <div className="cover-clover">
          <svg className="cover-clover-outline" viewBox="0 0 210 210" aria-hidden="true" focusable="false">
            <defs>
              <path id="cover-clover-shape" d={cloverFrame} />
              <clipPath id="cover-clover-clip" clipPathUnits="objectBoundingBox">
                <use href="#cover-clover-shape" transform="scale(.004761904762)" />
              </clipPath>
            </defs>
            <use href="#cover-clover-shape" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="cover-clover-image">
            {ready && <StoryArtwork key={coverImage} src={coverImage} alt={coverAlt} />}
            {failed && <div className="story-artwork-unavailable" role="status">표지 그림을 불러오지 못했어요. <button type="button" onClick={retry}>다시 불러오기</button></div>}
          </div>
        </div>
      </figure>}
      <footer className="cover-footer">
        {cover.start && <Link to="/chats" className="primary-link" onPointerEnter={preloadChatsPage} onFocus={preloadChatsPage}><span>대화 시작하기</span><span className="cover-arrow"><ArrowRight size={15} aria-hidden="true" /></span></Link>}
        <CoverUtilities />
      </footer>
    </main> : <header className="home-lite" style={{ order: rank('cover') }}>
      <div className="wordmark" translate="no"><Clover size={20} aria-hidden="true" /> Clover Chat</div>
      <Link to="/chats" className="cover-account">채팅 서재</Link>
      <Link to="/account" className="cover-account">{account.phase === 'member' ? '내 계정' : '로그인 · 내 계정'}</Link>
    </header>}
    {(['banners', 'notices', 'characters'] as const).map(id => <Block key={id} id={id} layout={layout} order={rank(id)} />)}
  </div>;
}

export default function Home() {
  const saved = useHomeLayout();
  const { character, imagesReady, failed, retry } = useCharacter();
  const [override, setOverride] = useState<{ layout: HomeLayout; coverImage?: string; coverAlt?: string }>();
  const embedded = window.parent !== window && new URLSearchParams(window.location.search).has('homepreview');
  useEffect(() => {
    if (!embedded) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data as { type?: string; layout?: unknown; coverImage?: unknown; coverAlt?: unknown } | null;
      if (data?.type !== 'clover-home-preview') return;
      void import('../home-layout').then(({ sanitizeLayout }) => setOverride({ layout: sanitizeLayout(data.layout), coverImage: typeof data.coverImage === 'string' ? data.coverImage : undefined, coverAlt: typeof data.coverAlt === 'string' ? data.coverAlt : undefined }));
    };
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: 'clover-home-ready' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, [embedded]);
  const display = character?.display ?? defaultDisplay;
  const view = <HomeView layout={override?.layout ?? saved} coverImage={override?.coverImage || display.coverImage} coverAlt={override?.coverAlt || display.coverAlt}
    ready={imagesReady || Boolean(override?.coverImage)} failed={failed} retry={retry} />;
  return embedded ? <div onClickCapture={event => { if ((event.target as HTMLElement).closest('a,button')) { event.preventDefault(); } }}>{view}</div> : view;
}
