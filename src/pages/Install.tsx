import { useEffect, useRef, useState } from 'react';
import { Download, Pencil } from 'lucide-react';
import { Link } from 'react-router';
import { useCreatorSession } from '../lib/creator-session';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

export function CoverUtilities() {
  const creator = useCreatorSession();
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [help, setHelp] = useState(false);
  const [installed, setInstalled] = useState(() => matchMedia('(display-mode: standalone)').matches);
  const hint = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const available = (e: Event) => {
      e.preventDefault();
      if (window.self === window.top) setPrompt(e as InstallPrompt);
    };
    const done = () => { setInstalled(true); setPrompt(null); setHelp(false); };
    window.addEventListener('beforeinstallprompt', available);
    window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('beforeinstallprompt', available); window.removeEventListener('appinstalled', done); };
  }, []);
  useEffect(() => { if (help) hint.current?.scrollIntoView({ block: 'nearest' }); }, [help]);

  async function install() {
    if (!prompt) return;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') setInstalled(true);
    } catch { /* The browser-specific instructions stay visible. */ }
    finally { setPrompt(null); }
  }

  return <>
    <div className="cover-utilities">
      {!installed && <button type="button" aria-expanded={help} aria-controls="install-hint" onClick={() => setHelp(value => !value)}><Download size={15} aria-hidden="true" /> 홈 화면에 추가</button>}
      <Link to="/studio" className={creator ? 'creator-link-active' : undefined}><Pencil size={14} aria-hidden="true" /> {creator ? '제작자 모드 켜짐 · 편집' : '제작자 모드'}</Link>
    </div>
    <div id="install-hint" className="install-hint" ref={hint} hidden={!help || installed}>
      <p><strong>iPhone:</strong> Safari에서 앱 주소를 열고 공유 메뉴의 <strong>홈 화면에 추가</strong>를 눌러 주세요.</p>
      <p><strong>Android:</strong> Chrome 메뉴에서 <strong>앱 설치</strong> 또는 <strong>홈 화면에 추가</strong>를 눌러 주세요.</p>
      {prompt && <button className="studio-secondary install-native" type="button" onClick={() => void install()}>앱 설치 창 열기</button>}
    </div>
  </>;
}
