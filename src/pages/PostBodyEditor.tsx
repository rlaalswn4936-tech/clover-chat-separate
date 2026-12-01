import { useDeferredValue, useId, useRef, useState } from 'react';
import { Image, Link2, ExternalLink } from 'lucide-react';
import { maxPostBody } from '../editorial';
import { markdownMarker, PostBody, postUrl } from './PostBody';
import { BundledImageSelect } from './StudioArtwork';

type InsertKind = 'link' | 'image' | 'linked-image';
const escapeLabel = (label: string) => label.replace(/[\\`*_{}\[\]<>!&~]/g, '\\$&');
const destination = (url: string) => `<${url.replace(/[<>]/g, char => encodeURIComponent(char)).replaceAll('&', '&amp;')}>`;

export function PostBodyEditor({ body, onChange }: { body: string; onChange: (value: string) => void }) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const firstInput = useRef<HTMLInputElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const range = useRef({ start: 0, end: 0 });
  const [preview, setPreview] = useState(false);
  const [insert, setInsert] = useState<InsertKind>();
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const markdown = body.startsWith(markdownMarker);
  const value = markdown ? body.slice(markdownMarker.length) : body;
  const previewBody = useDeferredValue(body);
  const limit = maxPostBody - (markdown ? markdownMarker.length : 0);

  function remember() {
    const input = field.current;
    range.current = { start: input?.selectionStart ?? value.length, end: input?.selectionEnd ?? value.length };
  }

  function open(kind: InsertKind) {
    remember();
    setLabel(value.slice(range.current.start, range.current.end).split(/\r?\n/)[0].slice(0, 160));
    setUrl(''); setImage(''); setError(''); setInsert(kind);
    window.requestAnimationFrame(() => firstInput.current?.focus());
  }

  function insertMarkup() {
    if (!insert) return;
    const text = label.trim();
    const link = insert !== 'image' && postUrl(url, 'link');
    const picture = insert !== 'link' && postUrl(image, 'image');
    if (!text) { setError(insert === 'link' ? '링크에 표시할 문구를 입력해 주세요.' : '이미지 내용을 설명해 주세요.'); firstInput.current?.focus(); return; }
    if (insert !== 'link' && !picture) { setError('앱 내 이미지를 고르거나 공개 HTTPS 이미지 주소를 입력해 주세요.'); imageInput.current?.focus(); return; }
    if (insert !== 'image' && !link) { setError('http:// 또는 https://로 시작하는 링크 주소를 입력해 주세요.'); linkInput.current?.focus(); return; }
    const alt = escapeLabel(text);
    const graphic = picture ? `![${alt}](${destination(picture)})` : '';
    const snippet = link ? `[${graphic || alt}](${destination(link)})` : graphic;
    const { start, end } = range.current;
    const before = value.slice(0, start), after = value.slice(end);
    const prefix = graphic && before.trim() ? before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n' : '';
    const suffix = graphic ? after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n' : '';
    const next = `${markdownMarker}${before}${prefix}${snippet}${suffix}${after}`;
    if (next.length > maxPostBody) { setError('본문이 너무 길어요. 내용을 줄인 뒤 다시 삽입해 주세요.'); return; }
    onChange(next); setInsert(undefined); setError('');
    const caret = start + prefix.length + snippet.length + suffix.length;
    window.requestAnimationFrame(() => { field.current?.focus(); field.current?.setSelectionRange(caret, caret); });
  }

  return <div className="studio-stack post-editor">
    <div className="studio-actions post-editor-tools" aria-label="본문 도구" role="group">
      <button className="studio-secondary" type="button" onClick={() => open('link')}><Link2 size={17} aria-hidden="true" /> 링크 삽입</button>
      <button className="studio-secondary" type="button" onClick={() => open('image')}><Image size={17} aria-hidden="true" /> 이미지 삽입</button>
      <button className="studio-secondary" type="button" onClick={() => open('linked-image')}><ExternalLink size={17} aria-hidden="true" /> 링크가 있는 이미지</button>
      <button className="studio-secondary" type="button" aria-pressed={preview} onClick={() => setPreview(!preview)}>미리보기</button>
    </div>
    {insert && <fieldset className="studio-asset post-insert" onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); insertMarkup(); } }}>
      <legend>{insert === 'link' ? '링크 삽입' : insert === 'image' ? '이미지 삽입' : '링크가 있는 이미지'}</legend>
      <label className="studio-field">{insert === 'link' ? '링크 표시 문구' : '이미지 대체 설명'}<input name="insert-description" autoComplete="off" ref={firstInput} maxLength={160} value={label} onChange={e => setLabel(e.target.value)} /></label>
      {insert !== 'link' && <><BundledImageSelect value={image} onSelect={path => { setImage(path); setError(''); }} /><label className="studio-field">이미지 주소<input name="insert-image" ref={imageInput} inputMode="url" autoComplete="off" spellCheck={false} maxLength={2000} placeholder="https://…" value={image} onChange={e => setImage(e.target.value)} /></label></>}
      {insert !== 'image' && <label className="studio-field">링크 주소<input name="insert-link" ref={linkInput} inputMode="url" autoComplete="off" spellCheck={false} maxLength={2000} placeholder="https://…" value={url} onChange={e => setUrl(e.target.value)} /></label>}
      {error && <p className="studio-preview-error" role="alert">{error}</p>}
      <div className="studio-actions"><button type="button" className="studio-button" onClick={insertMarkup}>본문에 넣기</button><button type="button" className="studio-secondary" onClick={() => { setInsert(undefined); field.current?.focus(); }}>취소</button></div>
    </fieldset>}
    <div className={`post-edit-grid${preview ? ' post-edit-preview' : ''}`}>
      <div className="studio-stack">
        <label className="studio-field" htmlFor={id}>포스트 본문</label>
        <textarea id={id} className="post-source" name="post-body" ref={field} rows={10} maxLength={limit} required aria-describedby={`${id}-hint`} placeholder="방문자에게 전할 이야기를 써 주세요…" value={value} onChange={e => onChange(`${markdown ? markdownMarker : ''}${e.target.value}`)} />
        <label className="post-format"><input type="checkbox" checked={markdown} disabled={!markdown && value.length > maxPostBody - markdownMarker.length} onChange={event => onChange(`${event.target.checked ? markdownMarker : ''}${value}`)} /> 마크다운으로 표시</label>
        <p id={`${id}-hint`} className="studio-editorial-help">{markdown ? <><code># 제목</code>, <code>**굵게**</code>, <code>- 목록</code>, <code>&gt; 인용</code>을 사용할 수 있어요. 앱 내 이미지와 공개 HTTPS 주소를 지원해요.</> : '일반 텍스트로 표시해요. 서식을 쓰려면 마크다운을 켜 주세요.'}</p>
      </div>
      {preview && <section className="post-preview" aria-labelledby={`${id}-preview`}><p id={`${id}-preview`} className="post-preview-label">본문 미리보기</p>{value.trim() ? <PostBody body={previewBody} /> : <p className="studio-editorial-help">본문을 입력하면 여기에 표시돼요.</p>}</section>}
    </div>
  </div>;
}
