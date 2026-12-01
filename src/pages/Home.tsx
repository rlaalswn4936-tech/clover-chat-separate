import { ArrowRight, Clover } from 'lucide-react';
import { Link } from 'react-router';
import { CoverUtilities } from './Install';
import { StoryArtwork } from './StoryArtwork';
import { useCharacter } from '../lib/character';
import { preloadChatsPage } from '../lib/story-pages';
import { defaultDisplay } from '../story';
import { bulletinAddress } from '../editorial';
import { useAccount } from '../lib/account';
import '../story.css';

const cloverFrame = 'M105 36 C90 4 57 4 43 36 C10 45 10 83 48 105 C10 127 10 165 43 174 C57 206 90 206 105 174 C119 204 145 205 163 188 L195 201 L183 169 C207 149 195 118 162 105 C200 83 200 45 167 36 C153 4 120 4 105 36 Z';

export default function Home() {
  const account = useAccount();
  const { character, imagesReady, failed, retry } = useCharacter();
  const { coverImage, coverAlt } = character?.display ?? defaultDisplay;
  return <main className="story-shell cover">
    <header className="cover-top">
      <div className="wordmark" translate="no"><Clover size={20} aria-hidden="true" /> Clover Chat</div>
      <nav className="cover-site-nav" aria-label="주요 메뉴"><Link to="/chats" onPointerEnter={preloadChatsPage} onFocus={preloadChatsPage}>채팅 서재</Link><Link to={bulletinAddress()}>공지사항</Link></nav>
      <Link to="/account" className="cover-account">{account.phase === 'member' ? '내 계정' : '로그인 · 내 계정'}</Link>
    </header>
    <section className="cover-title">
      <div className="chapter"><span></span><Clover size={12} aria-hidden="true" /> 첫 번째 이야기<span></span></div>
      <h1>우산 아래</h1>
      <p>비가 내리던 저녁, 낯선 다정함을 만났어요.</p>
    </section>
    <figure className="cover-art">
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
          {imagesReady && <StoryArtwork key={coverImage} src={coverImage} alt={coverAlt} />}
          {failed && <div className="story-artwork-unavailable" role="status">표지 그림을 불러오지 못했어요. <button type="button" onClick={retry}>다시 불러오기</button></div>}
        </div>
      </div>
    </figure>
    <footer className="cover-footer">
      <Link to="/chats" className="primary-link" onPointerEnter={preloadChatsPage} onFocus={preloadChatsPage}><span>대화 시작하기</span><span className="cover-arrow"><ArrowRight size={15} aria-hidden="true" /></span></Link>
      <CoverUtilities />
    </footer>
  </main>;
}
