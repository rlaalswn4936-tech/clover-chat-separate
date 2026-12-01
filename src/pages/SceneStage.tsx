import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clover } from 'lucide-react';
import { imageAddress, openingBackground, storyParts, type SceneArtwork, type StoryReply, type StoryTurn } from '../story';
import './scene-stage.css';

type Step = { beat: string; page: number };

function Scenery({ background }: { background: NonNullable<SceneArtwork['background']> }) {
  const [failed, setFailed] = useState(false);
  return !failed && <img className="scene-backdrop" src={background.url} alt={background.alt} width="1216" height="618" fetchPriority="high" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function Standing({ variant, defaultArt, avatar, name }: { variant?: SceneArtwork['standing']; defaultArt?: SceneArtwork['standing']; avatar?: string; name: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const art = [variant, defaultArt, avatar ? { url: avatar, alt: `${name}의 프로필` } : undefined].find(item => item && imageAddress(item.url) && !failed.includes(item.url));
  return <div className="scene-figure">
    {art ? <img key={art.url} className={art === variant || art === defaultArt ? 'scene-standing' : 'scene-portrait'} src={art.url} alt={art.alt} width="360" height="360" referrerPolicy="no-referrer" onError={() => setFailed(current => [...current, art.url])} />
      : <Clover className="scene-placeholder" size={76} strokeWidth={1} aria-hidden="true" />}
  </div>;
}

export const SceneStage = memo(function SceneStage({ name, avatar, artwork, original, opening, turns, step, onStep, pending, loading, retry }: {
  name: string; avatar?: string; artwork?: SceneArtwork; original: boolean; opening: StoryReply; turns: StoryTurn[];
  step?: Step; onStep: (step: Step) => void; pending: boolean; loading: boolean; retry?: () => void;
}) {
  const beat = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      const { id, reply } = turns[i];
      const parts = storyParts(reply);
      if (parts.length) return { id, reply, parts };
    }
    return { id: 'opening', reply: opening, parts: opening.parts ?? storyParts(opening).reverse() };
  }, [opening, turns]);
  const index = step?.beat === beat.id ? Math.min(step.page, Math.max(0, beat.parts.length - 1)) : 0;
  const part = beat.parts[index];
  const background = artwork?.background ?? (original && avatar !== undefined ? openingBackground : undefined);
  const textBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (textBox.current) textBox.current.scrollTop = 0; }, [beat.id, index]);
  function move(delta: number) {
    const page = index + delta;
    if (page >= 0 && page < beat.parts.length) onStep({ beat: beat.id, page });
  }

  return <section id="conversation" className="scene-stage" aria-label="이야기 장면" tabIndex={-1}>
    <div className="scene-set">
      {background && <Scenery key={background.url} background={background} />}
      <div className="scene-light" aria-hidden="true" />
      <span className="scene-slate"><Clover size={14} aria-hidden="true" />{original ? '우산 아래' : '이야기 장면'}</span>
      {!loading && !retry && <Standing key={JSON.stringify([beat.reply.standing?.url, artwork?.standing?.url, avatar])} variant={beat.reply.standing} defaultArt={artwork?.standing} avatar={avatar} name={name} />}
    </div>
    <div className="scene-dialogue-wrap">
      <div className="scene-nameplate"><Clover size={15} aria-hidden="true" />{name}</div>
      <div className="scene-dialogue">
        <div className="scene-text" ref={textBox} tabIndex={0} role="region" aria-label="장면 대화" aria-live="polite" aria-atomic="true">
          {retry ? <p>캐릭터 정보를 불러오지 못했어요. <button type="button" className="studio-secondary" onClick={retry}>다시 불러오기</button></p>
            : loading ? <p>캐릭터를 불러오는 중…</p>
            : part ? <><span className="scene-kind">{part.kind === 'scene' ? '지문' : '대사'}</span><p>{part.text}</p></>
            : <p>메시지를 보내 이야기를 시작해 보세요.</p>}
        </div>
        <div className="scene-controls">
          <span role="status">{pending ? '답장을 기다리고 있어요…' : part ? `${index + 1} / ${beat.parts.length}` : ''}</span>
          {beat.parts.length > 0 && !loading && !retry && <div className="scene-pages">
            <button type="button" aria-label="이전 장면 문장" aria-disabled={index === 0} onClick={() => move(-1)}><ChevronLeft size={17} aria-hidden="true" /></button>
            <button type="button" aria-disabled={index + 1 >= beat.parts.length} onClick={() => move(1)}>다음<ChevronRight size={17} aria-hidden="true" /></button>
          </div>}
        </div>
      </div>
    </div>
  </section>;
});
