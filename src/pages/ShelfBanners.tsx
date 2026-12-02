import { useEffect, useRef, useState, type MouseEvent, type TouchEvent } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, Pause, Play } from 'lucide-react';
import { Link } from 'react-router';
import { postAddress, type Banner } from '../editorial';
import { useEditorialRead } from '../lib/editorial';
import { StoryArtwork } from './StoryArtwork';
import { folderAddress } from '../lib/rooms';

const motionQuery = '(prefers-reduced-motion: reduce)';
type Slide = { current: number; previous: number | null; direction: 1 | -1 };
const firstSlide: Slide = { current: 0, previous: null, direction: 1 };
function shift(slide: Slide, count: number, direction: 1 | -1): Slide {
  const current = slide.current % count;
  return { previous: current, current: (current + direction + count) % count, direction };
}

function BannerCard({ banner, inactive, onClick }: { banner: Banner; inactive: boolean; onClick: (event: MouseEvent) => void }) {
  const artwork = <><StoryArtwork key={banner.image} src={banner.image} alt="" /><div className="banner-caption"><span><CloudRain size={14} aria-hidden="true" /> {banner.label}</span><h2>{banner.title}</h2>{banner.link && !banner.postId && <span className="banner-open">링크 열기 <ChevronRight size={14} aria-hidden="true" /></span>}{banner.postId && <span className="banner-open">{banner.characterId ? '소개와 채팅 보기' : '포스트 읽기'} <ChevronRight size={14} aria-hidden="true" /></span>}</div></>;
  if (banner.link && !banner.postId && !inactive) return <a className="inbox-episode banner-card" href={banner.link} target="_blank" rel="noopener noreferrer" onClick={onClick}>{artwork}</a>;
  return banner.postId && !inactive ? <Link className="inbox-episode banner-card" to={banner.characterId ? folderAddress(banner.characterId) : postAddress(banner.postId)} onClick={onClick}>{artwork}</Link> : <div className="inbox-episode banner-card">{artwork}</div>;
}

function BannerSlider({ banners }: { banners: Banner[] }) {
  const [slide, setSlide] = useState(firstSlide);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inView, setInView] = useState(false);
  const [touching, setTouching] = useState(false);
  const [shown, setShown] = useState(() => !document.hidden);
  const [reduced, setReduced] = useState(() => window.matchMedia(motionQuery).matches);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const preventClickUntil = useRef(0);
  const count = banners.length;
  const current = slide.current % count;
  const previous = slide.previous === null ? null : slide.previous % count;
  const rotating = count > 1 && !paused && !hovered && !focused && !touching && inView && shown && !reduced;

  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const onMotion = () => setReduced(media.matches);
    const onVisibility = () => setShown(!document.hidden);
    const observer = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)), { threshold: 0.25 });
    if (viewport.current) observer.observe(viewport.current);
    media.addEventListener('change', onMotion);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { observer.disconnect(); media.removeEventListener('change', onMotion); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  useEffect(() => {
    if (!rotating) return;
    const timer = window.setTimeout(() => setSlide(value => shift(value, count, 1)), 3000);
    return () => window.clearTimeout(timer);
  }, [rotating, count, slide]);

  function move(direction: 1 | -1) {
    if (count > 1) setSlide(value => shift(value, count, direction));
  }
  function onTouchEnd(event: TouchEvent) {
    const start = touch.current, end = event.changedTouches[0];
    touch.current = null;
    setTouching(false);
    if (!start || !end || count < 2) return;
    const delta = end.clientX - start.x, vertical = end.clientY - start.y;
    if (Math.abs(delta) < 35 || Math.abs(delta) <= Math.abs(vertical) * 1.2) return;
    preventClickUntil.current = Date.now() + 450;
    move(delta < 0 ? 1 : -1);
  }
  function guardClick(event: MouseEvent) { if (event.detail && preventClickUntil.current > Date.now()) event.preventDefault(); }

  return <section className="banner-carousel" aria-label="채팅 서재 배너">
    <div ref={viewport} className={`banner-viewport ${slide.direction === 1 ? 'banner-forward' : 'banner-backward'}`}
      onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true); }} onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      onTouchStart={event => { const point = event.touches[0]; touch.current = event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null; setTouching(true); }}
      onTouchCancel={() => { touch.current = null; setTouching(false); }} onTouchEnd={onTouchEnd}>
      {previous !== null && previous !== current && <div key={banners[previous].id} className="banner-panel banner-out" inert><BannerCard banner={banners[previous]} inactive onClick={guardClick} /></div>}
      <div key={banners[current].id} className={`banner-panel${previous === null || previous === current ? '' : ' banner-in'}`}><BannerCard banner={banners[current]} inactive={false} onClick={guardClick} /></div>
    </div>
    {count > 1 && <div className="banner-controls">
      <p aria-live={rotating ? 'off' : 'polite'}><span className="sr-only">현재 배너 </span>{current + 1} / {count}</p>
      {!reduced && <button type="button" className="icon-button" aria-label={paused ? '배너 자동 넘김 재생' : '배너 자동 넘김 정지'} onClick={() => setPaused(value => !value)}>{paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}</button>}
      <button type="button" className="icon-button" aria-label="이전 배너" onClick={() => move(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
      <button type="button" className="icon-button" aria-label="다음 배너" onClick={() => move(1)}><ChevronRight size={19} aria-hidden="true" /></button>
    </div>}
  </section>;
}

export function ShelfBanners({ limit }: { limit?: number } = {}) {
  const { data, error, retry } = useEditorialRead<Banner[]>('banners');
  if (error) return <div className="room-empty" role="status">배너를 불러오지 못했어요. <button className="studio-secondary" type="button" onClick={retry}>다시 불러오기</button></div>;
  if (!data) return <div className="inbox-episode banner-placeholder" role="status">배너를 불러오는 중…</div>;
  const shown = limit ? data.slice(0, limit) : data;
  return shown.length ? <BannerSlider banners={shown} /> : null;
}
