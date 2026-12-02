import { useContext, useMemo, useState } from 'react';
import { ImageIcon, Search } from 'lucide-react';
import { bundledImage, cloverImages } from '../clover-images';
import { imageAddress } from '../story';
import { Modal } from './Modal';
import { StudioUploadedArtwork } from './StudioArtworkContext';

const appFolder = '앱 기본 그림';
const noFolder = '폴더 없음';
type Choice = { address: string; label: string; folder: string };

export function ImagePicker({ label, value, onSelect }: { label: string; value: string; onSelect: (address: string) => void }) {
  const [open, setOpen] = useState(false);
  const preview = imageAddress(value.trim());
  return <div className="studio-field">
    <span>{label}</span>
    <div className="picker-current">
      {preview ? <img src={preview} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="picker-empty"><ImageIcon size={18} aria-hidden="true" /></span>}
      <button type="button" className="studio-secondary" onClick={() => setOpen(true)}>이미지 보관함에서 선택</button>
    </div>
    {open && <PickerDialog value={value} onClose={() => setOpen(false)} onSelect={address => { onSelect(address); setOpen(false); }} />}
  </div>;
}

function PickerDialog({ value, onClose, onSelect }: { value: string; onClose: () => void; onSelect: (address: string) => void }) {
  const uploaded = useContext(StudioUploadedArtwork);
  const choices = useMemo<Choice[]>(() => [
    ...uploaded.map(item => ({ address: item.address, label: item.label, folder: item.folder ?? noFolder })),
    ...cloverImages.map(item => ({ address: item.path, label: item.label, folder: appFolder })),
  ], [uploaded]);
  const current = value.trim();
  const initial = choices.find(item => item.address === current || item.address === bundledImage(current))?.address ?? '';
  const [picked, setPicked] = useState(initial);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const folders = [...new Set(choices.map(item => item.folder))].sort((a, b) => a.localeCompare(b, 'ko'));
  const shown = choices.filter(item => (!folder || item.folder === folder || item.folder.startsWith(`${folder} / `)) && item.label.toLowerCase().includes(query.trim().toLowerCase()));
  const chosen = choices.find(item => item.address === picked);
  return <Modal title="이미지 선택" wide onClose={onClose}>
    <div className="picker-filter">
      <label className="studio-field"><span><Search size={14} aria-hidden="true" /> 이미지 검색</span><input type="search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label className="studio-field">폴더<select value={folder} onChange={e => setFolder(e.target.value)}><option value="">전체</option>{folders.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
    </div>
    {shown.length ? <ul className="picker-grid" aria-label="이미지 목록">{shown.map(item => <li key={item.address}><button type="button" aria-pressed={picked === item.address} onClick={() => setPicked(item.address)}>
      <img src={item.address} alt="" loading="lazy" decoding="async" /><strong>{item.label}</strong><small>{item.folder}</small>
    </button></li>)}</ul> : <p className="studio-empty">{choices.length ? '검색 결과가 없어요.' : '등록한 이미지가 없어요.'}</p>}
    {chosen && <p className="studio-count" role="status">선택: {chosen.label} ({chosen.folder})</p>}
    <div className="studio-actions">
      <button type="button" className="studio-button" disabled={!chosen} onClick={() => chosen && onSelect(chosen.address)}>선택</button>
      <button type="button" className="studio-secondary" onClick={onClose}>취소</button>
    </div>
  </Modal>;
}
