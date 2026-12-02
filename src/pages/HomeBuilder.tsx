import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, Save } from 'lucide-react';
import {
  borders, buttonStyles, defaultLayout, defaultTheme, fonts, isHex, maxText, presets, describeLayoutDiff, sanitizeLayout, sectionLabels, themePresets,
  type BorderId, type ButtonStyle, type FontId, type HomeLayout, type SectionId,
} from '../home-layout';
import { notifyHomeSaved } from '../lib/home-layout';
import { clearLocal, readLocal, safetyMessage, safetyRequest, useAutosave } from '../lib/safety';

type HomeState = { published: unknown; draft: unknown | null; draftAt: string | null };

export function useHomeBuilder(enabled: boolean) {
  const [layout, setLayout] = useState<HomeLayout>(defaultLayout);
  const [published, setPublished] = useState<HomeLayout>(defaultLayout);
  const [loaded, setLoaded] = useState(false);
  const [edited, setEdited] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState<HomeLayout>();
  const [reloadKey, setReloadKey] = useState(0);
  const base = useRef<HomeLayout>(defaultLayout);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void safetyRequest<HomeState>('home').then(data => {
      if (!active) return;
      const pub = sanitizeLayout(data.published), draft = data.draft ? sanitizeLayout(data.draft) : null;
      const local = readLocal<HomeLayout>('home');
      const start = local ? sanitizeLayout(local) : draft ?? pub;
      base.current = draft ?? pub;
      setPublished(pub); setHasDraft(Boolean(draft)); setLayout(start); setEdited(Boolean(local)); setLoaded(true);
      if (local) setNotice('저장되지 못한 편집 내용을 이 브라우저에서 복구했어요. 잠시 뒤 자동으로 임시저장돼요.');
    }).catch(() => { if (active) setError('홈 설정을 불러오지 못했어요. 새로고침해 주세요.'); });
    return () => { active = false; };
  }, [enabled, reloadKey]);
  const auto = useAutosave<HomeLayout>({
    id: 'home', value: layout, active: loaded && edited,
    save: async value => { await safetyRequest('home/draft', 'PUT', value); base.current = value; setHasDraft(true); setEdited(false); },
  });
  const edit = useCallback((next: HomeLayout, remember = false) => {
    if (remember) setUndo(layout);
    setLayout(next); setEdited(true); setError(''); setNotice('');
  }, [layout]);
  const unsaved = edited || auto.state === 'pending' || auto.state === 'saving' || auto.state === 'error';
  const publishable = hasDraft && !unsaved && JSON.stringify(base.current) !== JSON.stringify(published);
  const diff = describeLayoutDiff(published, layout);
  const publish = useCallback(async () => {
    if (busy || !loaded) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (unsaved) { await safetyRequest('home/draft', 'PUT', layout); base.current = layout; setEdited(false); clearLocal('home'); }
      const result = await safetyRequest<{ layout: unknown }>('home/publish', 'POST');
      const next = sanitizeLayout(result.layout);
      setPublished(next); base.current = next; setHasDraft(false); setLayout(next); setUndo(undefined); setEdited(false); auto.reset(); notifyHomeSaved();
      setNotice('공개 홈페이지에 반영했어요.');
    } catch (e) { setError(`${safetyMessage(e)} 공개 홈페이지는 바뀌지 않았어요.`); }
    finally { setBusy(false); }
  }, [busy, loaded, unsaved, layout, auto]);
  const discard = useCallback(async () => {
    setBusy(true); setError('');
    try {
      await safetyRequest('home/draft', 'DELETE');
      base.current = published; setLayout(published); setHasDraft(false); setEdited(false); setUndo(undefined); auto.reset(); setNotice('임시저장본을 버리고 공개 중인 설정으로 돌아갔어요.');
    } catch (e) { setError(safetyMessage(e)); }
    finally { setBusy(false); }
  }, [published, auto]);
  const revert = useCallback(() => { setLayout(base.current); setEdited(false); setUndo(undefined); setError(''); auto.reset(); }, [auto]);
  const state = busy || auto.state === 'saving' ? 'saving' : error || auto.state === 'error' ? 'error' : unsaved ? 'dirty' : publishable ? 'waiting' : 'saved';
  return {
    layout, loaded, dirty: unsaved, saving: busy || auto.state === 'saving', error: error || (auto.state === 'error' ? auto.message : ''), notice, state, hasDraft, publishable, diff, savedAt: auto.savedAt,
    edit, publish, discard, revert, retry: auto.retry, undo, restore: () => { if (undo) { setLayout(undo); setUndo(undefined); setEdited(true); } }, reload: () => setReloadKey(key => key + 1),
  };
}
export type HomeBuilder = ReturnType<typeof useHomeBuilder>;

