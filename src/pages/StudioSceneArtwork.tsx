import { useState } from 'react';
import { imageAddress, type StoryImage } from '../story';
import { BundledImageSelect, PreviewImage } from './StudioArtwork';

export function SceneArtworkEditor({ label, hint, name, art, onChange }: { label: string; hint: string; name: string; art?: StoryImage; onChange: (art?: StoryImage) => void }) {
  const [preview, setPreview] = useState('');
  const address = imageAddress(art?.url.trim() ?? '');
  return <fieldset className="studio-asset">
    <legend>{label}</legend>
    <p>{hint}</p>
    {art ? <>
      <BundledImageSelect label={`${label} · 보관함에서 선택`} value={art.url} onSelect={url => { onChange({ ...art, url }); setPreview(url); }} />
      <label className="studio-field">{label} 주소<input name={`${name}-url`} required inputMode="url" maxLength={1000} autoComplete="off" spellCheck={false} value={art.url} placeholder="https://…" onChange={event => { setPreview(''); onChange({ ...art, url: event.target.value }); }} /></label>
      <label className="studio-field">{label} 설명<input name={`${name}-alt`} required autoComplete="off" maxLength={160} value={art.alt} onChange={event => onChange({ ...art, alt: event.target.value })} /></label>
      <div className="studio-actions">
        <button type="button" className="studio-secondary" disabled={!address} onClick={() => setPreview(address)}>{label} 미리보기</button>
        <button type="button" className="studio-remove" onClick={event => { const group = event.currentTarget.closest('fieldset'); setPreview(''); onChange(); requestAnimationFrame(() => group?.querySelector('button')?.focus()); }}>{label} 연결 해제</button>
      </div>
      {preview && <div className={`studio-artwork-preview${name === 'background' ? ' wide' : ''}`}><PreviewImage key={preview} src={preview} alt={art.alt} /></div>}
    </> : <button type="button" className="studio-secondary" onClick={event => { const group = event.currentTarget.closest('fieldset'); onChange({ url: '', alt: '' }); requestAnimationFrame(() => group?.querySelector('select')?.focus()); }}>{label} 지정</button>}
  </fieldset>;
}
