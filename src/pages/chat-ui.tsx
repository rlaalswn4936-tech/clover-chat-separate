import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { defaultCharacterName } from '../story';

export function Avatar({ src, name = defaultCharacterName }: { src?: string; name?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="avatar avatar-placeholder" aria-hidden="true">{Array.from(name)[0] || '·'}</span>;
  return <img className="avatar" src={src} width="240" height="240" alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export function Profile({ onClose, avatar, name = defaultCharacterName, original = true }: { onClose: () => void; avatar?: string; name?: string; original?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="profile" aria-labelledby="profile-name" onClose={onClose} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
    <div className="profile-inner">
      <button type="button" className="icon-button profile-close" aria-label="프로필 닫기" onClick={() => dialog.current?.close()}><X size={21} aria-hidden="true" /></button>
      <Avatar key={avatar} src={avatar} name={name} />
      <h2 id="profile-name">{name}</h2>
      <span className="profile-meta">성인 · 오리지널 캐릭터</span>
      {original && <p>말투는 차분하고, 다정함은 말보다 작은 행동에 먼저 드러나요. 다가가기 전에는 늘 괜찮은지 물어요.</p>}
    </div>
  </dialog>;
}