const sizes = [{ id: 'pc', label: 'PC', width: 1280 }, { id: 'tablet', label: '태블릿', width: 768 }, { id: 'mobile', label: '모바일', width: 390 }] as const;

export function HomePreview({ layout, coverImage, coverAlt }: { layout: HomeLayout; coverImage: string; coverAlt: string }) {
  const [size, setSize] = useState<typeof sizes[number]>(sizes[0]);
  const [box, setBox] = useState(400);
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const latest = useRef({ layout, coverImage, coverAlt });
  latest.current = { layout, coverImage, coverAlt };
  const send = useCallback(() => frame.current?.contentWindow?.postMessage({ type: 'clover-home-preview', ...latest.current }, window.location.origin), []);
  useEffect(() => { send(); }, [layout, coverImage, coverAlt, send]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => { if (event.origin === window.location.origin && event.source === frame.current?.contentWindow && event.data?.type === 'clover-home-ready') send(); };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [send]);
  useEffect(() => {
    if (!wrap.current) return;
    const observer = new ResizeObserver(([entry]) => setBox(entry.contentRect.width));
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);
  const scale = Math.max(0.1, Math.min(1, box / size.width));
  const height = 620;
  return <aside className="hb-preview" aria-label="홈페이지 미리보기">
    <div className="char-preview-bar" role="group" aria-label="화면 크기">
      {sizes.map(item => <button key={item.id} type="button" aria-pressed={size.id === item.id} onClick={() => setSize(item)}>{item.label} {item.width}px</button>)}
    </div>
    <div ref={wrap} className="hb-frame-wrap" style={{ height }}>
      <iframe ref={frame} title="홈페이지 미리보기" src="/?homepreview=1" onLoad={send} style={{ width: size.width, height: height / scale, transform: `scale(${scale})` }} />
    </div>
    <p className="studio-count">공개 홈과 같은 화면이에요. 저장하기 전 내용도 보여 주며, 저장 전에는 공개 화면이 바뀌지 않아요. 미리보기 안의 링크는 눌러도 이동하지 않아요.</p>
  </aside>;
}

export function HomeSplit({ children, preview }: { children: React.ReactNode; preview: React.ReactNode }) {
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  return <div className="studio-stack">
    <div className="char-panes hb-panes" role="tablist" aria-label="편집과 미리보기">
      <button type="button" role="tab" aria-selected={pane === 'edit'} onClick={() => setPane('edit')}>편집</button>
      <button type="button" role="tab" aria-selected={pane === 'preview'} onClick={() => setPane('preview')}>미리보기</button>
    </div>
    <div className="hb-split" data-pane={pane}><div className="hb-edit studio-stack">{children}</div>{preview}</div>
  </div>;
}

function ColorField({ label, value, fallback, onChange }: { label: string; value: string; fallback: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const bad = text !== '' && !isHex(text);
  return <div className="studio-field hb-color"><span>{label}</span>
    <div className="hb-color-row">
      <input type="color" aria-label={`${label} 색상 선택`} value={isHex(value) ? value : fallback} onChange={e => onChange(e.target.value)} />
      <input type="text" aria-label={`${label} HEX 코드`} aria-invalid={bad} inputMode="text" maxLength={7} placeholder="기본값" autoComplete="off" spellCheck={false} value={text}
        onChange={e => { const next = e.target.value.trim(); setText(next); if (next === '' || isHex(next)) onChange(next.toLowerCase()); }} />
      {value && <button type="button" className="studio-secondary" onClick={() => onChange('')}>기본값</button>}
    </div>
    {bad && <small className="studio-error">#과 숫자·영문 6자리로 적어 주세요. 예: #1f5f99</small>}
  </div>;
}

function SaveBar({ hb }: { hb: HomeBuilder }) {
  const reset = () => { if (window.confirm('홈 구성과 디자인을 처음 상태로 되돌릴까요? 공개 반영하기 전까지 공개 화면은 바뀌지 않아요. 게시글, 캐릭터, 배너, 이미지는 그대로예요.')) hb.edit(defaultLayout, true); };
  const publish = () => {
    if (!hb.diff.length) { window.alert('공개 중인 설정과 다른 점이 없어요.'); return; }
    if (window.confirm(`공개 홈페이지에 반영할까요?\n\n바뀌는 내용\n- ${hb.diff.join('\n- ')}`)) void hb.publish();
  };
  const discard = () => { if (window.confirm('임시저장본을 버리고 공개 중인 설정으로 돌아갈까요? 공개 화면은 바뀌지 않아요.')) void hb.discard(); };
  const label = { saving: '저장 중…', error: '저장 실패', dirty: '저장 안 된 변경이 있어요', waiting: '임시저장됨 · 공개 반영 대기', saved: '공개 중인 설정과 같아요' }[hb.state];
  return <div className="studio-panel studio-stack hb-save">
    {hb.error && <p className="studio-toast studio-error" role="alert">{hb.error}</p>}
    {hb.notice && <p className="studio-toast" role="status">{hb.notice}</p>}
    <p role="status"><strong>{label}</strong>{hb.savedAt && hb.state !== 'saved' ? ` (${hb.savedAt.toLocaleTimeString('ko-KR')} 임시저장)` : ''}<br /><small>편집 내용은 자동으로 임시저장돼요. 공개 홈페이지는 ‘공개 반영’을 누를 때만 바뀌어요.</small></p>
    <div className="studio-actions">
      <button type="button" className="studio-button" disabled={!hb.loaded || hb.saving || !hb.diff.length} onClick={publish}><Save size={16} aria-hidden="true" /> 공개 반영{hb.diff.length ? ` (${hb.diff.length}곳 변경)` : ''}</button>
      {hb.state === 'error' && <button type="button" className="studio-secondary" onClick={() => void hb.retry()}>다시 저장</button>}
      <button type="button" className="studio-secondary" disabled={!hb.dirty || hb.saving} onClick={hb.revert}>마지막 저장 상태로</button>
      <button type="button" className="studio-secondary" disabled={!hb.hasDraft || hb.saving} onClick={discard}>임시저장 버리기</button>
      <button type="button" className="studio-secondary" disabled={!hb.loaded || hb.saving} onClick={reset}><RotateCcw size={15} aria-hidden="true" /> 초기화</button>
    </div>
  </div>;
}

export function HomeLayoutPanel({ hb }: { hb: HomeBuilder }) {
  const { layout, edit } = hb;
  const move = (id: SectionId, step: -1 | 1) => {
    const order = [...layout.order], at = order.indexOf(id), to = at + step;
    if (to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to], order[at]];
    edit({ ...layout, order });
  };
  const applyPreset = (preset: typeof presets[number]) => {
    if (window.confirm(`'${preset.label}'을 적용할까요? 섹션 배치와 표시만 바뀌고 게시글·캐릭터·배너·이미지와 디자인은 그대로예요. 직전 상태로 되돌릴 수 있어요.`)) edit(preset.apply(layout), true);
  };
  const setCover = (key: keyof HomeLayout['cover'], value: boolean) => edit({ ...layout, cover: { ...layout.cover, [key]: value } });
  const setBlock = (id: 'banners' | 'notices' | 'characters', patch: Partial<HomeLayout['banners']>) => edit({ ...layout, [id]: { ...layout[id], ...patch } });
  const coverParts = [['nav', '상단 메뉴'], ['title', '제목 문구'], ['art', '표지 그림'], ['start', '대화 시작 버튼']] as const;
  return <div className="studio-stack">
    <section className="studio-panel studio-stack" aria-labelledby="hb-presets">
      <h2 id="hb-presets">레이아웃 프리셋</h2>
      <div className="hb-presets">{presets.map(item => <button key={item.id} type="button" className="studio-secondary" disabled={!hb.loaded} onClick={() => applyPreset(item)}><strong>{item.label}</strong><small>{item.hint}</small></button>)}</div>
      {hb.undo && <button type="button" className="studio-secondary" onClick={hb.restore}><RotateCcw size={15} aria-hidden="true" /> 적용 전으로 되돌리기</button>}
    </section>
    <section className="studio-panel studio-stack" aria-labelledby="hb-sections">
      <h2 id="hb-sections">섹션 구성과 순서</h2>
      <p>숨기거나 순서를 바꿔도 게시글·캐릭터·배너 같은 원본은 지워지지 않아요. 표지 안의 구성(메뉴·제목·그림·버튼)은 표지 안에서 정해진 자리에 보여요.</p>
      <ol className="hb-sections">{layout.order.map((id, index) => {
        const visible = id === 'cover' ? layout.cover.visible : layout[id].visible;
        return <li key={id} className="hb-section" data-visible={visible}>
          <div className="hb-section-head">
            <strong>{sectionLabels[id]}</strong>
            <div className="hb-move">
              <button type="button" className="studio-secondary" aria-label={`${sectionLabels[id]} 위로`} disabled={index === 0} onClick={() => move(id, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
              <button type="button" className="studio-secondary" aria-label={`${sectionLabels[id]} 아래로`} disabled={index === layout.order.length - 1} onClick={() => move(id, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
              <button type="button" className="studio-secondary" aria-pressed={visible} onClick={() => id === 'cover' ? setCover('visible', !visible) : setBlock(id, { visible: !visible })}>{visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />} {visible ? '표시 중' : '숨김'}</button>
            </div>
          </div>
          {id === 'cover' ? <div className="hb-parts">{coverParts.map(([key, label]) => <label key={key} className="char-check"><input type="checkbox" checked={layout.cover[key]} onChange={e => setCover(key, e.target.checked)} /><span><strong>{label}</strong></span></label>)}</div>
            : <div className="hb-fields">
              <label className="studio-field">섹션 제목<input maxLength={maxText.section} autoComplete="off" value={layout[id].title} onChange={e => setBlock(id, { title: e.target.value })} /></label>
              <label className="studio-field">표시 개수 · {layout[id].count}개<input type="range" min={1} max={12} value={layout[id].count} onChange={e => setBlock(id, { count: Number(e.target.value) })} /></label>
              <small>{id === 'banners' ? '배너 관리에 등록된 배너를 순서대로 보여 줘요.' : id === 'notices' ? '최신 공지사항부터 보여 줘요.' : '채팅 서재의 캐릭터를 등록순으로 보여 줘요.'}</small>
            </div>}
        </li>;
      })}</ol>
    </section>
    <SaveBar hb={hb} />
  </div>;
}

export function CoverTextFields({ hb }: { hb: HomeBuilder }) {
  const { layout, edit } = hb;
  const set = (key: keyof HomeLayout['text'], value: string) => edit({ ...layout, text: { ...layout.text, [key]: value } });
  return <fieldset className="studio-panel studio-stack" disabled={!hb.loaded}>
    <h2>표지 문구</h2>
    <p>홈 표지에 보이는 문구예요. 홈에는 프로필 영역이 따로 없고, 캐릭터 프로필은 캐릭터 관리에서 바꿔요.</p>
    <label className="studio-field">작은 머리글 (비우면 숨김)<input maxLength={maxText.chapter} autoComplete="off" value={layout.text.chapter} onChange={e => set('chapter', e.target.value)} /></label>
    <label className="studio-field">홈 제목<input maxLength={maxText.title} autoComplete="off" value={layout.text.title} onChange={e => set('title', e.target.value)} /></label>
    <label className="studio-field">소개 문구 (비우면 숨김)<textarea rows={2} maxLength={maxText.tagline} value={layout.text.tagline} onChange={e => set('tagline', e.target.value)} /></label>
    <SaveBar hb={hb} />
  </fieldset>;
}

export function HomeThemePanel({ hb }: { hb: HomeBuilder }) {
  const { layout, edit } = hb;
  const t = layout.theme;
  const set = (patch: Partial<HomeLayout['theme']>) => edit({ ...layout, theme: { ...t, ...patch } });
  return <div className="studio-stack">
    <section className="studio-panel studio-stack" aria-labelledby="hb-theme">
      <h2 id="hb-theme">테마 프리셋</h2>
      <div className="hb-presets">{themePresets.map(item => <button key={item.id} type="button" className="studio-secondary" onClick={() => { if (window.confirm(`'${item.label}' 색을 적용할까요?`)) { edit({ ...layout, theme: { ...t, ...item.theme } }, true); } }}>
        <strong>{item.label}</strong><span className="hb-swatch" aria-hidden="true">{[item.theme.background || '#f1f3e9', item.theme.accent || '#184b38', item.theme.ink || '#233c30'].map(c => <i key={c} style={{ background: c }} />)}</span></button>)}</div>
      {hb.undo && <button type="button" className="studio-secondary" onClick={hb.restore}><RotateCcw size={15} aria-hidden="true" /> 적용 전으로 되돌리기</button>}
    </section>
    <section className="studio-panel studio-stack" aria-labelledby="hb-colors">
      <h2 id="hb-colors">색상</h2>
      <ColorField label="배경색" value={t.background} fallback="#f1f3e9" onChange={background => set({ background })} />
      <ColorField label="강조색" value={t.accent} fallback="#184b38" onChange={accent => set({ accent })} />
      <ColorField label="글자색" value={t.ink} fallback="#233c30" onChange={ink => set({ ink })} />
      <p className="studio-count">비워 두면 기본 연녹색을 써요. 글자색과 배경색의 대비가 충분한지 미리보기에서 확인해 주세요.</p>
    </section>
    <section className="studio-panel studio-stack" aria-labelledby="hb-shape">
      <h2 id="hb-shape">글꼴과 모양</h2>
      <label className="studio-field">제목 글꼴<select value={t.headingFont} onChange={e => set({ headingFont: e.target.value as FontId })}>{Object.entries(fonts).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="studio-field">본문 글꼴<select value={t.bodyFont} onChange={e => set({ bodyFont: e.target.value as FontId })}>{Object.entries(fonts).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="studio-field">콘텐츠 영역 너비 · {t.width}px (넓은 화면)<input type="range" min={900} max={1400} step={20} value={t.width} onChange={e => set({ width: Number(e.target.value) })} /></label>
      <label className="studio-field">섹션 간격 · {t.gap}px<input type="range" min={12} max={64} value={t.gap} onChange={e => set({ gap: Number(e.target.value) })} /></label>
      <label className="studio-field">모서리 둥글기 · {t.radius}px<input type="range" min={0} max={28} value={t.radius} onChange={e => set({ radius: Number(e.target.value) })} /></label>
      <label className="studio-field">테두리와 구분선<select value={t.border} onChange={e => set({ border: e.target.value as BorderId })}>{Object.entries(borders).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="studio-field">버튼 모양<select value={t.button} onChange={e => set({ button: e.target.value as ButtonStyle })}>{Object.entries(buttonStyles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <button type="button" className="studio-secondary" onClick={() => { if (window.confirm('디자인 값을 모두 기본값으로 되돌릴까요? (저장 전까지 공개 화면은 그대로예요)')) set(defaultTheme); }}><RotateCcw size={15} aria-hidden="true" /> 디자인 기본값으로</button>
    </section>
    <SaveBar hb={hb} />
  </div>;
}
