import { createContext, useContext, useState } from 'react';
import { bannerAddress } from '../editorial';
import { defaultArtwork } from '../story';
import { bundledImage, cloverImages } from '../clover-images';

export const StudioUploadedArtwork = createContext<{ address: string; label: string; folder?: string }[]>([]);

export function BundledImageSelect({ label = '앱 내 이미지', value, onSelect }: { label?: string; value: string; onSelect: (path: string) => void }) {
  const uploaded = useContext(StudioUploadedArtwork);
  const selected = uploaded.some(item => item.address === value.trim()) ? value.trim() : bundledImage(value.trim());
  const groups = new Map<string | null, typeof uploaded>();
  for (const item of uploaded) {
    const key = item.folder ?? null;
    const group = groups.get(key);
    if (group) group.push(item); else groups.set(key, [item]);
  }
  return <label className="studio-field">{label}<select name="bundled-image" value={selected} onChange={e => { if (e.target.value) onSelect(e.target.value); }}>
    <option value="" disabled>이미지 선택</option>
    {cloverImages.map(image => <option key={image.path} value={image.path}>{image.label}</option>)}
    {[...groups].map(([folder, images]) => <optgroup key={folder ?? ''} label={folder ?? '업로드한 공개용 그림'}>{images.map(image => <option key={image.address} value={image.address}>{image.label}</option>)}</optgroup>)}
  </select></label>;
}

export function StudioImageLibrary({ showCover, onEdit }: { showCover: boolean; onEdit: (section: 'cover' | 'character' | 'editorial' | 'assets') => void }) {
  return <section id="studio-images" className="studio-panel studio-stack" aria-labelledby="studio-images-title">
    <h2 id="studio-images-title">앱 기본 그림</h2>
    <p>기본 그림은 편집 탭에서 골라 쓸 수 있어요. 앱에 포함된 기본 그림과 설치 아이콘은 여기서 삭제할 수 없어요.</p>
    <ul className="studio-image-library">
      {cloverImages.map(image => <li key={image.path}>
        <img src={image.path} alt="" width={image.width} height={image.height} loading="lazy" decoding="async" />
        <strong>{image.label}</strong><small>{image.use}</small>
      </li>)}
    </ul>
    <div className="studio-actions" role="group" aria-label="이미지 편집 위치">
      {showCover && <button type="button" className="studio-secondary" onClick={() => onEdit('cover')}>표지 편집</button>}
      <button type="button" className="studio-secondary" onClick={() => onEdit('character')}>프로필 편집</button>
      <button type="button" className="studio-secondary" onClick={() => onEdit('editorial')}>배너·포스트 편집</button>
      <button type="button" className="studio-secondary" onClick={() => onEdit('assets')}>채팅 이미지 편집</button>
    </div>
  </section>;
}

export function PreviewImage({ src, alt = '' }: { src: string; alt?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <p className="studio-preview-error" role="status">이미지를 열 수 없어요. 앱 내 이미지를 다시 선택하거나 공개 HTTPS 주소인지 확인해 주세요.</p>;
  return <img src={src} alt={alt} width="96" height="96" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

export function ArtworkField({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (value: string) => void }) {
  const [preview, setPreview] = useState('');
  const address = bannerAddress(value.trim());
  return <div className="studio-stack">
    <BundledImageSelect label={`${label} · 앱 내 이미지 선택`} value={value} onSelect={path => { onChange(path); setPreview(path); }} />
    <label className="studio-field">{label} 주소 <span className="sr-only">(필수)</span><input name={name} inputMode="url" maxLength={1000} autoComplete="off" spellCheck={false} required placeholder="https://…" value={value} onChange={e => { setPreview(''); onChange(e.target.value); }} /></label>
    {value.trim() && !address && <p className="studio-preview-error" role="status">앱 내 이미지를 고르거나 공개 HTTPS 이미지 주소를 입력해 주세요.</p>}
    <div className="studio-actions">
      <button className="studio-secondary" type="button" disabled={!address} onClick={() => setPreview(address)}>{label} 미리보기</button>
      <button className="studio-secondary" type="button" onClick={() => { onChange(defaultArtwork); setPreview(defaultArtwork); }}>기본 이미지 사용</button>
    </div>
    {preview && <div className={`studio-artwork-preview ${name === 'bannerImage' ? 'wide' : ''}`}><PreviewImage key={preview} src={preview} alt={`${label} 미리보기`} /></div>}
  </div>;
}
