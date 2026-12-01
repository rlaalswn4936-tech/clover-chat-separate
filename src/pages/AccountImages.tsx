import { useEffect, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { accountImageAccept, addAccountImage, deleteAccountImage, deleteLegacyArtwork, listAccountImages, publicImageAddress, publishAccountImage, readPrivateImage, type AccountImage } from '../lib/account-images';
import type { ArtworkUse } from '../artwork';
import { artworkRequest } from '../lib/artwork';
import { ArtworkUses } from './ArtworkUses';

type PublicArtwork = { address: string; label: string };
type Props = { owner: string; onPublicChange?: (items: PublicArtwork[]) => void; onLocateArtwork?: (tab: ArtworkUse['tab']) => void };

export function AccountImages({ owner, onPublicChange, onLocateArtwork }: Props) {
  const [images, setImages] = useState<AccountImage[]>();
  const [published, setPublished] = useState<AccountImage[]>([]);
  const [selected, setSelected] = useState('');
  const [preview, setPreview] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [legacyUses, setLegacyUses] = useState<{ name: string; uses: ArtworkUse[] }>();
  const sharing = Boolean(onPublicChange);
  const publicItems = useRef(onPublicChange);
  useEffect(() => { publicItems.current = onPublicChange; }, [onPublicChange]);
  useEffect(() => {
    let cancelled = false;
    const notify = (files: AccountImage[]) => publicItems.current?.(files.map(file => ({ address: publicImageAddress(owner, file.name), label: file.label })));
    setError('');
    void Promise.all([listAccountImages(owner), sharing ? listAccountImages(owner, true) : Promise.resolve([])]).then(([privateFiles, publicFiles]) => {
      if (!cancelled) { setImages(privateFiles); setPublished(publicFiles); notify(publicFiles); }
    }).catch(() => { if (!cancelled) setError('이미지 목록을 가져오지 못했어요.'); });
    return () => { cancelled = true; };
  }, [owner, sharing, attempt]);
  useEffect(() => {
    let url = '', cancelled = false;
    if (selected) void readPrivateImage(owner, selected).then(blob => {
      if (cancelled) return;
      url = URL.createObjectURL(blob); setPreview(url);
    }).catch(() => { if (!cancelled) setError('선택한 그림을 미리 보지 못했어요.'); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [owner, selected]);

  async function change(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setNotice(''); setError('');
    try { await action(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : '이미지를 저장하지 못했어요.'); }
    finally { setBusy(false); }
  }
  function select(value: string) { setPreview(''); setError(''); setNotice(''); setAddress(''); setSelected(value); }
  const shared = published.some(file => file.name === selected);
  return <section className="studio-panel studio-stack account-images" aria-label={sharing ? '제작자 업로드 이미지' : '내 이미지'}>
    <h2><ImagePlus size={18} aria-hidden="true" /> {sharing ? '업로드한 그림' : '내 이미지'}</h2>
    <p>이곳에 올린 이미지는 나만 볼 수 있어요. {sharing ? '공개 화면에 넣을 그림만 공개용으로 복사해 주세요.' : '채팅방의 대화 프로필에서 내 이미지를 골라 쓸 수 있어요.'}</p>
    <label className="studio-field">이미지 업로드 (최대 5&nbsp;MB)<input name="account-image" type="file" accept={accountImageAccept} disabled={busy || !images} onChange={e => {
      const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
      if (file) void change(async () => { const item = await addAccountImage(owner, file); setImages(previous => [...(previous ?? []), item]); select(item.name); setNotice('계정에 이미지를 저장했어요.'); });
    }} /></label>
    {images?.length ? <label className="studio-field">보관한 이미지<select name="private-image" value={selected} onChange={e => select(e.target.value)} disabled={busy}>
      <option value="">이미지 선택</option>{images.map(item => <option key={item.name} value={item.name}>{item.label}</option>)}
    </select></label> : <p role="status">{images ? '아직 보관한 이미지가 없어요.' : error ? '이미지 목록을 열지 못했어요.' : '이미지 목록을 불러오는 중이에요.'}</p>}
    {preview && <img className="account-image-preview" src={preview} alt="선택한 이미지 미리보기" width="240" height="156" />}
    {selected && <div className="studio-actions">
      {sharing && <button type="button" className="studio-secondary" disabled={busy} onClick={() => {
        if (shared) { setAddress(publicImageAddress(owner, selected)); return; }
        if (!window.confirm('이 그림을 공개용으로 복사할까요? 주소를 아는 사람은 그림을 볼 수 있어요.')) return;
        void change(async () => { await publishAccountImage(owner, selected); setAttempt(value => value + 1); setAddress(publicImageAddress(owner, selected)); setNotice('공개용 그림을 만들었어요. 아래 편집 항목에서 골라 쓸 수 있어요.'); });
      }}>{shared ? '공개 주소 보기' : '공개용으로 복사'}</button>}
      <button type="button" className="studio-remove" disabled={busy} onClick={() => {
        if (!window.confirm(sharing && shared ? '내 비공개 원본만 삭제할까요? 공개용 복사본은 남아요.' : '계정에서 이 파일을 삭제할까요? 이미 채팅 프로필에 저장한 사진은 남아요.')) return;
        void change(async () => { await deleteAccountImage(owner, selected); setImages(previous => previous?.filter(item => item.name !== selected)); select(''); setNotice('비공개 파일을 삭제했어요.'); });
      }}>비공개 파일 삭제</button>
    </div>}
    {address && <label className="studio-field">공개 이미지 주소<input name="published-image-address" readOnly value={address} onFocus={e => e.target.select()} /></label>}
    {sharing && onLocateArtwork && published.length > 0 && <details><summary>공개용 복사본 {published.length}개</summary><ul className="artwork-legacy-list">{published.map(item => <li key={item.name} className="studio-stack">
      <div className="studio-actions"><a href={publicImageAddress(owner, item.name)} target="_blank" rel="noreferrer">{item.label}</a>
        <button type="button" className="studio-remove" disabled={busy} onClick={() => void change(async () => {
          const url = publicImageAddress(owner, item.name);
          const { uses } = await artworkRequest<{ uses: ArtworkUse[] }>(`/legacy/uses?${new URLSearchParams({ address: url })}`);
          setLegacyUses({ name: item.name, uses });
          if (uses.length || !window.confirm(`‘${item.label}’ 공개용 복사본만 삭제할까요? 비공개 원본과 이미 내려받은 사본은 남아요.`)) return;
          await deleteLegacyArtwork(owner, item.name);
          setPublished(current => current.filter(file => file.name !== item.name));
          publicItems.current?.(published.filter(file => file.name !== item.name).map(file => ({ address: publicImageAddress(owner, file.name), label: file.label })));
          setAddress(current => current === url ? '' : current); setLegacyUses(undefined);
          setNotice('공개용 복사본을 삭제했어요. 이전에 열린 화면에서는 잠시 보일 수 있어요.');
        })}>공개용 복사본 삭제<span className="sr-only">: {item.label}</span></button>
      </div>
      {legacyUses?.name === item.name && <ArtworkUses uses={legacyUses.uses} onLocate={onLocateArtwork} />}
    </li>)}</ul></details>}
    {busy && <p role="status">이미지를 처리하는 중이에요.</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="studio-error" role="alert">{error} <button type="button" className="studio-secondary" onClick={() => setAttempt(value => value + 1)}>목록 다시 불러오기</button></p>}
  </section>;
}
